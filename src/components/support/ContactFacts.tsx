// ── "Your booking" and "Other ways to reach us" ────────────────────────
//
// The two small things a contact page is expected to state plainly and
// usually buries: where to find the booking you are asking about, and
// how else to reach the company. Plain facts, set as facts — no button
// styling, nothing competing with the WhatsApp button or the form.
//
// Only what the codebase knows to be true. There is no published phone
// line, no opening hours and no promised reply time for the form, so none
// is stated; the owner supplies those or the page goes without.
import { Link } from "react-router-dom";
import { SUPPORT_EMAIL } from "../../lib/support";

/**
 * Where a guest finds the booking they are asking about.
 *
 * Signed in, that is My trips, where a booking can be cancelled without
 * writing to anybody. Signed out, the reference is in the confirmation
 * email — the form's own hint says the same — and an account holder is
 * one sign-in away from the list. Arriving with ?ref, the booking is
 * already named in the heading and in the form, so this does not say it
 * a third time.
 */
export function FindBooking({ signedIn, onSignIn }: { signedIn: boolean; onSignIn: () => void }) {
  return (
    <section className="sp-fact" aria-labelledby="sp-book-h">
      <h2 id="sp-book-h" className="sp-fact-h">Find your booking</h2>
      {signedIn ? (
        <p className="sp-fact-p">
          Every booking on your account is in <Link to="/trips">My trips</Link>, where you can also cancel one yourself.
        </p>
      ) : (
        <p className="sp-fact-p">
          Your booking reference, like CB-7KM4Q, is in your confirmation email. Booked with an account?{" "}
          <button type="button" className="sp-fact-btn" onClick={onSignIn}>Sign in</button> to see your trips.
        </p>
      )}
    </section>
  );
}

/**
 * The address and the place, last. Email is not offered as a fast lane
 * (see FastLane.tsx) — it is listed here as what it is, the slow one.
 */
export function ReachUs() {
  return (
    <section className="sp-fact sp-reach" aria-labelledby="sp-reach-h">
      <h2 id="sp-reach-h" className="sp-fact-h">Other ways to reach us</h2>
      <dl className="sp-fact-dl">
        <div>
          <dt>Email</dt>
          <dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd>
        </div>
        <div>
          <dt>Based in</dt>
          <dd>Oranjestad, Aruba</dd>
        </div>
      </dl>
    </section>
  );
}
