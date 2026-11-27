// ── "Tell us what happened": the form, its receipt, and its failure ──────
//
// Topic first, because the topic decides everything after it: whether a
// booking reference is worth asking for, what the message box should ask,
// and whether the honest answer is "don't use this form at all". The
// fields appear once a topic is chosen, so nobody faces a wall of inputs
// before they have said what kind of problem it is.
//
// Three outcomes, and they are kept apart on purpose:
//   · sent — a receipt with a reference the guest can quote, and what
//     happens next. Only when the database handed one back.
//   · refused for a field — the reason under that field, focus on it.
//   · failed — said as a failure, with the guest's own words already
//     loaded into WhatsApp and email so nothing has to be typed twice.
//     NEVER a success screen over a message that was not stored: a guest
//     told "we've got it" waits for a reply that is never coming, which
//     is worse than any error.
//
// Reusable outside /support (it takes its role and prefill as props), so
// a portal can mount it without the page around it. It is drawn in the
// marketing site's own form classes — .fld, .vopt, .notice, .pay-error,
// .btn — rather than a second set.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import FieldError from "../booking/FieldError";
import { whatsappEnabled, whatsappLink } from "../../lib/whatsapp";
import { SUPPORT_EMAIL, askWhereIsMyDriver, reportProblem, supportMailto } from "../../lib/support";
import { normalizeBookingRef } from "../../lib/bookingRef";
import {
  MESSAGE_MAX, messageLength, submitSupportRequest, topicSpec, topicsFor, validateSupport,
  type SubmitResult, type SupportDraft, type SupportErrors, type SupportField, type SupportRole,
  type SupportTopic,
} from "../../lib/supportRequest";

export interface SupportFormProps {
  role: SupportRole;
  topic?: SupportTopic;
  bookingRef?: string;
  /** what the signed-in account already knows; fills blanks only */
  known?: { name: string; email: string; phone: string } | null;
  /** a real account is signed in — My trips is somewhere to go back to */
  signedIn?: boolean;
  /** the role toggle lives in the form, but the page's fast lane
      words itself by role too */
  onRoleChange?: (role: SupportRole) => void;
  /** the receipt is showing (true) or the form is back (false) — the page
      takes the fast lane away while the receipt is up, since its own
      "still waiting?" line says the same thing about this message */
  onSentChange?: (sent: boolean) => void;
}

type Sent = Extract<SubmitResult, { ok: true }>;
type Failed = Extract<SubmitResult, { ok: false }>;

/** Show the counter only once it is close enough to matter. */
const COUNT_FROM = MESSAGE_MAX - 500;

/** The order fields are checked and focused in — the order they are read. */
const FIELD_ORDER: SupportField[] = ["topic", "booking_ref", "message", "name", "contact", "email", "phone"];

export default function SupportForm({
  role: initialRole, topic: initialTopic, bookingRef: initialRef, known, signedIn, onRoleChange, onSentChange,
}: SupportFormProps) {
  const uid = useId();
  const id = (f: string) => `${uid}-${f}`;
  const errId = (f: SupportField) => `${uid}-err-${f}`;

  const [draft, setDraft] = useState<SupportDraft>({
    role: initialRole,
    topic: initialTopic ?? null,
    name: "",
    email: "",
    phone: "",
    bookingRef: initialRef ?? "",
    message: "",
  });
  const [errors, setErrors] = useState<SupportErrors>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);

  const sentRef = useRef<HTMLHeadingElement>(null);
  const failRef = useRef<HTMLDivElement>(null);
  const topicsRef = useRef<HTMLFieldSetElement>(null);

  // Fill from the account once it resolves — blanks only. A guest who has
  // already typed a different address for this one message meant it.
  useEffect(() => {
    if (!known) return;
    setDraft((d) => ({
      ...d,
      name: d.name || known.name,
      email: d.email || known.email,
      phone: d.phone || known.phone,
    }));
  }, [known]);

  // A link that names a topic or a booking after first render (the page's
  // query string changing under it) is followed, not ignored.
  useEffect(() => {
    setDraft((d) => (d.role === initialRole ? d : { ...d, role: initialRole, topic: d.topic && topicSpec(initialRole, d.topic) ? d.topic : null }));
  }, [initialRole]);
  useEffect(() => {
    if (initialTopic) setDraft((d) => ({ ...d, topic: initialTopic }));
  }, [initialTopic]);
  useEffect(() => {
    if (initialRef) setDraft((d) => ({ ...d, bookingRef: initialRef }));
  }, [initialRef]);

  // Focus follows the outcome, so a screen-reader user hears it and a
  // keyboard user is standing on it: the receipt's heading, or the failure.
  useEffect(() => {
    if (sent) sentRef.current?.focus();
    onSentChange?.(!!sent);
  }, [sent]);
  useEffect(() => { if (failed) failRef.current?.focus(); }, [failed]);

  const spec = draft.topic ? topicSpec(draft.role, draft.topic) : null;
  const topics = topicsFor(draft.role);

  function set<K extends keyof SupportDraft>(key: K, value: SupportDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    // the reason goes when the thing it was about is touched
    const clear: SupportField[] =
      key === "email" || key === "phone" ? [key, "contact"] :
      key === "bookingRef" ? ["booking_ref"] : [key as SupportField];
    setErrors((e) => {
      if (!clear.some((f) => e[f])) return e;
      const next = { ...e };
      for (const f of clear) delete next[f];
      return next;
    });
    setFailed(null);
  }

  function switchRole(next: SupportRole) {
    setDraft((d) => ({
      ...d,
      role: next,
      // a topic the other role isn't offered would be refused by the
      // database, so it is dropped rather than carried across
      topic: d.topic && topicSpec(next, d.topic) ? d.topic : null,
    }));
    setErrors({});
    setFailed(null);
    onRoleChange?.(next);
    // the list just changed under the keyboard; put them back at its top
    requestAnimationFrame(() => topicsRef.current?.querySelector<HTMLInputElement>("input")?.focus());
  }

  function focusField(f: SupportField) {
    const target =
      f === "topic" ? topicsRef.current?.querySelector<HTMLInputElement>("input:checked, input") :
      f === "contact" ? document.getElementById(id("email")) :
      document.getElementById(id(f === "booking_ref" ? "ref" : f));
    (target as HTMLElement | null | undefined)?.focus();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return; // a second tap while the first is in flight does nothing
    setFailed(null);
    const found = validateSupport(draft);
    setErrors(found);
    const first = FIELD_ORDER.find((f) => found[f]);
    if (first) { focusField(first); return; }

    setBusy(true);
    const res = await submitSupportRequest(draft);
    setBusy(false);
    if (res.ok) { setSent(res); return; }
    if (res.kind === "invalid" && res.field) {
      setErrors({ [res.field]: res.message });
      focusField(res.field);
      return;
    }
    setFailed(res);
  }

  function another() {
    setSent(null);
    setDraft((d) => ({ ...d, topic: null, bookingRef: "", message: "" }));
    setErrors({});
    requestAnimationFrame(() => topicsRef.current?.querySelector<HTMLInputElement>("input")?.focus());
  }

  // ── sent ──────────────────────────────────────────────────────────────
  if (sent) {
    const first = draft.name.trim().split(/\s+/)[0];
    const replyTo = [draft.email.trim(), draft.phone.trim()].filter(Boolean).join(" or ");
    const stillWaiting = spec?.urgent ? whatsappLink(reportProblem(spec.label, `My reference is ${sent.ref}.`, normalizeBookingRef(draft.bookingRef) || undefined)) : null;
    return (
      <section className="sp-done" aria-labelledby={id("done-h")}>
        <p className="sp-done-k">Message received</p>
        <h2 id={id("done-h")} ref={sentRef} tabIndex={-1} className="sp-done-h">
          {first ? `Thanks, ${first}. We have it.` : "Thanks. We have it."}
        </h2>
        <p className="sp-done-ref">
          Your reference <b>{sent.ref}</b>
        </p>
        {sent.duplicate && (
          <p className="sp-done-p">
            You'd already sent us this exact message a moment ago, so we've kept the one copy — this is its reference.
          </p>
        )}
        <h3 className="sp-done-sub">What happens next</h3>
        <ul className="sp-done-list">
          <li>A person at Cabby's reads it — not a bot — and replies{replyTo ? ` to ${replyTo}` : ""}.</li>
          <li>If you write again about the same thing, mention {sent.ref} so it joins this one.</li>
          {stillWaiting && (
            <li>
              Still waiting for your driver? <a href={stillWaiting} target="_blank" rel="noopener noreferrer">WhatsApp us now<span className="sr-only"> (opens in a new tab)</span></a> — it's much faster than waiting for a reply.
            </li>
          )}
        </ul>
        <div className="sp-done-acts">
          {signedIn ? <Link className="btn-ghost" to="/trips">Back to my trips</Link> : <Link className="btn-ghost" to="/">Back to Cabby's</Link>}
          <button type="button" className="btn-ghost" onClick={another}>Send another message</button>
        </div>
      </section>
    );
  }

  // ── the form ──────────────────────────────────────────────────────────
  const ref = normalizeBookingRef(draft.bookingRef) || undefined;
  const fallbackText = reportProblem(spec?.label ?? "I need help", draft.message, spec?.asksRef ? ref : undefined);
  const fallbackWa = whatsappLink(fallbackText);
  const fallbackMail = supportMailto(
    `${spec?.label ?? "Support request"}${spec?.asksRef && ref ? ` · ${ref}` : ""}`,
    `${fallbackText}\n\n${draft.name.trim()}${draft.phone.trim() ? `\n${draft.phone.trim()}` : ""}`,
  );
  const count = messageLength(draft.message);
  const describe = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;

  return (
    <form className="sp-form" onSubmit={(e) => void submit(e)} noValidate aria-busy={busy || undefined}>
      {/* ── 1 · what it is about ── */}
      <fieldset
        ref={topicsRef}
        className="sp-step"
        aria-describedby={errors.topic ? errId("topic") : undefined}
      >
        <legend className="sp-step-h"><span className="sp-step-n" aria-hidden="true">1</span>What's it about?</legend>
        <div className="sp-topics">
          {topics.map((t) => {
            const s = topicSpec(draft.role, t)!;
            const on = draft.topic === t;
            return (
              <label key={t} className={`vopt sp-topic${on ? " sel" : ""}`}>
                <input
                  type="radio"
                  className="sr-only sp-radio"
                  name={id("topic")}
                  value={t}
                  checked={on}
                  onChange={() => set("topic", t)}
                />
                <span className="vd" aria-hidden="true" />
                <span className="vmain">
                  <span className="vn">{s.label}</span>
                  <span className="vm">{s.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
        <FieldError id={errId("topic")} message={errors.topic} />
        <p className="sp-role">
          {draft.role === "guest" ? "Do you drive for Cabby's?" : "Travelling with Cabby's?"}{" "}
          <button type="button" className="sp-role-btn" onClick={() => switchRole(draft.role === "guest" ? "driver" : "guest")}>
            {draft.role === "guest" ? "Show driver topics" : "Show guest topics"}
          </button>
        </p>
      </fieldset>

      {spec && (
        <>
          {/* ── what this topic needs said before anything is typed ── */}
          {spec.urgent && (
            <p className="notice sp-notice">
              <b>Waiting right now?</b> This form is read later.{" "}
              {whatsappEnabled ? (
                <a href={whatsappLink(askWhereIsMyDriver(ref)) ?? undefined} target="_blank" rel="noopener noreferrer">
                  WhatsApp us instead<span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                <>Email <a href={`mailto:${SUPPORT_EMAIL}?subject=URGENT`}>{SUPPORT_EMAIL}</a> with URGENT in the subject</>
              )}
              {" "}— use the form to tell us about it afterwards.
            </p>
          )}
          {spec.aside === "cancel_yourself" && (
            <p className="notice sp-notice">
              {/* The one change a guest can make themselves, said before
                  they write to ask for it (cancel_my_ride,
                  docs/cancel-schema.sql). */}
              You can cancel a booking yourself in <Link to="/trips">My trips</Link>. For any other change, tell us here and we'll confirm it with you.
            </p>
          )}

          {/* ── 2 · what happened ── */}
          <fieldset className="sp-step">
            <legend className="sp-step-h"><span className="sp-step-n" aria-hidden="true">2</span>Tell us what happened</legend>

            {spec.asksRef && (
              <div className="fld">
                <label htmlFor={id("ref")}>Booking reference <span className="soft">(optional)</span></label>
                <input
                  id={id("ref")}
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="CB-7KM4Q"
                  value={draft.bookingRef}
                  onChange={(e) => set("bookingRef", e.target.value)}
                  // tidied as they leave the field, never while typing
                  onBlur={() => draft.bookingRef.trim() && set("bookingRef", normalizeBookingRef(draft.bookingRef))}
                  aria-invalid={!!errors.booking_ref || undefined}
                  aria-describedby={describe(errors.booking_ref && errId("booking_ref"), id("ref-hint"))}
                />
                <p className="sp-hint" id={id("ref-hint")}>In your confirmation email and on My trips. It helps us find the trip straight away.</p>
                <FieldError id={errId("booking_ref")} message={errors.booking_ref} />
              </div>
            )}

            <div className="fld">
              <label htmlFor={id("message")}>{spec.question}</label>
              <textarea
                id={id("message")}
                rows={5}
                placeholder={spec.example}
                value={draft.message}
                onChange={(e) => set("message", e.target.value)}
                aria-invalid={!!errors.message || undefined}
                aria-describedby={describe(errors.message && errId("message"), count >= COUNT_FROM && id("count"))}
              />
              {count >= COUNT_FROM && (
                <p className={`sp-hint${count > MESSAGE_MAX ? " over" : ""}`} id={id("count")} aria-live="polite">
                  {count.toLocaleString("en-US")} of {MESSAGE_MAX.toLocaleString("en-US")} characters
                </p>
              )}
              <FieldError id={errId("message")} message={errors.message} />
            </div>
          </fieldset>

          {/* ── 3 · how to reply ── */}
          <fieldset className="sp-step" aria-describedby={describe(id("reply-hint"), errors.contact && errId("contact"))}>
            <legend className="sp-step-h"><span className="sp-step-n" aria-hidden="true">3</span>How should we reply?</legend>
            <p className="sp-hint sp-lead" id={id("reply-hint")}>
              {known ? "Filled in from your account — change anything that's different for this message. " : ""}
              An email or a WhatsApp number is enough; we use them only to answer you.
            </p>
            <div className="fld">
              <label htmlFor={id("name")}>Your name</label>
              <input
                id={id("name")}
                type="text"
                autoComplete="name"
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
                aria-invalid={!!errors.name || undefined}
                aria-describedby={errors.name ? errId("name") : undefined}
              />
              <FieldError id={errId("name")} message={errors.name} />
            </div>
            <div className="frow">
              <div className="fld">
                <label htmlFor={id("email")}>Email</label>
                <input
                  id={id("email")}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={draft.email}
                  onChange={(e) => set("email", e.target.value)}
                  aria-invalid={!!(errors.email || errors.contact) || undefined}
                  aria-describedby={describe(errors.email && errId("email"), errors.contact && errId("contact"))}
                />
                <FieldError id={errId("email")} message={errors.email} />
              </div>
              <div className="fld">
                <label htmlFor={id("phone")}>WhatsApp / phone</label>
                <input
                  id={id("phone")}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+1 555 000 0000"
                  value={draft.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  aria-invalid={!!(errors.phone || errors.contact) || undefined}
                  aria-describedby={describe(errors.phone && errId("phone"), errors.contact && errId("contact"))}
                />
                <FieldError id={errId("phone")} message={errors.phone} />
              </div>
            </div>
            <FieldError id={errId("contact")} message={errors.contact} />
          </fieldset>

          {failed && (
            <div className="pay-error sp-fail" role="alert" ref={failRef} tabIndex={-1}>
              <p className="sp-fail-h">Your message wasn't sent.</p>
              <p>{failed.message}</p>
              {/* Their own words, already loaded — nothing to retype. */}
              <p className="sp-fail-acts">
                {fallbackWa && (
                  <>
                    <a href={fallbackWa} target="_blank" rel="noopener noreferrer">
                      Send it on WhatsApp<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                    <span aria-hidden="true"> · </span>
                  </>
                )}
                <a href={fallbackMail}>Send it by email</a>
                <span className="sr-only"> to {SUPPORT_EMAIL}</span>
              </p>
            </div>
          )}

          <div className="sp-send">
            {/* Not offered again after a refusal that sending again cannot
                change — the form isn't installed, this sender is paused,
                everybody is. The ways round it are in the box above.
                Editing the message clears the failure and brings it back. */}
            {!(failed && (failed.kind === "not_installed" || failed.kind === "rate_limited" || failed.kind === "busy")) && (
              <button className="btn primary" type="submit" disabled={busy} aria-busy={busy || undefined}>
                {busy ? "Sending…" : failed ? "Try again" : "Send message"}
              </button>
            )}
            <p className="sp-hint">A person reads every message. See our <Link to="/privacy">privacy policy</Link> for how we keep it.</p>
          </div>
        </>
      )}
    </form>
  );
}
