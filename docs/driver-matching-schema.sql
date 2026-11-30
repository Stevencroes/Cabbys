-- ═══════════════════════════════════════════════════════════════════
-- Cabby's — rides go to drivers with the right car, and only online
-- Run in the Supabase SQL editor, AFTER docs/driver-schema.sql and
-- docs/admin-schema.sql. Every statement is idempotent, so the script is
-- safe to re-run.
--
-- ── Why this file exists ───────────────────────────────────────────
-- The owner, November 2026: "if a customer asks for a certain type of
-- car, only the driver with the appropriate car gets the request, and it
-- only shows in their pool"; and "when offline, make sure it isn't
-- receiving requests or able to accept from the pool".
--
-- Until now every approved driver saw every open ride and could claim
-- any of them, online or not. A guest who paid for a Sprinter for twelve
-- could be met by a sedan, and a driver who had switched off for the day
-- could still take work from the pool. The portal now hides both, but a
-- portal is a suggestion: these rules live here, where the claim is made,
-- so a stale screen or a hand-made request gets the same answer.
--
-- ── What it adds ──────────────────────────────────────────────────
--   1. drivers.vehicle_class — sedan | suv | transit | sprinter, the same
--      ids rides store (src/data/vehicles.ts). Set by an operator, not by
--      the driver: a driver who could pick their own class could pick the
--      best-paid one. Null until set.
--   2. open_rides only lists rides whose class is the signed-in driver's.
--      A driver with no class set sees an empty pool (the portal says
--      why), not every ride.
--   3. claim_ride refuses 'offline' and 'wrong_vehicle', in that order of
--      checks after 'not_approved'.
--   4. admin_set_driver_vehicle_class for the Drivers board.
--
-- A ride with no class on record (an old row, before vehicle_class) is
-- shown to every class, as it always was: there is nothing to match on,
-- and hiding it would strand it.

-- ── 1. the driver's class ──────────────────────────────────────────
alter table public.drivers add column if not exists vehicle_class text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'drivers_vehicle_class_check'
  ) then
    alter table public.drivers
      add constraint drivers_vehicle_class_check
      check (vehicle_class is null or vehicle_class in ('sedan', 'suv', 'transit', 'sprinter'));
  end if;
end $$;

-- The class a ride asked for, from whichever column its insert tier wrote
-- (see the note on tiers in docs/driver-schema.sql §3). Lower-cased and
-- trimmed so 'Sedan ' and 'sedan' are one class.
create or replace function public.ride_vehicle_class(p_class text, p_type text)
returns text
language sql
immutable
as $$
  select nullif(lower(btrim(coalesce(nullif(btrim(p_class), ''), p_type))), '')
$$;

-- ── 2. open_rides, filtered to the driver's car ────────────────────
-- Same columns as docs/driver-schema.sql §3 — only the where clause grows.
drop view if exists public.open_rides;
create view public.open_rides
with (security_invoker = true) as
  select
    r.id, r.status, r.created_at, r.booking_ref,
    r.pickup_location, r.dropoff_location,
    r.scheduled_date, r.scheduled_time, r.scheduled_at,
    r.vehicle_type, r.vehicle_class,
    r.passengers_count, r.luggage_count, r.child_seats,
    r.price, r.fare_total,
    r.return_date
  from public.rides r
  where r.driver_id is null
    and r.status in ('confirmed', 'pending')
    and (
      public.ride_vehicle_class(r.vehicle_class, r.vehicle_type) is null
      or exists (
        select 1 from public.drivers d
         where d.user_id = auth.uid()
           and d.vehicle_class = public.ride_vehicle_class(r.vehicle_class, r.vehicle_type)
      )
    );

grant select on public.open_rides to authenticated;

-- ── 3. claim_ride, with the two new refusals ───────────────────────
-- The body is docs/driver-schema.sql §4's, unchanged below the checks.
drop function if exists public.claim_ride(uuid);
create function public.claim_ride(p_ride_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_driver_status text;
  v_online        boolean;
  v_driver_class  text;
  v_ride_class    text;
  v_updated       integer;
  v_name          text;
  v_phone         text;
  v_vehicle       text;
  v_plate         text;
  v_photo         text;
begin
  select status, is_online, vehicle_class
    into v_driver_status, v_online, v_driver_class
    from public.drivers where user_id = auth.uid();

  if v_driver_status is distinct from 'approved' then
    return json_build_object('ok', false, 'error', 'not_approved');
  end if;

  -- Offline means not taking work, from the pool as much as from an offer.
  if v_online is not true then
    return json_build_object('ok', false, 'error', 'offline');
  end if;

  select public.ride_vehicle_class(vehicle_class, vehicle_type)
    into v_ride_class
    from public.rides where id = p_ride_id;

  if v_ride_class is not null and v_ride_class is distinct from v_driver_class then
    return json_build_object('ok', false, 'error', 'wrong_vehicle');
  end if;

  select
      nullif(btrim(coalesce(d.first_name || ' ', '') || coalesce(d.last_name, '')), ''),
      d.phone,
      nullif(btrim(concat_ws(' ', d.vehicle_colour, d.vehicle_make, d.vehicle_model)), ''),
      d.plate,
      d.photo_url
    into v_name, v_phone, v_vehicle, v_plate, v_photo
    from public.drivers d
   where d.user_id = auth.uid();

  update public.rides
     set driver_id      = auth.uid(),
         status         = 'driver_assigned',
         assigned_at    = now(),
         driver_name    = coalesce(v_name, driver_name),
         driver_phone   = coalesce(v_phone, driver_phone),
         driver_vehicle = coalesce(v_vehicle, (select vehicle from public.drivers where user_id = auth.uid()), driver_vehicle),
         driver_plate   = coalesce(v_plate, driver_plate),
         driver_photo   = v_photo
   where id = p_ride_id
     and driver_id is null
     and status in ('confirmed', 'pending');

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    return json_build_object('ok', false, 'error', 'already_taken');
  end if;

  return json_build_object('ok', true, 'ride_id', p_ride_id);
end;
$$;

grant execute on function public.claim_ride(uuid) to authenticated;

-- ── 4. the operator sets the class ─────────────────────────────────
drop function if exists public.admin_set_driver_vehicle_class(uuid, text);
create function public.admin_set_driver_vehicle_class(p_driver_user_id uuid, p_class text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if not public.is_admin() then
    return json_build_object('ok', false, 'error', 'not_admin');
  end if;

  if p_class is not null and p_class not in ('sedan', 'suv', 'transit', 'sprinter') then
    return json_build_object('ok', false, 'error', 'bad_class');
  end if;

  update public.drivers set vehicle_class = p_class where user_id = p_driver_user_id;
  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    return json_build_object('ok', false, 'error', 'no_driver');
  end if;

  return json_build_object('ok', true);
end;
$$;

grant execute on function public.admin_set_driver_vehicle_class(uuid, text) to authenticated;
