// ── "Something went wrong? Tell us" — what a support request is ──────────
//
// One module for the vocabulary, the checks and the one call, read by the
// /support page, the admin inbox and (by copy, with a test holding the two
// equal) api/support-alerts.ts. The database is docs/support-schema.sql;
// every word below that the database also knows — a role, a topic, a
// status, an error — is spelled the way the SQL spells it, because a topic
// this file offers and the check constraint refuses is a control the
// database will refuse, and this codebase does not show those.
//
// The call goes through submit_support_request(), never a table insert.
// The header of the SQL file says why at length; the short version is
// that the form works for somebody with no session at all, so the one
// door has to check everything itself.
import { supabase } from "./supabase";
import { isValidEmail, isValidPhone, normalizePhone } from "./contact";
import { isBookingRef, normalizeBookingRef } from "./bookingRef";

export type SupportRole = "guest" | "driver";

export type SupportTopic =
  | "no_show" | "lost_item" | "payment" | "change_booking" | "complaint"
  | "driver_ride" | "driver_pay" | "driver_account"
  | "website" | "other";

export type SupportStatus = "new" | "in_progress" | "resolved";

/** Every topic, in the order the check constraint lists them. */
export const SUPPORT_TOPICS: SupportTopic[] = [
  "no_show", "lost_item", "payment", "change_booking", "complaint",
  "driver_ride", "driver_pay", "driver_account",
  "website", "other",
];

export const SUPPORT_STATUSES: SupportStatus[] = ["new", "in_progress", "resolved"];

export const STATUS_LABEL: Record<SupportStatus, string> = {
  new: "New",
  in_progress: "In progress",
  resolved: "Resolved",
};

export interface TopicSpec {
  /** what the guest picks, in their words */
  label: string;
  /** one line under it, so the choice can be made without guessing */
  hint: string;
  /** "Ask for the booking reference": shown, optional. A website fault
      has no booking, and asking for one would be asking for nothing. */
  asksRef: boolean;
  /** the message box's label and its example */
  question: string;
  example: string;
  /** a sentence the topic needs said before the form: a self-serve path
      that already exists, usually */
  aside?: "cancel_yourself";
  /** someone in this situation is better served by WhatsApp than here */
  urgent?: boolean;
}

/**
 * The topics, per role.
 *
 * Guests and drivers go wrong in different places, and a driver scrolling
 * past "My driver isn't here" to find "My earnings" has been shown a form
 * that was not written for them. So each role gets its own short list,
 * and the database refuses the pairs this does not offer.
 */
const GUEST: Partial<Record<SupportTopic, TopicSpec>> = {
  no_show: {
    label: "My driver isn't here, or is late",
    hint: "If you're waiting right now, WhatsApp us instead — it's much faster.",
    asksRef: true,
    urgent: true,
    question: "What's happening?",
    example: "Where you're waiting and since when — for example, at arrivals since 2:40 PM.",
  },
  lost_item: {
    label: "I left something in a car",
    hint: "What it is, and which trip it was.",
    asksRef: true,
    question: "What did you leave behind?",
    example: "What it is and where in the car you think it is.",
  },
  payment: {
    label: "A payment or a refund",
    hint: "A charge you don't recognise, or a refund you're waiting for.",
    asksRef: true,
    question: "What's wrong with the payment?",
    example: "What you were charged or expected back, and when.",
  },
  change_booking: {
    label: "Change or cancel a booking",
    hint: "A new time, another pickup, more people or bags.",
    asksRef: true,
    aside: "cancel_yourself",
    question: "What would you like changed?",
    example: "For example: move the pickup to 6:30 PM, and we're now four people.",
  },
  complaint: {
    label: "Something about the ride itself",
    hint: "The car, the driving, or how you were treated.",
    asksRef: true,
    question: "What happened?",
    example: "What happened, and roughly when.",
  },
  website: {
    label: "The website isn't working",
    hint: "A page that won't load, or a booking that won't go through.",
    asksRef: false,
    question: "What went wrong?",
    example: "What you were trying to do, and what happened instead.",
  },
  other: {
    label: "Something else",
    hint: "Anything we haven't listed.",
    asksRef: true,
    question: "What would you like to tell us?",
    example: "Tell us in your own words.",
  },
};

const DRIVER: Partial<Record<SupportTopic, TopicSpec>> = {
  driver_ride: {
    label: "A ride or a guest",
    hint: "A pickup that went wrong, a guest who didn't show, a ride you can't do.",
    asksRef: true,
    question: "What happened?",
    example: "Which pickup, and what went wrong.",
  },
  driver_pay: {
    label: "My earnings",
    hint: "A payout, or a ride missing from your earnings.",
    asksRef: true,
    question: "What doesn't add up?",
    example: "Which ride or which week, and what you expected to see.",
  },
  driver_account: {
    label: "My account or documents",
    hint: "Signing in, approval, your car or your paperwork.",
    asksRef: false,
    question: "What do you need help with?",
    example: "For example: I uploaded my licence on Monday and it still says pending.",
  },
  website: {
    label: "The driver app isn't working",
    hint: "A screen that won't load, or a button that does nothing.",
    asksRef: false,
    question: "What went wrong?",
    example: "Which screen, what you tapped, and what happened instead.",
  },
  other: {
    label: "Something else",
    hint: "Anything we haven't listed.",
    asksRef: true,
    question: "What would you like to tell us?",
    example: "Tell us in your own words.",
  },
};

const BY_ROLE: Record<SupportRole, Partial<Record<SupportTopic, TopicSpec>>> = { guest: GUEST, driver: DRIVER };

/** The topics this role is offered, in the order they are shown. */
export function topicsFor(role: SupportRole): SupportTopic[] {
  return Object.keys(BY_ROLE[role]) as SupportTopic[];
}

/** The spec for a topic as this role sees it; null for a pair the
    database would refuse. */
export function topicSpec(role: SupportRole, topic: SupportTopic): TopicSpec | null {
  return BY_ROLE[role][topic] ?? null;
}

/**
 * A topic's name wherever there is no role to word it for — the inbox,
 * the alert email. The guest's wording, except where only a driver can
 * have sent it.
 */
export function topicLabel(topic: string, role?: string): string {
  const r: SupportRole = role === "driver" ? "driver" : "guest";
  return (BY_ROLE[r][topic as SupportTopic] ?? GUEST[topic as SupportTopic] ?? DRIVER[topic as SupportTopic])?.label
    ?? topic;
}

// ── links in ─────────────────────────────────────────────────────────────

export interface SupportPrefill {
  role?: SupportRole;
  topic?: SupportTopic;
  ref?: string;
}

/**
 * The address of the form, already pointed at a booking.
 *
 * A reference that is not in the shape we issue is left off rather than
 * passed along: the form would only refuse it, and a guest who tapped
 * "Report an issue" should land on a form that is ready, not on an error.
 */
export function supportHref(p: SupportPrefill = {}): string {
  const q = new URLSearchParams();
  if (p.role === "driver") q.set("role", "driver");
  if (p.topic) q.set("topic", p.topic);
  if (p.ref) {
    const ref = normalizeBookingRef(p.ref);
    if (isBookingRef(ref)) q.set("ref", ref);
  }
  const s = q.toString();
  return s ? `/support?${s}` : "/support";
}

/** The query string read back, with anything unusable dropped. */
export function readSupportQuery(search: string): Required<Pick<SupportPrefill, "role">> & Omit<SupportPrefill, "role"> {
  const q = new URLSearchParams(search);
  const role: SupportRole = q.get("role") === "driver" ? "driver" : "guest";
  const t = q.get("topic") as SupportTopic | null;
  const topic = t && topicSpec(role, t) ? t : undefined;
  const rawRef = q.get("ref") ?? "";
  const ref = rawRef ? normalizeBookingRef(rawRef) : "";
  return { role, topic, ref: isBookingRef(ref) ? ref : undefined };
}

// ── the draft, and what is wrong with it ────────────────────────────────

export interface SupportDraft {
  role: SupportRole;
  topic: SupportTopic | null;
  name: string;
  email: string;
  phone: string;
  bookingRef: string;
  message: string;
}

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 4000;
export const NAME_MAX = 120;

/** The fields a reason can be attached to. "contact" is the pair of
    email and phone, which only fails together. */
export type SupportField = "topic" | "name" | "contact" | "email" | "phone" | "booking_ref" | "message";

export type SupportErrors = Partial<Record<SupportField, string>>;

/**
 * One reason per field, in words. The same rules submit_support_request
 * applies, so a draft that passes here is not refused there for shape —
 * only for the things a browser cannot know (the limits, a missing table).
 */
export const FIELD_MESSAGES: Record<string, string> = {
  topic: "Choose what this is about first.",
  name: "Tell us what to call you.",
  contact: "Give us an email or a WhatsApp number, so we can reply.",
  email: "That email address looks incomplete.",
  phone: "That number looks short. Include the country code, like +1 or +31.",
  booking_ref: "Booking references look like CB-7KM4Q. Check your confirmation email, or leave this blank.",
  short_message: "Tell us a little more — a sentence or two is enough.",
  long_message: `That's more than ${MESSAGE_MAX.toLocaleString("en-US")} characters. Shorten it a little, or send the rest by email.`,
};

/**
 * Counted in characters the way Postgres's char_length counts them — code
 * points — not in JavaScript's UTF-16 units, where one emoji is two. The
 * two disagreeing is how a message the counter called fine came back
 * refused as too long, or the reverse.
 */
export function messageLength(message: string): number {
  return Array.from(message.trim()).length;
}

export function validateSupport(d: SupportDraft): SupportErrors {
  const e: SupportErrors = {};
  const spec = d.topic ? topicSpec(d.role, d.topic) : null;
  if (!spec) e.topic = FIELD_MESSAGES.topic;
  const name = d.name.trim();
  if (!name || name.length > NAME_MAX) e.name = FIELD_MESSAGES.name;
  const email = d.email.trim();
  const phone = d.phone.trim();
  if (!email && !phone) e.contact = FIELD_MESSAGES.contact;
  if (email && !isValidEmail(email)) e.email = FIELD_MESSAGES.email;
  if (phone && !isValidPhone(phone)) e.phone = FIELD_MESSAGES.phone;
  if (spec?.asksRef && d.bookingRef.trim() && !isBookingRef(normalizeBookingRef(d.bookingRef))) {
    e.booking_ref = FIELD_MESSAGES.booking_ref;
  }
  const len = messageLength(d.message);
  if (len < MESSAGE_MIN) e.message = FIELD_MESSAGES.short_message;
  else if (len > MESSAGE_MAX) e.message = FIELD_MESSAGES.long_message;
  return e;
}

/** submit_support_request's arguments. Blank becomes null, so the
    database stores an absence rather than an empty string. */
export function buildSubmitArgs(d: SupportDraft): Record<string, string | null> {
  const spec = d.topic ? topicSpec(d.role, d.topic) : null;
  const ref = spec?.asksRef && d.bookingRef.trim() ? normalizeBookingRef(d.bookingRef) : "";
  return {
    p_role: d.role,
    p_topic: d.topic,
    p_name: d.name.trim().replace(/\s+/g, " "),
    p_email: d.email.trim() || null,
    p_phone: d.phone.trim() ? normalizePhone(d.phone) : null,
    p_booking_ref: ref || null,
    p_message: d.message.trim(),
  };
}

// ── the call ─────────────────────────────────────────────────────────────

export type SubmitFailure =
  /** the database refused one field; `field` says which */
  | "invalid"
  /** this sender has sent several in the last hour — their earlier ones arrived */
  | "rate_limited"
  /** everybody, together, has: the form is paused and nothing was saved */
  | "busy"
  /** docs/support-schema.sql has not been run on this project */
  | "not_installed"
  /** the request never reached the database, or its answer never came back */
  | "network"
  | "unknown";

export type SubmitResult =
  | { ok: true; ref: string; duplicate: boolean }
  | { ok: false; kind: SubmitFailure; field?: SupportField; message: string; detail?: string };

/** The database's refusal words, mapped to a field and a sentence. */
const FIELD_OF: Record<string, SupportField> = {
  bad_topic: "topic", bad_name: "name", no_contact: "contact", bad_email: "email",
  bad_phone: "phone", bad_ref: "booking_ref", short_message: "message", long_message: "message",
};
const FIELD_SENTENCE: Record<string, string> = {
  bad_topic: FIELD_MESSAGES.topic, bad_name: FIELD_MESSAGES.name, no_contact: FIELD_MESSAGES.contact,
  bad_email: FIELD_MESSAGES.email, bad_phone: FIELD_MESSAGES.phone, bad_ref: FIELD_MESSAGES.booking_ref,
  short_message: FIELD_MESSAGES.short_message, long_message: FIELD_MESSAGES.long_message,
};

/**
 * "The SQL hasn't been run" — told apart from every other failure, because
 * it is the one the owner fixes in the Supabase editor rather than the
 * guest fixes by trying again.
 *
 * PostgREST answers a function it has never heard of with PGRST202 and a
 * 404; Postgres itself, if PostgREST's cache is stale in the other
 * direction, with 42883. Both mean the same thing here.
 */
export function isNotInstalled(err: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const m = (err.message ?? "").toLowerCase();
  return code === "PGRST202" || code === "42883" || code === "42P01" || code === "PGRST205"
    || /could not find the function|function .* does not exist|schema cache/.test(m);
}

function isNetwork(err: { message?: string } | null | undefined): boolean {
  return /failed to fetch|fetch failed|network|load failed|timed? ?out/i.test(err?.message ?? "");
}

export async function submitSupportRequest(d: SupportDraft): Promise<SubmitResult> {
  let data: unknown;
  let error: { code?: string; message?: string; status?: number } | null;
  try {
    ({ data, error } = await supabase.rpc("submit_support_request", buildSubmitArgs(d)));
  } catch (e) {
    // supabase-js resolves most failures into `error`; a throw is the
    // transport itself, and it is still a failure — never a success.
    return { ok: false, kind: "network", message: NETWORK, detail: e instanceof Error ? e.message : String(e) };
  }

  if (error) {
    if (isNotInstalled(error)) return { ok: false, kind: "not_installed", message: NOT_INSTALLED, detail: error.message };
    if (isNetwork(error)) return { ok: false, kind: "network", message: NETWORK, detail: error.message };
    return { ok: false, kind: "unknown", message: UNKNOWN, detail: error.message };
  }

  const row = (data ?? {}) as { ok?: unknown; ref?: unknown; duplicate?: unknown; error?: unknown };
  // ok AND a reference, or it did not happen. An answer that says ok and
  // carries nothing the guest can quote is not a receipt.
  if (row.ok === true && typeof row.ref === "string" && row.ref) {
    return { ok: true, ref: row.ref, duplicate: row.duplicate === true };
  }
  const why = typeof row.error === "string" ? row.error : "";
  if (FIELD_OF[why]) return { ok: false, kind: "invalid", field: FIELD_OF[why], message: FIELD_SENTENCE[why], detail: why };
  if (why === "rate_limited") return { ok: false, kind: "rate_limited", message: RATE_LIMITED, detail: why };
  if (why === "busy") return { ok: false, kind: "busy", message: BUSY, detail: why };
  return { ok: false, kind: "unknown", message: UNKNOWN, detail: why || "no answer from submit_support_request" };
}

// The box these appear in is headed "Your message wasn't sent", so each
// says why and what to do next — not the same fact a second time. The
// heading is the part a guest deciding whether to send it again by
// WhatsApp needs, and it is never left out.
const NETWORK = "We couldn't reach Cabby's. Check your connection and try again, or send it another way below.";
const NOT_INSTALLED = "Our message form isn't switched on yet. Send it another way below — your words are already in it.";
const RATE_LIMITED = "You've sent us several messages in the last hour, so we've held this one back. The earlier ones arrived and a person will reply to those. If it's urgent, use WhatsApp.";
const BUSY = "The form is paused because we're receiving an unusual number of messages. Please send it another way below.";
const UNKNOWN = "Something went wrong on our side. Try again, or send it another way below.";
