// The support inbox's conversation with Supabase.
//
// The same three rules as src/admin/lib/admin.ts, applied to one more
// table (docs/support-schema.sql):
//  · reads are a plain select, admitted by "support_requests: read as
//    admin". A project where that file has not been run has no such table,
//    and the loader says so as an error — never as an empty inbox, which
//    would read as "nobody has written" while guests were being told the
//    form was not switched on.
//  · the one write is an RPC, admin_update_support_request, whose
//    signature is the column list: a status and a note, nothing else.
//  · a refusal comes back as a sentence that names the next move.
import { supabase } from "../../lib/supabase";
import { isNotInstalled, type SupportStatus } from "../../lib/supportRequest";

export interface SupportRequest {
  id: string;
  ref: string;
  createdAt: string;
  /** kept as the database's own string: it goes back to the database as
      the "what I was looking at" stamp, and a round trip through Date
      would drop the microseconds and refuse every save as moved_on */
  updatedAt: string;
  role: "guest" | "driver";
  name: string;
  email: string | null;
  phone: string | null;
  /** a signed-in account (or a booking session) sent it */
  signedIn: boolean;
  topic: string;
  bookingRef: string | null;
  rideId: string | null;
  message: string;
  userAgent: string | null;
  status: SupportStatus;
  adminNote: string | null;
  resolvedAt: string | null;
  alertStatus: string | null;
  alertError: string | null;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nStr = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

const STATUSES: SupportStatus[] = ["new", "in_progress", "resolved"];

export function toSupportRequest(r: Row): SupportRequest {
  const status = STATUSES.includes(r.status as SupportStatus) ? (r.status as SupportStatus) : "new";
  return {
    id: str(r.id),
    ref: str(r.ref),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
    role: r.role === "driver" ? "driver" : "guest",
    name: str(r.name),
    email: nStr(r.email),
    phone: nStr(r.phone),
    signedIn: typeof r.user_id === "string" && r.user_id !== "",
    topic: str(r.topic),
    bookingRef: nStr(r.booking_ref),
    rideId: nStr(r.ride_id),
    message: str(r.message),
    userAgent: nStr(r.user_agent),
    status,
    adminNote: nStr(r.admin_note),
    resolvedAt: nStr(r.resolved_at),
    alertStatus: nStr(r.alert_status),
    alertError: nStr(r.alert_error),
  };
}

export interface SupportList {
  requests: SupportRequest[];
  /** non-null when the read failed — never paired with "no messages" */
  error: string | null;
  /** the failure is the table not existing: docs/support-schema.sql has
      not been run. Said apart, because the fix is a file to run, not a
      permission to chase. */
  missing: boolean;
}

/** Newest first. Two hundred is months of this company's mail; the inbox
    says how many it is showing rather than pretending it is all of them. */
export const INBOX_LIMIT = 200;

// Named columns, not *: client_hash and contact_key are the rate limiter's
// and have no business in a browser, even an operator's.
const COLUMNS =
  "id, ref, created_at, updated_at, role, name, email, phone, user_id, topic, booking_ref, ride_id, " +
  "message, user_agent, status, admin_note, resolved_at, alert_status, alert_error";

export async function loadSupportRequests(): Promise<SupportList> {
  const { data, error } = await supabase
    .from("support_requests")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(INBOX_LIMIT);
  if (error) {
    return {
      requests: [],
      error: error.message || "The support inbox could not be read.",
      missing: isNotInstalled(error),
    };
  }
  return { requests: ((data ?? []) as unknown as Row[]).map(toSupportRequest), error: null, missing: false };
}

export interface SupportLookup {
  request: SupportRequest | null;
  /** non-null when the read failed, not when the message is gone */
  error: string | null;
  missing: boolean;
}

/** One message, read directly — for a link to one older than the inbox's
    window, which would otherwise look deleted. */
export async function loadSupportRequest(id: string): Promise<SupportLookup> {
  const { data, error } = await supabase.from("support_requests").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) return { request: null, error: error.message || "That message could not be read.", missing: isNotInstalled(error) };
  return { request: data ? toSupportRequest(data as unknown as Row) : null, error: null, missing: false };
}

const UPDATE_REASONS: Record<string, string> = {
  not_admin: "This account isn't an admin any more. Sign in again, or ask whoever set you up.",
  bad_status: "That isn't a status this inbox knows.",
  long_note: "The note is over 4,000 characters. Trim it and save again.",
  no_request: "This message isn't there any more.",
  // Somebody else is answering the same person. Writing over them is how
  // a guest gets two contradictory replies.
  moved_on: "Somebody changed this message while you had it open. It's been reloaded — read what they did before you change it.",
};

export type UpdateResult =
  | { ok: true; status: SupportStatus; adminNote: string | null; updatedAt: string; resolvedAt: string | null }
  | { ok: false; detail: string; movedOn?: boolean };

/**
 * Status, note, or both. Null leaves that half alone; an empty note clears
 * it. `seen` is the updatedAt the screen was showing, so a change made by
 * somebody else in the meantime is refused rather than overwritten.
 */
export async function updateSupportRequest(
  id: string,
  change: { status?: SupportStatus; note?: string },
  seen: string | null,
): Promise<UpdateResult> {
  const { data, error } = await supabase.rpc("admin_update_support_request", {
    p_id: id,
    p_status: change.status ?? null,
    p_note: change.note === undefined ? null : change.note,
    p_seen: seen,
  });
  if (error) {
    return {
      ok: false,
      detail: isNotInstalled(error)
        ? "The inbox's save function isn't installed — run docs/support-schema.sql in the Supabase SQL editor."
        : error.message || "The change didn't reach the server.",
    };
  }
  const r = (data ?? {}) as Row;
  if (r.ok === true) {
    const status = STATUSES.includes(r.status as SupportStatus) ? (r.status as SupportStatus) : "new";
    return { ok: true, status, adminNote: nStr(r.admin_note), updatedAt: str(r.updated_at), resolvedAt: nStr(r.resolved_at) };
  }
  const why = str(r.error);
  return { ok: false, detail: UPDATE_REASONS[why] ?? (why || "That was refused."), movedOn: why === "moved_on" };
}

/** "4 min ago", "3 h ago", "yesterday", "12 Nov" — an inbox's clock. */
export function receivedAgo(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const mins = Math.max(0, Math.round((now - t) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  if (h < 48) return "yesterday";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Aruba", day: "numeric", month: "short" }).format(new Date(t));
}

/** "Tue 3 Nov, 2:04 PM" on the island's clock, for the detail view. */
export function receivedAt(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Aruba", weekday: "short", day: "numeric", month: "short" }).format(d).replace(",", "");
  const time = new Intl.DateTimeFormat("en-US", { timeZone: "America/Aruba", hour: "numeric", minute: "2-digit" }).format(d);
  return `${day}, ${time}`;
}
