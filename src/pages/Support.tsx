// ── /support — Contact support ───────────────────────────────────────────
//
// The one place with everything, and the page the nav's "Contact", the
// footer's "Contact support" and every trip's help panel open. For guests
// and for drivers, signed in or not. The order is the design, because
// three different people arrive here and each has to find their part
// without reading the others':
//
//   1. the fast lane (FastLane.tsx) — WhatsApp, for whoever is standing
//      somewhere waiting right now. On a phone it comes FIRST, because
//      that is exactly who opens this page on a phone; on a desk it heads
//      the right-hand rail, above the fold. It carries a one-tap jump to
//      the form, so nobody with a refund to chase scrolls for it.
//   2. quick answers (QuickAnswers.tsx) — the FAQ's own answers, for the
//      question the site has already answered. Guests only: a driver
//      asking about earnings has no use for "how do I pay?".
//   3. find your booking — My trips when signed in, the confirmation email
//      when not. Guests only, for the same reason.
//   4. the form (SupportForm.tsx) — for everything that can wait for a
//      reply: lost property, a refund, a complaint, a broken page. On a
//      desk it has the wide column to itself.
//   5. the email address and where Cabby's is, as plain facts, last.
//
// Arriving from a trip, the link carries the booking and the topic
// (/support?ref=CB-7KM4Q&topic=complaint, built by supportHref()), so the
// guest starts on step 2 with the booking already named. A driver arrives
// with ?role=driver and sees a driver's topics on the portal's paper.
//
// Signed in, the reply fields are filled from the account — blanks only,
// and still editable. An anonymous booking session is a receipt, not an
// identity (see useAuth), so it fills nothing; the database still files
// the request under it, which is what lets the guest read it back later.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import FastLane from "../components/support/FastLane";
import SupportForm from "../components/support/SupportForm";
import QuickAnswers from "../components/support/QuickAnswers";
import { FindBooking, ReachUs } from "../components/support/ContactFacts";
import { useAuthModal } from "../components/auth/AuthModal";
import { useAuth } from "../booking/useAuth";
import { fullNameOf, phoneOf } from "../lib/displayName";
import { readSupportQuery, type SupportRole } from "../lib/supportRequest";
// The driver's version of this page wears the portal's paper tokens, and
// those live in driver.css (THE PAPER LAYER) — imported here rather than
// trusted to arrive with the portal's bundle, so the page cannot come up
// midnight on a build that splits the portal off.
import "../styles/driver.css";

export default function Support() {
  const { openAuth } = useAuthModal();
  const { account } = useAuth();
  const { search } = useLocation();
  const query = useMemo(() => readSupportQuery(search), [search]);
  const [role, setRole] = useState<SupportRole>(query.role);
  const [sent, setSent] = useState(false);
  useEffect(() => { setRole(query.role); }, [query.role]);

  // One object per account, or the form's fill-blanks effect would fire on
  // every render.
  const known = useMemo(
    () => (account ? { name: fullNameOf(account), email: account.email ?? "", phone: phoneOf(account) } : null),
    [account],
  );

  useEffect(() => {
    const before = document.title;
    document.title = "Contact support · Cabby's";
    return () => { document.title = before; };
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, []);

  // A driver arrives from the portal (?role=driver, built by supportHref),
  // and the portal is white. Sending them to a midnight page with the
  // passenger nav — "Book a ride", the fleet — read as having been thrown
  // out of the portal mid-problem. Keyed on the ARRIVAL, not on the topic
  // toggle inside the form: a page that changed colour and lost its
  // header because a guest tapped "Show driver topics" would be worse.
  const paper = query.role === "driver";
  useEffect(() => {
    if (!paper) return;
    // the same body class the portal sets: white under iOS overscroll,
    // the browser's own controls in light, no marketing grain
    document.body.classList.add("drive-route");
    return () => document.body.classList.remove("drive-route");
  }, [paper]);

  // The guest-only parts follow the topic list the form is showing, not
  // the arrival: a guest who taps "Show driver topics" is a driver, and
  // the passenger FAQ beside a driver's topics is noise for them.
  const guest = role === "guest";
  const signedIn = !!account;

  const body = (
    <main className="tp-main sp-main">
      <div className="wrap sp-wrap">
        <header className="sp-head">
          <p className="lg-kick">Contact support</p>
          <h1 className="lg-title">How can we help?</h1>
          <p className="sp-sub">
            A person at Cabby&rsquo;s reads every message and answers you directly
            {query.ref ? <> — this one is about booking <b>{query.ref}</b>.</> : "."}
          </p>
        </header>

        {/* One grid, every part a direct child, so the phone reads them in
            source order and the desk can put the form in the wide column
            and the rest down the rail beside it (.sp-layout). Once the
            receipt is up, everything else goes: the receipt says what
            happens next, and the fast lane would only repeat its "still
            waiting?" line. */}
        <div className={`sp-layout${sent ? " is-sent" : ""}${guest ? "" : " is-driver"}`}>
          {!sent && <FastLane role={role} bookingRef={query.ref} />}
          {!sent && guest && <QuickAnswers signedIn={signedIn} />}
          {!sent && guest && <FindBooking signedIn={signedIn} onSignIn={openAuth} />}
          <section className="sp-col sp-write" id="sp-write" aria-labelledby={sent ? undefined : "sp-write-h"}>
            {!sent && (
              <div className="sp-write-head">
                <h2 id="sp-write-h" className="sp-h2">Write to us</h2>
                <p className="sp-write-p">
                  For anything that can wait for a reply. Pick what it&rsquo;s about and we&rsquo;ll ask only what we need.
                </p>
              </div>
            )}
            <SupportForm
              role={query.role}
              topic={query.topic}
              bookingRef={query.ref}
              known={known}
              signedIn={signedIn}
              onRoleChange={setRole}
              onSentChange={setSent}
            />
          </section>
          {!sent && <ReachUs />}
        </div>
      </div>
    </main>
  );

  if (paper) {
    return (
      <div className="sp-paper">
        <header className="sp-paper-top">
          <Link className="drv-mark" to="/drive" aria-label="Cabby's driver portal">
            Cabby<span className="ap">&rsquo;</span>s
            <small>Driver</small>
          </Link>
          <Link className="sp-paper-back" to="/drive">&larr; Back to the portal</Link>
        </header>
        {body}
      </div>
    );
  }

  return (
    <>
      <Nav onSignIn={openAuth} />
      {body}
      <Footer />
    </>
  );
}
