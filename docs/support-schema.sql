-- ═══════════════════════════════════════════════════════════════════════
--  Cabby's — "Something went wrong? Tell us": support requests
--  Run this whole file in the Supabase SQL editor, AFTER docs/schema.sql
--  and docs/admin-schema.sql (it reads public.is_admin()). It is
--  idempotent: every statement is safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════
--
-- The owner's decision, October 2026: a way for guests and drivers to tell
-- Cabby's something went wrong, kept in a TABLE and read in an INBOX on the
-- admin board (/admin/support), rather than only in a mail client. Until
-- this file, src/admin/screens/Support.tsx said in as many words that there
-- was no tickets table and that adding one was the owner's call. It was
-- made; this is it.
--
-- ── The shape of it ───────────────────────────────────────────────────
--
--   /support (guest or driver) ──► submit_support_request()  ──► support_requests
--                                   one door, checked, limited        │
--   /admin/support ◄── select (admins only) ◄─────────────────────────┤
--   /admin/support/:id ──► admin_update_support_request() ────────────┤
--                           status + note, nothing else                │
--   insert ──trigger──► POST /api/support-alerts ──► Resend ──► cabbystransfer@gmail.com
--   every 15 minutes ──cron──┘   (claim_support_alerts / finish_support_alert)
--
-- ── Why the insert is a function and not an open policy ───────────────
--
-- The form has to work for somebody with no account and no session — a
-- guest whose driver did not turn up is not going to sign up first. So the
-- `anon` role must be able to write. A bare `for insert to anon with check
-- (true)` policy would let anybody with the public key (which is in the
-- bundle, by design) write ANY column — status 'resolved', an admin_note of
-- their own, somebody else's user_id — and as many rows a second as their
-- script can send, each of which becomes an email in the owner's inbox.
--
-- A security-definer function inverts that, the same way cancel_my_ride and
-- every admin write in this project already do:
--   · the signature IS the column list. There is no argument that could
--     carry a status, a note or a user id; user_id is auth.uid(), read
--     inside, never sent.
--   · it validates in words. A refusal is {ok:false, error:'bad_email'},
--     which the page turns into a sentence under the field, not a raw
--     check-constraint violation.
--   · it rate-limits BEFORE it writes, under a lock, which a trigger can
--     only do by raising — and a raised error reaches the page as an
--     opaque 400 the guest cannot be told the meaning of.
--
-- The table has NO insert, update or delete policy at all. RLS is on, so a
-- direct write through the API is refused outright.
--
-- ── Abuse, and what each limit is for ─────────────────────────────────
--
-- Best-effort per sender, hard overall. Numbers are in section 4.
--   · per connection (a salted hash of the caller's IP, never the IP):
--     5 an hour, 15 a day. The IP comes from the proxy's headers, which a
--     determined sender can vary — so this stops a stuck retry loop and
--     a casual flood, not an attacker.
--   · per signed-in account and per reply address: 5 an hour each.
--   · overall: 60 an hour across everybody. Cabby's gets a handful a day;
--     sixty in an hour is somebody's script, and past it the form says it
--     is paused and shows WhatsApp and email instead. That is the hard
--     ceiling on how many alert emails one bad afternoon can produce.
--   · the same message from the same sender inside 30 minutes is the SAME
--     request: the first reference comes back again and nothing new is
--     stored. A double-tap or a retry after a dropped answer must not
--     become two tickets — and must not be told it failed either.
--
-- ── Who can read what ─────────────────────────────────────────────────
--
--   admins        every row, through a select policy (section 5)
--   submitters    their OWN rows, through my_support_requests(), which
--                 returns the columns that are theirs and leaves out the
--                 admin note and the bookkeeping. NOT a select policy: RLS
--                 filters rows, not columns, and a policy admitting their
--                 row would hand them the operator's note about them.
--   everybody     nothing else. Nobody deletes — there is no path to it
--                 from the API. A request is resolved, never erased.
--
-- ── One-time setup after running this file ────────────────────────────
--
--   1. Nothing else for the form and the inbox — they work as soon as
--      this file has run.
--   2. The email alert needs RESEND_API_KEY in Vercel, which the booking
--      alerts already use (docs/alerts-schema.sql). If it is missing, the
--      request is still saved and shown in the inbox; the alert waits as
--      'pending' and is sent by the cron once the key is there (for up to
--      two days — see claim_support_alerts).
--   3. Optional, in Vercel: ALERT_EMAIL (defaults to
--      cabbystransfer@gmail.com) and SITE_URL (defaults to
--      https://cabbystransfer.com), both shared with the booking alerts.
-- ═══════════════════════════════════════════════════════════════════════


-- ── 1. the table ──────────────────────────────────────────────────────

create table if not exists public.support_requests (
  id            uuid primary key default gen_random_uuid(),
  -- "SR-7KM4Q": what the guest is shown and can quote back. The booking
  -- alphabet (src/lib/bookingRef.ts), so it survives a phone call; SR
  -- rather than CB so nobody mistakes it for a booking.
  ref           text not null unique,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  -- who. user_id is auth.uid() at the moment of sending — an account, or
  -- the anonymous session a guest booked with — and null for a stranger.
  user_id       uuid references auth.users (id) on delete set null,
  role          text not null,
  name          text not null,
  email         text,
  phone         text,

  -- what
  topic         text not null,
  booking_ref   text,
  -- the ride that reference names, matched once on insert, so the inbox
  -- can link to it without the guest ever learning whether a reference
  -- exists (see submit_support_request)
  ride_id       uuid references public.rides (id) on delete set null,
  message       text not null,
  -- the browser, for "the website isn't working" only, read from the
  -- request headers rather than sent — a bug report without it is a
  -- guessing game, and every other topic has no use for it
  user_agent    text,

  -- the inbox
  status        text not null default 'new',
  admin_note    text,
  resolved_at   timestamptz,
  updated_by    uuid references auth.users (id) on delete set null,

  -- rate limiting: sha256(salt || ip), never the address itself
  client_hash   text,
  -- lower(email), else the phone's digits: "the same sender" across rows
  contact_key   text,

  -- the email alert's own bookkeeping (section 8)
  alert_status     text not null default 'pending',
  alert_attempts   integer not null default 0,
  alert_claimed_at timestamptz,
  alert_sent_at    timestamptz,
  alert_error      text
);

-- Named and replaced rather than declared inline, so re-running this file
-- after a topic is added widens the check on a table that already exists.
-- `create table if not exists` alone would keep the old list, and every
-- new topic would be refused (the fault docs/alerts-schema.sql names for
-- ride_alerts.kind).
--
-- These are the same words as SUPPORT_TOPICS in src/lib/supportRequest.ts,
-- and src/lib/supportRequest.test.ts reads this file to hold them equal.
alter table public.support_requests drop constraint if exists support_requests_role_check;
alter table public.support_requests add constraint support_requests_role_check
  check (role in ('guest', 'driver'));

alter table public.support_requests drop constraint if exists support_requests_topic_check;
alter table public.support_requests add constraint support_requests_topic_check
  check (topic in (
    'no_show', 'lost_item', 'payment', 'change_booking', 'complaint',
    'driver_ride', 'driver_pay', 'driver_account',
    'website', 'other'
  ));

alter table public.support_requests drop constraint if exists support_requests_status_check;
alter table public.support_requests add constraint support_requests_status_check
  check (status in ('new', 'in_progress', 'resolved'));

alter table public.support_requests drop constraint if exists support_requests_alert_check;
alter table public.support_requests add constraint support_requests_alert_check
  check (alert_status in ('pending', 'sending', 'sent', 'failed'));

-- The lengths the form enforces, enforced again where they cannot be
-- stepped around. The function refuses first and in words; these are the
-- floor under it, for any future writer that is not the function.
alter table public.support_requests drop constraint if exists support_requests_shape_check;
alter table public.support_requests add constraint support_requests_shape_check
  check (
        char_length(name) between 1 and 120
    and char_length(message) between 10 and 4000
    and (email is null or (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$'))
    and (phone is null or phone ~ '^\+?[0-9]{7,15}$')
    -- someone has to be reachable: an account, an address or a number
    and (user_id is not null or email is not null or phone is not null)
    -- the booking alphabet: no 0/O, 1/I/L (src/lib/bookingRef.ts)
    and (booking_ref is null or booking_ref ~ '^CB-[A-HJKMNP-Z2-9]{5}$')
    and (admin_note is null or char_length(admin_note) <= 4000)
    and (user_agent is null or char_length(user_agent) <= 300)
  );

create index if not exists support_requests_created_idx on public.support_requests (created_at desc);
create index if not exists support_requests_status_idx  on public.support_requests (status, created_at desc);
create index if not exists support_requests_client_idx  on public.support_requests (client_hash, created_at) where client_hash is not null;
create index if not exists support_requests_user_idx    on public.support_requests (user_id, created_at) where user_id is not null;
create index if not exists support_requests_contact_idx on public.support_requests (contact_key, created_at) where contact_key is not null;
create index if not exists support_requests_alert_idx   on public.support_requests (alert_status, created_at) where alert_status <> 'sent';

alter table public.support_requests enable row level security;
-- The API roles get nothing on the table but what the admin policy below
-- admits. No insert, update or delete grant, so even a policy added by
-- mistake later could not open a write path on its own.
revoke all on public.support_requests from anon, authenticated;
grant select on public.support_requests to authenticated;


-- ── 2. somewhere PostgREST does not publish, and the two secrets ──────
-- The same private schema and the same vault pattern as
-- docs/alerts-schema.sql. Repeated here, idempotently, so this file works
-- whether or not that one has been run.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- The salt for the rate-limit hash. Without it, sha256 of an IPv4 address
-- is reversible by trying all four billion of them; with a secret salt the
-- column is useless to anybody who does not also hold the vault.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'support_rate_salt') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'support_rate_salt',
      'Salts the per-connection hash support requests are rate-limited on. See docs/support-schema.sql.'
    );
  end if;
  -- The booking alerts' secret, which the support alert reuses: one
  -- caller (this database) proving itself to one Vercel project. Created
  -- here only if docs/alerts-schema.sql has not made it already.
  if not exists (select 1 from vault.secrets where name = 'booking_alerts_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'booking_alerts_secret',
      'Proves a call to /api/booking-alerts or /api/support-alerts came from this database.'
    );
  end if;
end $$;

create or replace function private.support_salt()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select decrypted_secret from vault.decrypted_secrets
   where name = 'support_rate_salt' limit 1
$$;
revoke all on function private.support_salt() from public, anon, authenticated;

-- Byte-for-byte the definition in docs/alerts-schema.sql, so whichever
-- file ran last, the function is the same one.
create or replace function private.alerts_secret()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select decrypted_secret from vault.decrypted_secrets
   where name = 'booking_alerts_secret' limit 1
$$;
revoke all on function private.alerts_secret() from public, anon, authenticated;

-- "SR-" and five from the booking alphabet. random() is enough: the
-- reference is a label to quote, not a key — reading a request needs the
-- account that sent it or an admin, never the reference.
create or replace function private.support_ref()
returns text
language sql
volatile
as $$
  select 'SR-' || string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
    from generate_series(1, 5)
$$;
revoke all on function private.support_ref() from public, anon, authenticated;


-- ── 3. what the caller's connection looks like, hashed ────────────────
-- PostgREST hands the request headers to the function as a JSON setting.
-- cf-connecting-ip is set by the edge and cannot be supplied by the
-- client; x-forwarded-for's first entry can be, which is why the limit it
-- feeds is called best-effort above. Outside an API request (the SQL
-- editor) there are no headers, the hash is null, and only the overall
-- limit applies.

create or replace function private.support_client_hash()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_h   json;
  v_ip  text;
  v_salt text := private.support_salt();
begin
  begin
    v_h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_h := null;
  end;
  if v_h is null then return null; end if;
  v_ip := btrim(coalesce(
    nullif(v_h ->> 'cf-connecting-ip', ''),
    nullif(v_h ->> 'x-real-ip', ''),
    nullif(split_part(coalesce(v_h ->> 'x-forwarded-for', ''), ',', 1), '')
  ));
  if v_ip is null or v_ip = '' then return null; end if;
  return encode(sha256(convert_to(coalesce(v_salt, '') || v_ip, 'UTF8')), 'hex');
end;
$$;
revoke all on function private.support_client_hash() from public, anon, authenticated;

create or replace function private.support_user_agent()
returns text
language plpgsql
stable
as $$
begin
  return left(nullif(btrim(nullif(current_setting('request.headers', true), '')::json ->> 'user-agent'), ''), 300);
exception when others then
  return null;
end;
$$;
revoke all on function private.support_user_agent() from public, anon, authenticated;


-- ── 4. submit_support_request — the one way in ────────────────────────
--
-- Returns {ok:true, ref, duplicate} or {ok:false, error, field?}. Every
-- error word is one the page knows (SUBMIT_ERRORS in
-- src/lib/supportRequest.ts); `field` names the input a validation
-- refusal belongs under, so it lands next to the field and not in a
-- banner.
--
-- The booking reference is matched against rides here, and the match is
-- NOT reported back. Telling a stranger "no booking has that reference"
-- would make this function an oracle for which references are real; the
-- inbox learns it instead, through ride_id.

drop function if exists public.submit_support_request(text, text, text, text, text, text, text);
create function public.submit_support_request(
  p_role        text,
  p_topic       text,
  p_name        text,
  p_email       text,
  p_phone       text,
  p_booking_ref text,
  p_message     text
)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  -- the limits, in one place
  c_client_hour constant integer := 5;
  c_client_day  constant integer := 15;
  c_user_hour   constant integer := 5;
  c_contact_hour constant integer := 5;
  c_all_hour    constant integer := 60;

  v_uid     uuid := auth.uid();
  v_role    text := lower(btrim(coalesce(p_role, '')));
  v_topic   text := lower(btrim(coalesce(p_topic, '')));
  v_name    text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_email   text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  -- the form's normalizePhone(): spaces, dashes, dots, brackets out; a
  -- leading 00 becomes +
  v_phone   text := nullif(regexp_replace(regexp_replace(btrim(coalesce(p_phone, '')), '[\s().-]', '', 'g'), '^00', '+'), '');
  v_ref     text := nullif(upper(regexp_replace(coalesce(p_booking_ref, ''), '\s', '', 'g')), '');
  v_message text := btrim(coalesce(p_message, ''));
  v_hash    text := private.support_client_hash();
  v_contact text;
  v_ride    uuid;
  v_out     text;
  v_existing text;
  v_tries   integer := 0;
begin
  -- ── what was sent ──
  if v_role not in ('guest', 'driver') then
    return json_build_object('ok', false, 'error', 'bad_role');
  end if;
  -- A driver's topics are not a guest's. The page only offers each role
  -- its own; this is where that is true rather than hoped for.
  if not (
       (v_role = 'guest'  and v_topic in ('no_show', 'lost_item', 'payment', 'change_booking', 'complaint', 'website', 'other'))
    or (v_role = 'driver' and v_topic in ('driver_ride', 'driver_pay', 'driver_account', 'website', 'other'))
  ) then
    return json_build_object('ok', false, 'error', 'bad_topic', 'field', 'topic');
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    return json_build_object('ok', false, 'error', 'bad_name', 'field', 'name');
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$') then
    return json_build_object('ok', false, 'error', 'bad_email', 'field', 'email');
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then
    return json_build_object('ok', false, 'error', 'bad_phone', 'field', 'phone');
  end if;
  -- Nobody to reply to is a message nobody can answer. A signed-in
  -- account counts: the inbox can find its address.
  if v_uid is null and v_email is null and v_phone is null then
    return json_build_object('ok', false, 'error', 'no_contact', 'field', 'contact');
  end if;
  if v_ref is not null then
    -- what a guest types: "cb7km4q", "CB 7KM4Q", "7km4q"
    if v_ref !~ '^CB-' then v_ref := 'CB-' || regexp_replace(v_ref, '^CB', ''); end if;
    if v_ref !~ '^CB-[A-HJKMNP-Z2-9]{5}$' then
      return json_build_object('ok', false, 'error', 'bad_ref', 'field', 'booking_ref');
    end if;
  end if;
  if char_length(v_message) < 10 then
    return json_build_object('ok', false, 'error', 'short_message', 'field', 'message');
  end if;
  if char_length(v_message) > 4000 then
    return json_build_object('ok', false, 'error', 'long_message', 'field', 'message');
  end if;

  v_contact := coalesce(v_email, nullif(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g'), ''));

  -- ── one sender at a time ──
  -- Two requests from the same sender in the same instant would both read
  -- the counts below before either wrote, and both pass. The lock is per
  -- sender, held to the end of this transaction, and costs nothing to
  -- anybody else.
  perform pg_advisory_xact_lock(hashtext('support:' || coalesce(v_hash, v_uid::text, v_contact, 'anon')));

  -- ── the same message, again ──
  select ref into v_existing
    from public.support_requests
   where created_at > now() - interval '30 minutes'
     and md5(message) = md5(v_message)
     and (   (v_hash    is not null and client_hash = v_hash)
          or (v_uid     is not null and user_id     = v_uid)
          or (v_contact is not null and contact_key = v_contact))
   order by created_at desc
   limit 1;
  if v_existing is not null then
    return json_build_object('ok', true, 'ref', v_existing, 'duplicate', true);
  end if;

  -- ── the limits ──
  -- 'rate_limited' is about THIS sender and says their earlier messages
  -- arrived; 'busy' is about everybody and says nothing was saved. The
  -- page words them differently for that reason.
  if v_hash is not null and (
       (select count(*) from public.support_requests where client_hash = v_hash and created_at > now() - interval '1 hour') >= c_client_hour
    or (select count(*) from public.support_requests where client_hash = v_hash and created_at > now() - interval '1 day')  >= c_client_day
  ) then
    return json_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if v_uid is not null and
     (select count(*) from public.support_requests where user_id = v_uid and created_at > now() - interval '1 hour') >= c_user_hour then
    return json_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if v_contact is not null and
     (select count(*) from public.support_requests where contact_key = v_contact and created_at > now() - interval '1 hour') >= c_contact_hour then
    return json_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if (select count(*) from public.support_requests where created_at > now() - interval '1 hour') >= c_all_hour then
    return json_build_object('ok', false, 'error', 'busy');
  end if;

  -- ── which ride, if any ──
  if v_ref is not null then
    select id into v_ride from public.rides where booking_ref = v_ref order by created_at desc limit 1;
  end if;

  -- ── the row ──
  -- A reference collision is one in tens of millions; retried rather than
  -- surfaced, because the guest did nothing wrong.
  loop
    v_tries := v_tries + 1;
    begin
      insert into public.support_requests
        (ref, user_id, role, name, email, phone, topic, booking_ref, ride_id, message,
         user_agent, client_hash, contact_key)
      values
        (private.support_ref(), v_uid, v_role, v_name, v_email, v_phone, v_topic, v_ref, v_ride, v_message,
         case when v_topic = 'website' then private.support_user_agent() end, v_hash, v_contact)
      returning ref into v_out;
      exit;
    exception when unique_violation then
      if v_tries >= 5 then raise; end if;
    end;
  end loop;

  return json_build_object('ok', true, 'ref', v_out, 'duplicate', false);
end;
$$;

-- anon as well as authenticated: the form must work for somebody with no
-- account and no session. The checks inside are the lock, not the grant.
revoke all on function public.submit_support_request(text, text, text, text, text, text, text) from public;
grant execute on function public.submit_support_request(text, text, text, text, text, text, text) to anon, authenticated;


-- ── 5. what an operator may read ──────────────────────────────────────
-- Additive, like every admin policy in docs/admin-schema.sql. There is no
-- policy for anybody else, so a submitter's direct select returns nothing
-- — they read their own through my_support_requests() below.

drop policy if exists "support_requests: read as admin" on public.support_requests;
create policy "support_requests: read as admin" on public.support_requests
  for select to authenticated using (public.is_admin());


-- ── 6. admin_update_support_request — status and note, nothing else ───
--
-- Both optional: null leaves that half alone, so changing the status does
-- not wipe a note and saving a note does not move the status.
--
-- p_seen is the updated_at the operator's screen was showing. If somebody
-- else has changed the request since, this refuses with 'moved_on' rather
-- than write over them — two people answering the same guest is the
-- failure an inbox exists to prevent, and a note silently replaced is how
-- it would start. Null skips the check.

drop function if exists public.admin_update_support_request(uuid, text, text, timestamptz);
create function public.admin_update_support_request(
  p_id     uuid,
  p_status text default null,
  p_note   text default null,
  p_seen   timestamptz default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.support_requests%rowtype;
  v_note text := case when p_note is null then null else nullif(btrim(p_note), '') end;
begin
  if not public.is_admin() then
    return json_build_object('ok', false, 'error', 'not_admin');
  end if;
  if p_status is not null and p_status not in ('new', 'in_progress', 'resolved') then
    return json_build_object('ok', false, 'error', 'bad_status');
  end if;
  if p_note is not null and char_length(p_note) > 4000 then
    return json_build_object('ok', false, 'error', 'long_note');
  end if;

  select * into v_row from public.support_requests where id = p_id for update;
  if not found then
    return json_build_object('ok', false, 'error', 'no_request');
  end if;
  if p_seen is not null and v_row.updated_at is distinct from p_seen then
    return json_build_object('ok', false, 'error', 'moved_on');
  end if;

  update public.support_requests
     set status      = coalesce(p_status, status),
         -- p_note null: leave it. p_note '' (or blank): clear it.
         admin_note  = case when p_note is null then admin_note else v_note end,
         resolved_at = case
                         when coalesce(p_status, status) = 'resolved' and status <> 'resolved' then now()
                         when coalesce(p_status, status) <> 'resolved' then null
                         else resolved_at
                       end,
         updated_at  = now(),
         updated_by  = auth.uid()
   where id = p_id
  returning * into v_row;

  -- What the row now says, read back rather than assumed: the screen
  -- shows THIS, so an update that was rewritten on the way in cannot be
  -- reported as the one that was asked for (the lesson of section 4a in
  -- docs/admin-schema.sql).
  return json_build_object(
    'ok', true,
    'status', v_row.status,
    'admin_note', v_row.admin_note,
    'updated_at', v_row.updated_at,
    'resolved_at', v_row.resolved_at
  );
end;
$$;

revoke all on function public.admin_update_support_request(uuid, text, text, timestamptz) from public;
grant execute on function public.admin_update_support_request(uuid, text, text, timestamptz) to authenticated;


-- ── 7. my_support_requests — a submitter's own, without the note ──────
-- For a signed-in guest or driver (an anonymous booking session counts).
-- Not called by the site yet; here so "can a guest see what they sent"
-- has an answer that does not involve widening a policy.

create or replace function public.my_support_requests()
returns table (
  ref text, created_at timestamptz, topic text, booking_ref text,
  message text, status text, resolved_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select s.ref, s.created_at, s.topic, s.booking_ref, s.message, s.status, s.resolved_at
    from public.support_requests s
   where auth.uid() is not null and s.user_id = auth.uid()
   order by s.created_at desc
   limit 50
$$;

revoke all on function public.my_support_requests() from public;
grant execute on function public.my_support_requests() to anon, authenticated;


-- ── 8. the email alert ────────────────────────────────────────────────
-- The booking alerts' design, at a smaller size: the DATABASE decides
-- what is due and claims it once, api/support-alerts.ts only writes and
-- sends. A trigger nudges it the moment a request lands; a cron every
-- fifteen minutes is the guarantee, so a nudge lost to a cold start, or a
-- RESEND_API_KEY added a day late, costs a delay and not the alert.
--
-- Due: pending, or failed with attempts left, or claimed and never
-- finished ten minutes ago — and made in the last two days, which is how
-- switching the alert on late does not send a backlog the inbox already
-- shows, and how a permanently failing send stops being retried.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.claim_support_alerts(p_secret text, p_limit integer default 5)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text := private.alerts_secret();
  v_rows   json;
begin
  if v_secret is null then
    return json_build_object('ok', false, 'error', 'not_configured');
  end if;
  if p_secret is null or p_secret <> v_secret then
    return json_build_object('ok', false, 'error', 'bad_secret');
  end if;

  with due as (
    select id from public.support_requests
     where created_at > now() - interval '2 days'
       and (   alert_status = 'pending'
            or (alert_status = 'failed'  and alert_attempts < 5)
            or (alert_status = 'sending' and alert_claimed_at < now() - interval '10 minutes'))
     order by created_at
     limit greatest(1, least(coalesce(p_limit, 5), 20))
     for update skip locked
  ),
  claimed as (
    update public.support_requests s
       set alert_status = 'sending', alert_attempts = s.alert_attempts + 1, alert_claimed_at = now()
      from due where s.id = due.id
    returning s.*
  )
  select coalesce(json_agg(json_build_object(
           'id', c.id, 'ref', c.ref, 'created_at', c.created_at, 'role', c.role,
           'name', c.name, 'email', c.email, 'phone', c.phone, 'topic', c.topic,
           'booking_ref', c.booking_ref, 'ride_id', c.ride_id, 'message', c.message,
           'user_agent', c.user_agent, 'signed_in', c.user_id is not null,
           'attempts', c.alert_attempts
         ) order by c.created_at), '[]'::json)
    into v_rows
    from claimed c;

  return json_build_object('ok', true, 'requests', v_rows);
end;
$$;

create or replace function public.finish_support_alert(
  p_secret text, p_id uuid, p_ok boolean, p_detail text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text := private.alerts_secret();
begin
  if v_secret is null or p_secret is null or p_secret <> v_secret then
    return json_build_object('ok', false, 'error', 'bad_secret');
  end if;
  update public.support_requests
     set alert_status  = case when p_ok then 'sent' else 'failed' end,
         alert_sent_at = case when p_ok then now() else alert_sent_at end,
         alert_error   = case when p_ok then null else left(p_detail, 500) end
   where id = p_id and alert_status = 'sending';
  return json_build_object('ok', found);
end;
$$;

-- Callable with the public key: the secret check inside is the lock, and
-- without the secret both answer 'bad_secret' and touch nothing.
revoke all on function public.claim_support_alerts(text, integer) from public;
revoke all on function public.finish_support_alert(text, uuid, boolean, text) from public;
grant execute on function public.claim_support_alerts(text, integer) to anon, authenticated;
grant execute on function public.finish_support_alert(text, uuid, boolean, text) to anon, authenticated;

create or replace function private.poke_support_alerts()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text := private.alerts_secret();
begin
  if v_secret is null then return; end if;
  perform net.http_post(
    url                  := 'https://cabbystransfer.com/api/support-alerts',
    headers              := jsonb_build_object(
                              'Content-Type', 'application/json',
                              'Authorization', 'Bearer ' || v_secret),
    body                 := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function private.poke_support_alerts() from public, anon, authenticated;

create or replace function private.support_alert_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- An alert must never cost a request. If the nudge cannot be queued,
  -- the request is saved and the next cron run sends the email.
  begin
    perform private.poke_support_alerts();
  exception when others then
    raise warning 'support alert nudge failed, the cron will catch it: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function private.support_alert_on_insert() from public, anon, authenticated;

drop trigger if exists support_alert_on_insert on public.support_requests;
create trigger support_alert_on_insert
  after insert on public.support_requests
  for each row execute function private.support_alert_on_insert();

-- Scheduling under the same name again replaces the job, so re-running
-- this file does not stack a second one.
select cron.schedule('support-alerts', '*/15 * * * *', $$select private.poke_support_alerts()$$);


-- ── 9. tell PostgREST ─────────────────────────────────────────────────
-- Without this the page gets "Could not find the function
-- public.submit_support_request(...) in the schema cache" against a
-- function that is plainly there — which the page reports as "not set up
-- yet", correctly but confusingly.

notify pgrst, 'reload schema';


-- ── Checking on it ────────────────────────────────────────────────────
--
-- The newest requests and whether their alert went:
--   select ref, created_at, role, topic, status, alert_status, alert_attempts, alert_error
--     from public.support_requests order by created_at desc limit 20;
--
-- Whether the endpoint answered (200 is good; 401 means the secret did not
-- match, 501 means RESEND_API_KEY is missing in Vercel):
--   select id, status_code, left(content::text, 200), created
--     from net._http_response order by created desc limit 10;
--
-- To stop the alerts:  select cron.unschedule('support-alerts');
