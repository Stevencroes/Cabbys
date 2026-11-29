// ── /support — Contact support ───────────────────────────────────────────
//
// The page the footer's "Contact support" and every trip's help panel
// open, for guests and for drivers, signed in or not.
//
// Two parts, and that is the design. The first round stacked nine
// headed sections (a fast-lane card, quick answers, find your booking,
// write to us, three numbered steps, other ways to reach us) and the owner
// rejected it as a checklist. Now:
//
//   1. one heading, one line, and the ways to reach us (ContactWays.tsx) —
//      WhatsApp first, because whoever opens this on a phone is most
//      likely standing at arrivals; then email; then a link to the FAQ
//      rather than a second copy of it.
//   2. the message form (SupportForm.tsx), the third way, in its own
//      panel. On a desk it sits beside part 1, which stays pinned while
//      the form grows; on a phone it follows it.
//
// Arriving from a trip, the link carries the booking and the topic
// (/support?ref=CB-7KM4Q&topic=complaint, built by supportHref()), so the
// form opens on the topic with the booking already named. A driver
// arrives with ?role=driver and sees a driver's topics on the portal's
// paper.
//
// Signed in, the reply fields are filled from the account — blanks only,
// and still editable. An anonymous booking session is a receipt, not an
// identity (see useAuth), so it fills nothing; the database still files
// the request under it, which is what lets the guest read it back later.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import ContactWays from "../components/support/ContactWays";
import SupportForm from "../components/support/SupportForm";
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

  const body = (
    <main className="tp-main sp-main">
      <div className="wrap sp-grid">
        <div className="sp-intro">
          <h1 className="lg-title sp-title">How can we help?</h1>
          <p className="sp-sub">
            A person at Cabby&rsquo;s reads and answers every message
            {query.ref ? <>, including this one about booking <b>{query.ref}</b>.</> : "."}
          </p>
          {/* The ways follow the topic list the form is showing, not the
              arrival: a guest who taps "Show driver topics" is a driver. */}
          <ContactWays role={role} bookingRef={query.ref} />
        </div>

        <section className="sp-panel" aria-labelledby={sent ? undefined : "sp-form-h"}>
          {/* The receipt brings its own heading; this one would only sit
              above it saying the opposite. */}
          {!sent && <h2 id="sp-form-h" className="sp-panel-h">Send a message</h2>}
          <SupportForm
            role={query.role}
            topic={query.topic}
            bookingRef={query.ref}
            known={known}
            signedIn={!!account}
            onRoleChange={setRole}
            onSentChange={setSent}
          />
        </section>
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
