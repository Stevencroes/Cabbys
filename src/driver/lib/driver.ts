// The driver portal's only conversation with Supabase.
//
// Two rules from the brief live here and nowhere else:
//  · unassigned jobs come from the open_rides VIEW, never the rides table,
//    because the view withholds the passenger's identity and the pin until
//    the ride is actually theirs;
//  · accepting calls the claim_ride RPC, never an update, so two drivers
//    tapping at the same moment cannot both win.
import { supabase } from "../../lib/supabase";
import { driverPayoutUsd, rowSeatsUsd } from "../../lib/quote";
import { addMonths, arubaInstant } from "../../lib/datetime";
import { vehicleDisplayName } from "../../data/vehicles";
import {
  DOC_MAX_BYTES, documentPath,
  type DocumentRecord, type DocumentStatus,
} from "./documents";

export type DriverStatus = "pending" | "approved" | "suspended";

/** Did a write land, and if not, in whose words. Shared by every driver
    action that can be refused server-side. */
export type StatusResult = { ok: true } | { ok: false; detail: string };

export interface DriverProfile {
  id: string;
  fullName: string;
  /** the signed-in address — filled by the gate from auth, not the row */
  email: string | null;
  phone: string | null;
  /** the single free-text line older rows have, kept as a fallback */
  vehicle: string | null;
  plate: string | null;
  make: string | null;
  model: string | null;
  colour: string | null;
  year: number | null;
  /** capacity of the car, not the party on any one ride */
  seats: number | null;
  bags: number | null;
  photoUrl: string | null;
  status: DriverStatus;
  rating: number | null;
  tripsCount: number;
  isOnline: boolean;
  /** sedan | suv | transit | sprinter, set by an operator; null until it
      is. Decides which open rides this driver sees and may claim (see
      docs/driver-matching-schema.sql). */
  vehicleClass: VehicleClass | null;
}

export const VEHICLE_CLASSES = ["sedan", "suv", "transit", "sprinter"] as const;
export type VehicleClass = (typeof VEHICLE_CLASSES)[number];

/** The class a ride asked for, from whichever column its insert tier wrote
    — the TypeScript twin of public.ride_vehicle_class(). */
export function rideVehicleClass(cls: unknown, type: unknown): string | null {
  const pick = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : null);
  return pick(cls) ?? pick(type);
}

function toVehicleClass(v: unknown): VehicleClass | null {
  const c = typeof v === "string" ? v.trim().toLowerCase() : "";
  return (VEHICLE_CLASSES as readonly string[]).includes(c) ? (c as VehicleClass) : null;
}

/**
 * Can this driver take this ride? The pool view already filters by class
 * once docs/driver-matching-schema.sql has run; this is the same rule on
 * the client, so a stale list or an offer can't put a Sprinter booking in
 * front of a sedan. A ride with no class on record matches anyone, as in
 * SQL. A driver with no class set matches nothing.
 */
export function carFits(driverClass: VehicleClass | null, job: Pick<OpenJob, "vehicleClass">): boolean {
  if (!job.vehicleClass) return true;
  return driverClass !== null && job.vehicleClass === driverClass;
}

/** A claimable job. Deliberately has no passenger contact and no pin. */
export interface OpenJob {
  id: string;
  status: string;
  scheduledAt: string | null;
  pickup: string;
  dropoff: string;
  vehicle: string | null;
  /** the class id the guest booked ("sedan"…), for matching to a driver */
  vehicleClass: string | null;
  passengers: number | null;
  luggage: number | null;
  childSeats: number | null;
  /** the CUSTOMER's fare, in florin, exactly as the ride row stores it.
      Named for its currency and its owner on purpose: it was called `fare`,
      and every driver screen printed it under a dollar sign as though it
      were the driver's own money in dollars. It is neither. */
  fareAwg: number | null;
  /** what this job pays the DRIVER, in USD, after Cabby's commission —
      the only money figure a driver screen should ever show. Child seat
      money is in it whole; see driverPayoutUsd. */
  payoutUsd: number | null;
  bookingRef: string | null;
}

/** An assigned job — everything above, plus what was withheld. */
export interface AssignedJob extends OpenJob {
  contactName: string | null;
  contactPhone: string | null;
  flightNumber: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  pickupNote: string | null;
  /**
   * Everything the booking was told, as one " · "-joined string.
   *
   * Written by Step3Details.ensureRide() and, until now, read by nothing.
   * It carries the typed address behind a custom pickup and the guest's
   * own note about it, the child seats WITH their ages, the flight's
   * landing or departure time, and the return leg — none of which the
   * driver had any other way to see. A villa pickup's entire usable
   * detail was sitting in this column being ignored.
   *
   * Assigned-only on purpose: open_rides omits it, because "Pickup
   * address: Villa Sunrise 14 (blue gate)" is exactly the kind of thing
   * the pool is designed not to hand out before a job is claimed.
   */
  bookingNotes: string | null;
  /** set only by loadCompleted — when the money was actually earned */
  completedAt?: string | null;
  /** when the driver reported reaching the pickup, and pulling away */
  arrivedAt: string | null;
  startedAt: string | null;
}

/** One row as PostgREST hands it back. Exported because the admin portal
    reads the same two tables and must read them the same way. */
export type Row = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nStr = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const nNum = (v: unknown): number | null => (typeof v === "number" ? v : null);

// The rides table inserts in three tiers — core, +coords, +contact — so an
// older row may only have the earliest one (see bookingPayload.ts). Same
// columns, same fallback order MyTrips.tsx already uses; this is the one
// place the driver side does it, so both readers of `rides` (this file's
// select("*") calls and the open_rides view, which passes every tiered
// column through raw) land on the same value.
export function effectiveScheduledAt(r: Row): string | null {
  const date = nStr(r.scheduled_date);
  if (date) return arubaInstant(date, nStr(r.scheduled_time) ?? "");
  return nStr(r.scheduled_at);
}

function toOpen(r: Row): OpenJob {
  const fare = nNum(r.fare_total) ?? nNum(r.price);
  return {
    id: str(r.id),
    status: str(r.status) || "confirmed",
    scheduledAt: effectiveScheduledAt(r),
    pickup: str(r.pickup_location),
    dropoff: str(r.dropoff_location),
    // the guest-facing name, not the stored id (see vehicleDisplayName)
    vehicle: vehicleDisplayName(nStr(r.vehicle_class) ?? nStr(r.vehicle_type)),
    vehicleClass: rideVehicleClass(r.vehicle_class, r.vehicle_type),
    passengers: nNum(r.passengers_count),
    luggage: nNum(r.luggage_count),
    childSeats: nNum(r.child_seats),
    fareAwg: fare,
    payoutUsd: fare == null ? null : driverPayoutUsd(fare, rowSeatsUsd(r)),
    bookingRef: nStr(r.booking_ref),
  };
}

function toAssigned(r: Row): AssignedJob {
  return {
    ...toOpen(r),
    contactName: nStr(r.contact_name),
    contactPhone: nStr(r.contact_phone),
    flightNumber: nStr(r.flight_number),
    pickupLat: nNum(r.pickup_lat),
    pickupLng: nNum(r.pickup_lng),
    pickupNote: nStr(r.pickup_note),
    bookingNotes: nStr(r.notes),
    arrivedAt: nStr(r.arrived_at),
    startedAt: nStr(r.started_at),
  };
}

export interface AuthedUser {
  id: string;
  email: string | null;
  /** the name given when the account was made (user_metadata.full_name) */
  name?: string | null;
}

/**
 * The signed-in Supabase user, independent of whether a drivers row exists
 * for them. Split from loadDriverById so the gate can tell "not signed in"
 * apart from "signed in, but this account has no driver profile" — those
 * need different screens and different fixes.
 */
export async function getAuthedUser(): Promise<AuthedUser | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  // An ANONYMOUS session is a guest's booking receipt, not an identity
  // (see useAuth's `account`). Counted as signed in, a guest who booked
  // and then opened /driver landed on "No driver profile for this account"
  // with no email to show; now that that screen is an application, they
  // would have been offered one their account can never complete. They
  // get the sign-in / apply screen like anyone else without an account.
  if (!user || user.is_anonymous) return null;
  const name = user.user_metadata?.full_name;
  return { id: user.id, email: user.email ?? null, name: typeof name === "string" ? name : null };
}

/** What an applicant gives before anything else: who to put on a booking. */
export interface Application {
  firstName: string;
  lastName: string;
  phone: string;
}

/**
 * Create the signed-in account's own drivers row, as 'pending'.
 *
 * Through apply_as_driver (docs/driver-signup-schema.sql), never a plain
 * insert: there is no insert policy on drivers, on purpose — one loose
 * enough to let a driver add their row would let them add it approved.
 * The function sets user_id and status itself and refuses an anonymous
 * session; applying again on an account that already has a row changes
 * nothing.
 *
 * A function that is not there yet answers with Postgres' "could not find
 * the function", which says nothing to a driver and everything to whoever
 * runs the database — so it is told apart and named, rather than shown
 * raw or, worse, read as a refusal.
 */
/** `setup` marks the one failure that is Cabby's to fix, not the driver's. */
export type ApplyResult = { ok: true } | { ok: false; detail: string; setup?: boolean };

export async function applyAsDriver(a: Application): Promise<ApplyResult> {
  const { data, error } = await supabase.rpc("apply_as_driver", {
    p_first: a.firstName,
    p_last: a.lastName,
    p_phone: a.phone,
  });
  if (error) {
    const missing = error.code === "PGRST202" || /could not find the function|does not exist/i.test(error.message ?? "");
    return missing
      ? { ok: false, setup: true, detail: "Applications aren't switched on yet. Message Cabby's and we'll sort it out." }
      : { ok: false, detail: error.message || "Your application didn't send." };
  }
  const r = (data ?? {}) as Row;
  if (r.ok === true) return { ok: true };
  const why = str(r.error);
  return {
    ok: false,
    detail:
      why === "missing_details" ? "Add your first name and a phone number we can reach you on."
      : why === "anonymous" || why === "not_signed_in" ? "Sign in or create an account first, then apply."
      : why || "Your application didn't send.",
  };
}

/**
 * The drivers row for a given auth uid.
 *
 * Answers in two parts on purpose: a missing ROW and an unreadable TABLE
 * are different problems with different fixes, and the gate has to say
 * which one it hit. See the note inside.
 *
 * Matches on `user_id`, not `id`: this project's drivers table has its own
 * primary key separate from the account it belongs to, with `user_id` as
 * the column that actually points at auth.users. `DriverProfile.id` is
 * deliberately set to the auth uid passed in, not the row's own id —
 * rides.driver_id and both RPCs key on auth.uid(), so everything
 * downstream (loading a driver's assigned rides, claiming, status
 * changes) needs the auth id, not the drivers row's internal one.
 */
export interface DriverLookup {
  /** null when this account genuinely has no drivers row */
  driver: DriverProfile | null;
  /** non-null when the table could not be read at all */
  error: string | null;
}

export async function loadDriverById(uid: string): Promise<DriverLookup> {
  const { data, error } = await supabase
    .from("drivers")
    .select("*")
    .eq("user_id", uid)
    .maybeSingle();
  // The distinction this function exists to make. `error` is a table that
  // could not be read — no migration, an RLS policy that admits nobody, a
  // dead connection. `!data` is a table that was read fine and has no row
  // for this account. Collapsing both to null is why a driver on a bad
  // hotel wifi was told their account does not exist.
  if (error) return { driver: null, error: error.message || "The drivers table could not be read." };
  if (!data) return { driver: null, error: null };
  return { driver: toDriverProfile(data as Row, uid), error: null };
}

/**
 * One drivers row, in the portal's words.
 *
 * Split out of loadDriverById and exported so the admin portal — which
 * reads the whole table rather than one row — maps it identically. A
 * second mapper would drift: the name is assembled from first_name and
 * last_name with a full_name fallback, the status is narrowed to the
 * three the check constraint allows, and an unknown value lands on
 * 'pending' rather than being trusted. An operator deciding whether to
 * approve somebody has to be looking at the same row the driver's own
 * gate is looking at, or the two screens disagree about who is approved.
 *
 * `uid` is passed rather than read off the row because callers differ on
 * where the auth id comes from — the gate already holds it from the
 * session, the admin list takes it from user_id. Either way it is the
 * AUTH id, never drivers.id: rides.driver_id and every RPC key on it.
 */
export function toDriverProfile(r: Row, uid: string): DriverProfile {
  const status = str(r.status);
  const splitName = [str(r.first_name), str(r.last_name)].filter(Boolean).join(" ").trim();
  return {
    id: uid,
    fullName: splitName || str(r.full_name),
    email: nStr(r.email),
    phone: nStr(r.phone),
    vehicle: nStr(r.vehicle),
    plate: nStr(r.plate),
    make: nStr(r.vehicle_make),
    model: nStr(r.vehicle_model),
    colour: nStr(r.vehicle_colour),
    year: nNum(r.vehicle_year),
    seats: nNum(r.seats),
    bags: nNum(r.bags),
    photoUrl: nStr(r.photo_url),
    status: (status === "approved" || status === "suspended" ? status : "pending") as DriverStatus,
    rating: nNum(r.rating),
    tripsCount: nNum(r.trips_count) ?? 0,
    isOnline: r.is_online === true,
    vehicleClass: toVehicleClass(r.vehicle_class),
  };
}

/**
 * Going on or off duty.
 *
 * Reports whether it landed. The shell flips the switch optimistically —
 * it has to, a toggle that waits for a round trip feels broken — but a
 * write that then fails leaves the portal saying "Online" over a database
 * row that says otherwise, and a driver sitting out a shift wondering why
 * no work is coming. Silence was the wrong answer to that.
 */
export async function setOnline(isOnline: boolean): Promise<boolean> {
  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user?.id;
  if (!uid) return false;
  const { error } = await supabase.from("drivers").update({ is_online: isOnline }).eq("user_id", uid);
  return !error;
}

/**
 * The driver's own phone number.
 *
 * The one field on the profile they are allowed to change, and the portal
 * used to say otherwise — "Message us to change them" sat under all three
 * rows, including this one. The database has always permitted it: see the
 * "drivers: update own" policy in docs/driver-schema.sql, which admits an
 * update to their own row and blocks only a change to `status`. Vehicle
 * and plate are Cabby's to set, and still say so; a number a guest has to
 * reach them on is theirs.
 */
export async function saveDriverPhone(phone: string): Promise<StatusResult> {
  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user?.id;
  if (!uid) return { ok: false, detail: "You're not signed in any more." };
  const { error } = await supabase.from("drivers").update({ phone }).eq("user_id", uid);
  if (error) return { ok: false, detail: error.message || "The change didn't save." };
  return { ok: true };
}

/**
 * The driver's own name.
 *
 * v8 — identifiable() has required a name since the stamp chain was
 * built, and nothing in the portal could ever set one. A driver whose
 * drivers row had no name could fill in colour, make, model, plate and
 * photo, watch the car save, and still be told "your guests can't spot
 * you" with no control anywhere to fix it — a dead end, and the screen
 * gave no hint which of the four pieces was missing.
 *
 * It matters beyond the nag: claim_ride stamps rides.driver_name from
 * the same value, so a blank one puts a guest at arrivals looking for a
 * plate with nobody's name against it.
 *
 * v8.1 — WRITES first_name/last_name, NOT full_name. The first version
 * wrote full_name and would have failed outright on the live database:
 * that column does not exist there. This table predates the project and
 * carries a first/last pair, which is also what toDriverProfile reads
 * FIRST — so writing full_name would have been doubly wrong, erroring
 * where the column is absent and being ignored where it is not.
 *
 * Split on the first space, which is a guess about people's names and a
 * bad one in general. It is acceptable here only because nothing reads
 * the halves apart: toDriverProfile joins them straight back together,
 * and the driver sees whatever they typed.
 */
export async function saveDriverName(name: string): Promise<StatusResult> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return { ok: false, detail: "Tell us your name — it goes on the booking your guest is holding." };
  const cut = clean.indexOf(" ");
  const first = cut === -1 ? clean : clean.slice(0, cut);
  const last = cut === -1 ? "" : clean.slice(cut + 1);

  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user?.id;
  if (!uid) return { ok: false, detail: "You're not signed in any more." };
  const { error } = await supabase
    .from("drivers")
    .update({ first_name: first, last_name: last })
    .eq("user_id", uid);
  if (error) return { ok: false, detail: error.message || "The change didn't save." };
  return { ok: true };
}

/** Today's assigned work, soonest first. */
export interface JobList {
  jobs: AssignedJob[];
  /** non-null when the query failed, not when the driver has no work */
  error: string | null;
}

export async function loadAssigned(driverId: string): Promise<JobList> {
  const { data, error } = await supabase
    .from("rides")
    .select("*")
    .eq("driver_id", driverId)
    .in("status", ["driver_assigned", "en_route", "arrived", "in_progress"])
    .order("scheduled_at", { ascending: true });
  if (error) return { jobs: [], error: error.message };
  if (!Array.isArray(data)) return { jobs: [], error: null };
  return { jobs: (data as Row[]).map(toAssigned), error: null };
}

/**
 * Work that was taken away.
 *
 * A ride cancelled under a driver used to leave their world without a
 * word: loadAssigned filters it out, loadCompleted never held it, and
 * nothing else asks. The job simply stopped being on the roster — which
 * on the morning of a 6am airport run is indistinguishable from the
 * roster being wrong, and a driver who trusts the roster drives to the
 * airport for a ride that was called off the night before.
 *
 * Read separately rather than folded into loadAssigned, because "the
 * work I have" and "the work I had" answer different questions: the
 * live-ride bar, the next-job figure and the jobs-left count all mean
 * the first, and quietly widening that query would have put a cancelled
 * ride in every one of them.
 */
export async function loadCancelled(driverId: string, limit = 40): Promise<JobList> {
  const { data, error } = await supabase
    .from("rides")
    .select("*")
    .eq("driver_id", driverId)
    .eq("status", "cancelled")
    .order("scheduled_at", { ascending: false })
    .limit(limit);
  if (error) return { jobs: [], error: error.message };
  if (!Array.isArray(data)) return { jobs: [], error: null };
  return { jobs: (data as Row[]).map(toAssigned), error: null };
}

/**
 * Finished work, most recent first. Ordered and dated by completed_at,
 * not scheduled_at: a job booked Friday and driven Saturday belongs to
 * Saturday's money.
 */
export async function loadCompleted(driverId: string, limit = 60): Promise<JobList> {
  const { data, error } = await supabase
    .from("rides")
    .select("*")
    .eq("driver_id", driverId)
    .eq("status", "completed")
    .order("completed_at", { ascending: false })
    .limit(limit);
  if (error) return { jobs: [], error: error.message };
  if (!Array.isArray(data)) return { jobs: [], error: null };
  return {
    jobs: (data as Row[]).map((r) => ({ ...toAssigned(r), completedAt: nStr(r.completed_at) })),
    error: null,
  };
}

/**
 * One stretch of the calendar, by when each ride was BOOKED FOR.
 *
 * History used to ask loadCompleted for 60 rides, then 120, then 180 as
 * a driver kept tapping "Show earlier trips" — every tap re-reading every
 * ride already on screen, and a dispute about March meaning a scroll
 * through everything since. It reads one month at a time now, so a page
 * costs what the month holds and nothing more.
 *
 * `from` is inclusive and `to` exclusive, both ISO instants (see
 * monthBounds). Filtered on scheduled_at rather than completed_at on
 * purpose: a range has to hold cancelled rides too, which were never
 * completed, and the two loaders must slice the calendar the same way.
 * Same select and the same row mapping as loadCompleted / loadCancelled,
 * which stay as they are for the screens that want "the latest N".
 *
 * The limit is a ceiling, not a page: no driver drives a thousand rides
 * in a month, so a month never comes back cut short.
 */
const RANGE_CEILING = 1000;

function rangeQuery(driverId: string, status: "completed" | "cancelled", from: string, to: string) {
  return supabase
    .from("rides")
    .select("*")
    .eq("driver_id", driverId)
    .eq("status", status)
    .gte("scheduled_at", from)
    .lt("scheduled_at", to)
    .order("scheduled_at", { ascending: false })
    .limit(RANGE_CEILING);
}

export async function loadCompletedRange(driverId: string, from: string, to: string): Promise<JobList> {
  const { data, error } = await rangeQuery(driverId, "completed", from, to);
  if (error) return { jobs: [], error: error.message };
  if (!Array.isArray(data)) return { jobs: [], error: null };
  return {
    jobs: (data as Row[]).map((r) => ({ ...toAssigned(r), completedAt: nStr(r.completed_at) })),
    error: null,
  };
}

export async function loadCancelledRange(driverId: string, from: string, to: string): Promise<JobList> {
  const { data, error } = await rangeQuery(driverId, "cancelled", from, to);
  if (error) return { jobs: [], error: error.message };
  if (!Array.isArray(data)) return { jobs: [], error: null };
  return { jobs: (data as Row[]).map(toAssigned), error: null };
}

/**
 * The month `iso` falls in, as the two instants a range query takes:
 * midnight on the 1st in Aruba, and midnight on the 1st of the next. In
 * UTC both are 04:00 — reading them off the browser's clock would file
 * the last evening of every month under the next one.
 */
export function monthBounds(iso: string): { from: string; to: string } {
  const first = `${iso.slice(0, 7)}-01`;
  return { from: arubaInstant(first, "00:00"), to: arubaInstant(addMonths(first, 1), "00:00") };
}

/**
 * Minutes until pickup, or null when the ride has no time on it.
 * Shared so "is this happening now?" means the same thing everywhere.
 */
export function minutesUntilPickup(job: Pick<OpenJob, "scheduledAt">, now = Date.now()): number | null {
  if (!job.scheduledAt) return null;
  const t = new Date(job.scheduledAt).getTime();
  return isNaN(t) ? null : Math.round((t - now) / 60_000);
}

/**
 * Claiming a job three days out is scheduling, not dispatch. Only a job
 * about to happen should drop the driver straight onto the live screen;
 * anything further away belongs in the agenda, where they can plan around
 * it. Ninety minutes is roughly "leave now or soon" for an island this
 * size — past that, opening the running-a-job screen would be a lie.
 */
export const IMMINENT_MINUTES = 90;

export function isImminent(job: Pick<OpenJob, "scheduledAt">, now = Date.now()): boolean {
  const mins = minutesUntilPickup(job, now);
  // no time at all → treat as now; already-late still counts as live
  return mins === null || mins <= IMMINENT_MINUTES;
}

/**
 * Claimable work. The view, not the table — see the note at the top.
 *
 * Returns the error rather than swallowing it. This one query is the whole
 * pool, and the two ways it can come back empty need different words on
 * screen: "nothing to claim right now" is the quiet, ordinary case, while a
 * missing view or an RLS policy that won't admit unclaimed rides is a setup
 * problem that will never fix itself. Reporting both as [] hid exactly that
 * — the pool read "Pool's empty" while rides were piling up behind it.
 */
export interface OpenPool {
  jobs: OpenJob[];
  /** non-null when the query itself failed, not when nobody has booked */
  error: string | null;
}

export async function loadOpen(): Promise<OpenPool> {
  const { data, error } = await supabase
    .from("open_rides")
    .select("*")
    .order("scheduled_at", { ascending: true });
  if (error) return { jobs: [], error: error.message };
  if (!Array.isArray(data)) return { jobs: [], error: null };
  return { jobs: (data as Row[]).map(toOpen), error: null };
}

export type ClaimReason = "already_taken" | "not_approved" | "offline" | "wrong_vehicle" | "unknown";

export type ClaimResult =
  | { ok: true; rideId: string }
  /** `detail` carries the database's own words when there are any — a
   *  claim that fails silently is indistinguishable from a dead button. */
  | { ok: false; error: ClaimReason; detail?: string };

/**
 * Accept a job. Losing the race is normal, not a failure — the caller
 * quietly drops the card and refreshes rather than showing a dialog.
 */
export async function claimRide(rideId: string): Promise<ClaimResult> {
  const { data, error } = await supabase.rpc("claim_ride", { p_ride_id: rideId });
  if (error) {
    return { ok: false, error: "unknown", detail: error.message || "The claim call failed." };
  }
  const r = (data ?? {}) as Row;
  if (r.ok === true) return { ok: true, rideId: str(r.ride_id) || rideId };
  const why = str(r.error);
  if (why === "already_taken" || why === "not_approved" || why === "offline" || why === "wrong_vehicle") {
    return { ok: false, error: why };
  }
  return { ok: false, error: "unknown", detail: why || "The claim was refused without a reason." };
}

export type RideStatus = "en_route" | "arrived" | "in_progress" | "completed";

/**
 * Same shape as ClaimResult, and for the same reason. This returned a
 * bare boolean, so the ride screen had nothing to say when a step
 * refused: the driver tapped "I've arrived", the button un-pressed
 * itself, and the ride stayed where it was with no word anywhere about
 * why. `not_yours` and `not_approved` are the two the database actually
 * answers with, and both are worth reading — one means the job was
 * reassigned under them, the other that their account has been
 * suspended mid-shift.
 */
const STATUS_REASONS: Record<string, string> = {
  not_yours: "This job isn't yours any more — it may have been reassigned.",
  not_approved: "Your account isn't approved to take jobs right now.",
  bad_status: "That step isn't allowed from where this ride is.",
  ride_closed: "This ride has been called off. Don't drive to it.",
};

export async function setRideStatus(rideId: string, status: RideStatus): Promise<StatusResult> {
  const { data, error } = await supabase.rpc("set_ride_status", {
    p_ride_id: rideId,
    p_status: status,
  });
  if (error) return { ok: false, detail: error.message || "The update didn't reach the server." };
  const r = (data ?? {}) as Row;
  if (r.ok === true) return { ok: true };
  const why = str(r.error);
  return { ok: false, detail: STATUS_REASONS[why] ?? why ?? "The update was refused." };
}

/**
 * Hand a job back to the pool.
 *
 * The inverse of claimRide, and the gap that made claiming feel one-way.
 * A driver whose car will not start has to be able to give a job back, or
 * the ride stays assigned to somebody who cannot drive it while the pool
 * shows nothing and dispatch knows nothing.
 *
 * Narrow on purpose, and the database is the one enforcing it: only a job
 * that has not started, and only outside the two-hour window where a
 * handback stops being scheduling and becomes a no-show. Inside it, the
 * answer is a phone call, and the screen says so instead of offering a
 * button that would be refused.
 */
const RELEASE_REASONS: Record<string, string> = {
  too_late:
    "It's too close to the pickup to hand back here. Message Cabby's — somebody has to be found and briefed, and that's a phone call.",
  already_started: "This job is already running, so it can't be handed back.",
  not_yours: "This job isn't yours any more.",
  // v8. This case used to arrive as not_yours — a flat lie to a driver
  // looking at the job on their own roster. A ride with no pickup time is
  // one we cannot measure the handback window against.
  no_time:
    "This job has no pickup time on it, so we can't tell how close it is. Message Cabby's and we'll sort it.",
};

export async function releaseRide(rideId: string, reason: string): Promise<StatusResult> {
  const { data, error } = await supabase.rpc("release_ride", {
    p_ride_id: rideId,
    p_reason: reason,
  });
  if (error) return { ok: false, detail: error.message || "The handback didn't reach the server." };
  const r = (data ?? {}) as Row;
  if (r.ok === true) return { ok: true };
  const why = str(r.error);
  return { ok: false, detail: RELEASE_REASONS[why] ?? why ?? "The handback was refused." };
}

/**
 * Is a handback even on the table for this job?
 *
 * Mirrors what release_ride() will allow, so the portal never shows a
 * control the database is going to refuse. The server is still the
 * authority — this only decides whether to offer it.
 */
export const RELEASE_MINUTES = 120;

export function canRelease(job: Pick<AssignedJob, "status" | "scheduledAt">, now = Date.now()): boolean {
  if (job.status !== "driver_assigned") return false;
  const mins = minutesUntilPickup(job, now);
  return mins != null && mins > RELEASE_MINUTES;
}

/**
 * The car, in the words a guest identifies it by.
 *
 * Colour first, because somebody scanning a kerb outside arrivals sees a
 * colour before they see a badge. Falls back to the single free-text
 * `vehicle` line for a driver whose row predates the structured fields,
 * so nobody loses what they already had.
 */
export function vehicleLabel(d: Pick<DriverProfile, "colour" | "make" | "model" | "vehicle">): string {
  const built = [d.colour, d.make, d.model].filter(Boolean).join(" ").trim();
  return built || d.vehicle || "";
}

/**
 * Can a guest identify this driver at a kerb?
 *
 * The whole stamp chain — claim_ride writing the car onto the ride, My
 * Trips reading it back — does nothing at all for a driver who has not
 * said what they drive. An unfilled profile reproduces exactly the fault
 * the chain was built to fix, silently, one driver at a time. So this is
 * asked out loud in the portal rather than left to be discovered by a
 * guest standing outside arrivals.
 *
 * All four: a name, a car, a plate and a face. A name too, because "your
 * driver" beside a plate is worse than a name beside a plate and the
 * drivers row may have neither first_name nor full_name — and a face,
 * because a plate identifies the CAR and a guest is also deciding
 * whether to get in with the person holding the door.
 */
export function identifiable(d: DriverProfile): boolean {
  return missingIdentity(d).length === 0;
}

/**
 * Which of the four is missing, in the words the driver has to act on.
 *
 * v8 — identifiable() answered yes or no, and the band it fed said "no
 * car on record" whichever piece was absent. A driver with a photo, a
 * colour and a plate on file was told to add a car; the thing actually
 * missing was their name, which no screen offered to set. Naming the gap
 * is the difference between a nag and an instruction.
 *
 * Ordered the way the profile screen is, so "add your name and your
 * plate" reads top to bottom against the form.
 */
export function missingIdentity(d: DriverProfile): string[] {
  const gaps: string[] = [];
  if (!d.fullName.trim()) gaps.push("your name");
  if (!vehicleLabel(d)) gaps.push("your car");
  if (!d.plate?.trim()) gaps.push("your plate");
  if (!d.photoUrl?.trim()) gaps.push("a photo of yourself");
  return gaps;
}

export interface VehicleDetails {
  make: string;
  model: string;
  colour: string;
  year: number | null;
  plate: string;
  seats: number | null;
  bags: number | null;
  /** a newly uploaded photo's public URL, or null to keep the stored one */
  photoUrl?: string | null;
}

/**
 * Save the car — and re-stamp every ride of theirs that has not happened.
 *
 * The stamp on a ride is what a guest reads, and it is denormalised on
 * purpose: a passenger cannot read the drivers table at all, and the
 * stamp is the honest record of who drove on the day. The cost is that a
 * driver who changes cars on Tuesday leaves Monday's stamp on
 * Wednesday's booking, so the database updates both in one call. Rides
 * already driven keep the car that drove them.
 */
export async function saveVehicle(v: VehicleDetails): Promise<StatusResult> {
  const { data, error } = await supabase.rpc("save_driver_vehicle", {
    p_make: v.make,
    p_model: v.model,
    p_colour: v.colour,
    p_year: v.year,
    p_plate: v.plate,
    p_seats: v.seats,
    p_bags: v.bags,
    p_photo: v.photoUrl ?? null,
  });
  if (error) return { ok: false, detail: error.message || "The car didn't save." };
  const r = (data ?? {}) as Row;
  if (r.ok === true) return { ok: true };
  return {
    ok: false,
    detail: str(r.error) === "no_driver"
      ? "We can't find a driver record for this account."
      : str(r.error) || "The car wasn't saved.",
  };
}

/** What a photo may be, so a driver learns the limit before the upload. */
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Put a driver's face in the public bucket and hand back its URL.
 *
 * Named by their auth uid, which is what the storage policy keys on — a
 * driver can only ever overwrite their own. `upsert` because the second
 * photo has to replace the first rather than pile up beside it.
 */
export async function uploadDriverPhoto(file: File): Promise<
  { ok: true; url: string } | { ok: false; detail: string }
> {
  if (!file.type.startsWith("image/")) {
    return { ok: false, detail: "That isn't an image — a photo from your phone's camera roll works." };
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return { ok: false, detail: "That photo is over 4MB. Most phones can send a smaller copy." };
  }
  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user?.id;
  if (!uid) return { ok: false, detail: "You're not signed in any more." };

  const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${uid}/face.${ext}`;
  const { error } = await supabase.storage
    .from("driver-photos")
    .upload(path, file, { upsert: true, contentType: file.type });
  if (error) return { ok: false, detail: error.message || "The photo didn't upload." };

  const { data } = supabase.storage.from("driver-photos").getPublicUrl(path);
  // a cache-buster, or the browser keeps showing the face they replaced
  return { ok: true, url: `${data.publicUrl}?v=${Date.now()}` };
}

/** One ride the driver already holds. */
export async function loadRide(rideId: string): Promise<AssignedJob | null> {
  const { data, error } = await supabase.from("rides").select("*").eq("id", rideId).maybeSingle();
  if (error || !data) return null;
  return toAssigned(data as Row);
}

/* ── the application's paperwork ───────────────────────────────────────
   The list of documents is data, and it lives in ./documents.ts. What
   lives here is the only thing that file deliberately does not have: the
   conversation with Supabase. Same split as everywhere else in this
   portal — the rules are testable without a database, the queries are in
   the one file that talks to one. */

/**
 * The documents a driver has actually sent.
 *
 * Two parts, for the reason loadDriverById answers in two parts: a driver
 * who has uploaded nothing and a table that could not be read look
 * identical as an empty array, and the first is an ordinary Tuesday while
 * the second means docs/onboarding-schema.sql has not been run. A
 * checklist that shows five outstanding documents over an unreadable
 * table would have a driver uploading a licence they already sent, being
 * told nothing landed, and doing it again.
 *
 * Takes the auth uid rather than reading the session, so the admin board
 * can ask the same question about somebody else through the same
 * function. RLS decides which of the two is allowed: "driver documents:
 * read own" for the driver, "driver documents: read as admin" for the
 * operator, and nobody else sees anything.
 */
export interface DocumentList {
  documents: DocumentRecord[];
  /** non-null when the query failed, not when nothing has been sent */
  error: string | null;
}

export async function loadDriverDocuments(uid: string): Promise<DocumentList> {
  const { data, error } = await supabase
    .from("driver_documents")
    .select("*")
    .eq("driver_user_id", uid);
  if (error) {
    return { documents: [], error: error.message || "Your documents couldn't be read." };
  }
  if (!Array.isArray(data)) return { documents: [], error: null };
  return { documents: (data as Row[]).map(toDocumentRecord), error: null };
}

/** One driver_documents row, in the portal's words. Exported for the same
    reason toDriverProfile is: the admin board reads the same table and a
    second mapper would drift. An unknown status lands on 'uploaded' —
    the state that asks somebody to look — rather than being trusted. */
export function toDocumentRecord(r: Row): DocumentRecord {
  const status = str(r.status);
  return {
    slug: str(r.slug),
    path: str(r.path),
    status: (status === "accepted" || status === "rejected" ? status : "uploaded") as DocumentStatus,
    reason: nStr(r.reason),
    uploadedAt: nStr(r.uploaded_at),
    reviewedAt: nStr(r.reviewed_at),
  };
}

const DOCUMENT_REASONS: Record<string, string> = {
  not_signed_in: "You're not signed in any more.",
  no_driver: "We can't find a driver record for this account, so there's no application to attach this to.",
  // Both of these mean the page and the database disagree about what is
  // being uploaded, which is a bug here rather than anything the driver
  // did — so the sentence sends them to a person instead of asking them
  // to try the same thing again.
  bad_slug: "We couldn't file that document. Message Cabby's and we'll take it by hand.",
  bad_path: "We couldn't file that document. Message Cabby's and we'll take it by hand.",
};

/**
 * Put one document in the PRIVATE bucket and record that it arrived.
 *
 * Two steps, and the order matters: the file lands first, and only then
 * is the row written. The other way round leaves the board showing an
 * operator a document to review with nothing behind the link.
 *
 * `upsert` because re-uploading is the ordinary case — a rejected
 * document is corrected over the top of itself, and a licence expires.
 * The row that follows resets the review with it, so a replaced document
 * never carries the last copy's verdict (docs/onboarding-schema.sql §4).
 *
 * No public URL is taken, and none exists: driver-docs is private, and
 * getPublicUrl() on it returns a link that 400s. An operator reads these
 * through a signed URL that expires in a minute. See the top of
 * docs/onboarding-schema.sql for why that is not negotiable.
 */
export async function uploadDriverDocument(slug: string, file: File): Promise<StatusResult> {
  // Checked before the network call so a driver on airport wifi learns
  // the file is wrong now rather than after a two-minute upload.
  if (file.type !== "application/pdf") {
    return { ok: false, detail: "That isn't a PDF. Most phones can save a photo or a scan as one from the share menu." };
  }
  if (file.size > DOC_MAX_BYTES) {
    return { ok: false, detail: "That file is over 8MB. Scan it at a lower quality, or send the pages as one PDF instead of several." };
  }

  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user?.id;
  if (!uid) return { ok: false, detail: "You're not signed in any more." };

  const path = documentPath(uid, slug);
  const { error: upErr } = await supabase.storage
    .from("driver-docs")
    .upload(path, file, { upsert: true, contentType: "application/pdf" });
  if (upErr) return { ok: false, detail: upErr.message || "The document didn't upload." };

  const { data, error } = await supabase.rpc("save_driver_document", {
    p_slug: slug,
    p_path: path,
  });
  // The file is in the bucket and nothing knows about it. Said plainly,
  // because "it didn't upload" would have the driver doing the same thing
  // again to the same result.
  if (error) {
    return { ok: false, detail: error.message || "The document uploaded, but we couldn't file it. Try again." };
  }
  const r = (data ?? {}) as Row;
  if (r.ok === true) return { ok: true };
  const why = str(r.error);
  return { ok: false, detail: DOCUMENT_REASONS[why] ?? why ?? "The document was refused." };
}
