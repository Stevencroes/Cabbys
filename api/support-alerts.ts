// Vercel Node function — "somebody wrote in": the email to Cabby's when a
// guest or a driver sends a message through /support.
//
// Called by the database, never by a browser: once the moment a request is
// inserted (a trigger, through pg_net) and every fifteen minutes by
// pg_cron. docs/support-schema.sql §8 has the design, which is the booking
// alerts' at a smaller size: the DATABASE decides what is due and claims it
// once (claim_support_alerts), this only writes and sends it, and records
// what happened (finish_support_alert).
//
// The request is already saved before this runs. Nothing here can lose a
// message: a missing key, a Resend outage or a crash leaves the alert
// 'pending' or 'failed', the message sits in the admin inbox regardless,
// and the next run tries again.
//
// Needs one variable in Vercel, RESEND_API_KEY — the one the booking
// alerts already use. It reads the database with the public Supabase URL
// and key the site already has, and proves itself with the secret the
// caller sent, which the database checks. Missing configuration answers
// 501 with the NAMES of what is missing, which is where somebody looking
// in net._http_response will find it.
//
// Self-contained on purpose, like booking-alerts.ts and stripe-webhook.ts:
// with "type": "module" Vercel runs each api/ file as ESM, where a relative
// import without an extension fails at runtime and nowhere earlier. The
// topic names it shares with the site are copied, and
// src/server/supportAlerts.test.ts holds them equal.

const PER_RUN = 5;
/** Resend's free plan takes two requests a second. */
const SEND_GAP_MS = 600;
const SITE_URL_DEFAULT = "https://cabbystransfer.com";
const ALERT_TO_DEFAULT = "cabbystransfer@gmail.com";
const FROM = "Cabby's Alerts <alerts@cabbystransfer.com>";

/** src/lib/supportRequest.ts topicLabel(), per role. */
export const TOPIC_LABELS: Record<string, { guest: string; driver?: string }> = {
  no_show: { guest: "My driver isn't here, or is late" },
  lost_item: { guest: "I left something in a car" },
  payment: { guest: "A payment or a refund" },
  change_booking: { guest: "Change or cancel a booking" },
  complaint: { guest: "Something about the ride itself" },
  driver_ride: { guest: "A ride or a guest", driver: "A ride or a guest" },
  driver_pay: { guest: "My earnings", driver: "My earnings" },
  driver_account: { guest: "My account or documents", driver: "My account or documents" },
  website: { guest: "The website isn't working", driver: "The driver app isn't working" },
  other: { guest: "Something else", driver: "Something else" },
};

export function topicName(topic: string, role: string): string {
  const t = TOPIC_LABELS[topic];
  if (!t) return topic;
  return (role === "driver" ? t.driver : undefined) ?? t.guest;
}

/** A claimed request, as claim_support_alerts hands it over. */
export interface ClaimedRequest {
  id: string;
  ref: string;
  created_at: string;
  role: string;
  name: string;
  email: string | null;
  phone: string | null;
  topic: string;
  booking_ref: string | null;
  ride_id: string | null;
  message: string;
  user_agent: string | null;
  signed_in: boolean;
  attempts: number;
}

export interface Email {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend's field. Reply in the mail client and it goes to the guest. */
  reply_to?: string;
}

/** Every value in this email was typed by a stranger. */
function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

/** "Tue 3 Nov, 2:04 PM" on the island's clock, whatever the server's. */
function arubaWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Aruba", weekday: "short", day: "numeric", month: "short" })
    .format(d).replace(",", "");
  const time = new Intl.DateTimeFormat("en-US", { timeZone: "America/Aruba", hour: "numeric", minute: "2-digit" }).format(d);
  return `${day}, ${time}`;
}

export function buildSupportEmail(r: ClaimedRequest, opts: { to?: string; siteUrl?: string } = {}): Email {
  const site = (opts.siteUrl || SITE_URL_DEFAULT).replace(/\/+$/, "");
  const inboxUrl = `${site}/admin/support/${encodeURIComponent(r.id)}`;
  const rideUrl = r.ride_id ? `${site}/admin/rides/${encodeURIComponent(r.ride_id)}` : null;
  const topic = topicName(r.topic, r.role);
  const who = r.role === "driver" ? "Driver" : "Guest";
  // A guest with no driver is the one message that cannot wait for the
  // inbox to be opened. The subject is what a locked phone shows.
  const urgent = r.topic === "no_show";
  const subject = `${urgent ? "URGENT: " : ""}${topic} · ${r.name} (${who.toLowerCase()})${r.booking_ref ? ` · ${r.booking_ref}` : ""} · ${r.ref}`;

  const phone = r.phone ?? "";
  const wa = phone.startsWith("+") ? `https://wa.me/${phone.replace(/\D/g, "")}` : null;
  const replyTo = r.email && EMAIL_RE.test(r.email) ? r.email : undefined;

  const rows: [string, string, string][] = [];
  const add = (label: string, text: string, html = esc(text)) => { if (text) rows.push([label, text, html]); };
  add("From", `${r.name} · ${who}${r.signed_in ? " · signed in" : ""}`);
  add("Email", r.email ?? "", r.email ? `<a href="mailto:${esc(r.email)}" style="color:#0B3B5C">${esc(r.email)}</a>` : "");
  add("Phone", phone,
    phone
      ? `<a href="tel:${esc(phone)}" style="color:#0B3B5C">${esc(phone)}</a>` +
        (wa ? ` &nbsp;·&nbsp; <a href="${esc(wa)}" style="color:#0B3B5C">WhatsApp</a>` : "")
      : "");
  add("Booking", r.booking_ref
    ? `${r.booking_ref}${r.ride_id ? "" : " (no booking has this reference — it may be mistyped)"}`
    : "",
    r.booking_ref
      ? rideUrl
        ? `<a href="${esc(rideUrl)}" style="color:#0B3B5C">${esc(r.booking_ref)}</a>`
        : `${esc(r.booking_ref)} <span style="color:#5B6675">(no booking has this reference — it may be mistyped)</span>`
      : "");
  add("Received", arubaWhen(r.created_at));
  add("Browser", r.user_agent ?? "");

  const lead = urgent
    ? "Somebody is waiting for a driver who isn't there. Call or WhatsApp them now."
    : replyTo
      ? "Reply to this email and it goes straight to them."
      : "They gave no email address — answer by phone or WhatsApp.";

  const text = [
    `${urgent ? "URGENT · " : ""}${topic} · ${r.ref}`,
    "",
    lead,
    "",
    ...rows.map(([l, t]) => `${l}: ${t}`),
    "",
    "What they wrote:",
    r.message,
    "",
    `Open it in the inbox: ${inboxUrl}`,
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#EEF1F4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F4;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:10px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1A2330;">
<tr><td style="background:#020B14;padding:18px 24px;color:#FFFFFF;font-size:13px;letter-spacing:.18em;text-transform:uppercase;">Cabby&#39;s</td></tr>
<tr><td style="padding:24px 24px 8px;">
<div style="display:inline-block;background:${urgent ? "#A1261B" : "#0B3B5C"};color:#FFFFFF;font-size:13px;font-weight:600;padding:5px 10px;border-radius:4px;">${urgent ? "URGENT · " : ""}Support · ${esc(who)}</div>
<h1 style="margin:14px 0 6px;font-size:22px;line-height:1.3;font-weight:600;">${esc(topic)}</h1>
<p style="margin:0 0 4px;font-size:15px;color:#4A5563;">${esc(r.ref)}</p>
<p style="margin:14px 0 0;font-size:16px;line-height:1.5;">${esc(lead)}</p>
</td></tr>
<tr><td style="padding:12px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.45;">
${rows.map(([l, , h]) => `<tr><td style="padding:7px 12px 7px 0;color:#5B6675;white-space:nowrap;vertical-align:top;width:1%;">${esc(l)}</td><td style="padding:7px 0;vertical-align:top;word-break:break-word;">${h}</td></tr>`).join("\n")}
</table>
</td></tr>
<tr><td style="padding:8px 24px 4px;">
<div style="font-size:13px;color:#5B6675;margin:0 0 6px;">What they wrote</div>
<div style="font-size:16px;line-height:1.55;white-space:pre-wrap;word-break:break-word;background:#F4F6F8;border-radius:8px;padding:14px 16px;">${esc(r.message)}</div>
</td></tr>
<tr><td style="padding:18px 24px 28px;">
<a href="${esc(inboxUrl)}" style="display:inline-block;background:#020B14;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:600;padding:13px 22px;border-radius:6px;">Open it in the inbox</a>
</td></tr>
</table>
<p style="font-family:Arial,sans-serif;font-size:12px;color:#7A8594;margin:14px 0 0;">Sent by cabbystransfer.com to the Cabby&#39;s team.</p>
</td></tr></table>
</body></html>`;

  return { from: FROM, to: opts.to || ALERT_TO_DEFAULT, subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) };
}

// ── the run ─────────────────────────────────────────────────────────────

export type RpcResult = { ok: true; data: unknown } | { ok: false; error: string };
export type SendResult = { ok: true; id: string } | { ok: false; error: string };

export interface Deps {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  send: (email: Email) => Promise<SendResult>;
  sleep: (ms: number) => Promise<void>;
  to?: string;
  siteUrl?: string;
}

export interface RunResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Claim what is due, send each, record each.
 *
 * A failed claim is a failure with its reason — never "nothing due",
 * which is the answer that lets a broken setup look like a quiet inbox.
 */
export async function runSupportAlerts(secret: string, deps: Deps): Promise<RunResult> {
  const claim = await deps.rpc("claim_support_alerts", { p_secret: secret, p_limit: PER_RUN });
  if (!claim.ok) return { status: 502, body: { ok: false, error: claim.error } };

  const data = (claim.data ?? {}) as { ok?: boolean; error?: string; requests?: ClaimedRequest[] };
  if (data.ok !== true) {
    const why = typeof data.error === "string" ? data.error : "unreadable answer from claim_support_alerts";
    return { status: why === "bad_secret" ? 401 : 503, body: { ok: false, error: why } };
  }

  const due = Array.isArray(data.requests) ? data.requests : [];
  let sent = 0;
  const failed: string[] = [];
  for (let i = 0; i < due.length; i++) {
    if (i > 0) await deps.sleep(SEND_GAP_MS);
    const r = due[i];
    let result: SendResult;
    try {
      result = await deps.send(buildSupportEmail(r, { to: deps.to, siteUrl: deps.siteUrl }));
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    // Recorded either way: a failure left 'sending' would wait ten minutes
    // to be retried; marked 'failed' it goes on the next run.
    await deps.rpc("finish_support_alert", {
      p_secret: secret,
      p_id: r.id,
      p_ok: result.ok,
      p_detail: result.ok ? result.id : result.error,
    });
    if (result.ok) sent++;
    else failed.push(`${r.ref}: ${result.error}`);
  }

  return { status: 200, body: { ok: true, due: due.length, sent, failed } };
}

// ── the wiring ──────────────────────────────────────────────────────────

interface Req {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}
interface Res {
  status: (code: number) => { json: (body: unknown) => void };
}

function env(name: string): string {
  const e = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return (e?.[name] ?? "").trim();
}

function bearer(h: string | string[] | undefined): string {
  const v = Array.isArray(h) ? h[0] : h;
  const m = /^Bearer\s+(.+)$/i.exec(v ?? "");
  return m ? m[1].trim() : "";
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  const supabaseUrl = env("SUPABASE_URL") || env("VITE_SUPABASE_URL");
  const publicKey = env("SUPABASE_ANON_KEY") || env("VITE_SUPABASE_ANON_KEY");
  const resendKey = env("RESEND_API_KEY");
  const missing = [
    !supabaseUrl && "VITE_SUPABASE_URL",
    !publicKey && "VITE_SUPABASE_ANON_KEY",
    !resendKey && "RESEND_API_KEY",
  ].filter(Boolean);
  // Names only, never values. The request is already saved; this only
  // means the email waits, and the cron sends it once this is fixed.
  if (missing.length) return res.status(501).json({ ok: false, error: `Not configured: ${missing.join(", ")}` });

  const secret = bearer(req.headers.authorization);
  if (!secret) return res.status(401).json({ ok: false, error: "bad_secret" });

  const result = await runSupportAlerts(secret, {
    rpc: async (fn, args) => {
      try {
        const r = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
          method: "POST",
          headers: { apikey: publicKey, "Content-Type": "application/json" },
          body: JSON.stringify(args),
        });
        const body = await r.text();
        // 404 here means docs/support-schema.sql has not been run.
        if (!r.ok) return { ok: false, error: `${fn} answered ${r.status}: ${body.slice(0, 200)}` };
        return { ok: true, data: body ? JSON.parse(body) : null };
      } catch (e) {
        return { ok: false, error: `${fn} unreachable: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
    send: async (email) => {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(email),
      });
      const body = (await r.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (r.ok && typeof body.id === "string") return { ok: true, id: body.id };
      return { ok: false, error: `Resend ${r.status}: ${body.message ?? body.name ?? "no detail"}` };
    },
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    to: env("ALERT_EMAIL") || undefined,
    siteUrl: env("SITE_URL") || undefined,
  });

  return res.status(result.status).json(result.body);
}
