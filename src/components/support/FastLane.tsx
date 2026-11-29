// ── The fast lane, beside the slow one ───────────────────────────────────
//
// The /support form is read when somebody next opens the inbox. That is
// the right tool for a lost phone charger and the wrong one for a guest at
// arrivals with no driver in sight, who needs a person in the next two
// minutes. So the page leads with this, and says it in so many words:
// waiting right now — don't use the form.
//
// Only channels that work are offered. WhatsApp appears when
// VITE_WHATSAPP_NUMBER is set and not otherwise (src/lib/whatsapp.ts); an
// email address is never presented as a fast channel, because it isn't.
import { whatsappLink } from "../../lib/whatsapp";
import { SUPPORT_EMAIL, askAnything, askWhereIsMyDriver } from "../../lib/support";
import type { SupportRole } from "../../lib/supportRequest";

export default function FastLane({ role, bookingRef }: { role: SupportRole; bookingRef?: string }) {
  const wa = whatsappLink(role === "driver" ? askAnything() : askWhereIsMyDriver(bookingRef));
  const driver = role === "driver";

  return (
    <aside className="sp-fast" aria-labelledby="sp-fast-h">
      <h2 id="sp-fast-h" className="sp-fast-h">
        {driver ? "Something happening on a ride right now?" : "Waiting for your driver right now?"}
      </h2>
      {wa ? (
        <>
          <p className="sp-fast-p">
            {driver
              ? "Don't wait on the form — a guest standing at the kerb can't. WhatsApp us and a person picks it up."
              : "Don't use the form — WhatsApp us. It goes to a person straight away, and the form is read later."}
          </p>
          <a className="btn primary sp-fast-btn" href={wa} target="_blank" rel="noopener noreferrer">
            WhatsApp us<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </>
      ) : (
        // No number configured: no fast lane to offer, and pretending
        // email is one would be the promise this page exists not to make.
        <p className="sp-fast-p">
          Email <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("URGENT")}`}>{SUPPORT_EMAIL}</a> with
          URGENT in the subject, and tell us where you are.
        </p>
      )}
      {/* A way to the form in one tap. On a phone the quick answers sit
          between this card and the form, and somebody with a refund to
          chase should not have to scroll past six questions that are not
          theirs to find out where to write. The email address that
          closed this card moved to "Other ways to reach us", where it is
          listed as what it is — not one more fast channel. */}
      <p className="sp-fast-or">
        Not urgent? <a href="#sp-write">Write to us</a>. It reaches the same people, with everything they need to help you.
      </p>
    </aside>
  );
}
