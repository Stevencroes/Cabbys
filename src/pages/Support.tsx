// ── /support — "Something went wrong? Tell us." ──────────────────────────
//
// For guests and for drivers, signed in or not. The page is two lanes,
// and the order they appear in is the design:
//
//   1. the fast lane (FastLane.tsx) — WhatsApp, for whoever is standing
//      somewhere waiting right now. On a phone it comes FIRST, above the
//      form, because that is exactly who opens this page on a phone.
//   2. the form (SupportForm.tsx) — for everything that can wait for a
//      reply: lost property, a refund, a complaint, a broken page.
//
// Arriving from a trip, the link carries the booking and the topic
// (/support?ref=CB-7KM4Q&topic=complaint, built by supportHref()), so the
// guest starts on step 2 with the booking already named. A driver arrives
// with ?role=driver and sees a driver's topics.
//
// Signed in, the reply fields are filled from the account — blanks only,
// and still editable. An anonymous booking session is a receipt, not an
// identity (see useAuth), so it fills nothing; the database still files
// the request under it, which is what lets the guest read it back later.
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import FastLane from "../components/support/FastLane";
import SupportForm from "../components/support/SupportForm";
import { useAuthModal } from "../components/auth/AuthModal";
import { useAuth } from "../booking/useAuth";
import { fullNameOf, phoneOf } from "../lib/displayName";
import { readSupportQuery, type SupportRole } from "../lib/supportRequest";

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
    document.title = "Report a problem · Cabby's";
    return () => { document.title = before; };
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, []);

  return (
    <>
      <Nav onSignIn={openAuth} />
      <main className="tp-main sp-main">
        <div className="wrap sp-wrap">
          <header className="sp-head">
            <p className="lg-kick">Cabby&rsquo;s · Help</p>
            <h1 className="lg-title">Something went wrong?<br /><em>Tell us.</em></h1>
            <p className="sp-sub">
              A person at Cabby&rsquo;s reads every message and answers you directly
              {query.ref ? <> — this one is about booking <b>{query.ref}</b>.</> : "."}
            </p>
          </header>

          <div className={`sp-layout${sent ? " is-sent" : ""}`}>
            {!sent && <FastLane role={role} bookingRef={query.ref} />}
            <div className="sp-col">
              <SupportForm
                role={query.role}
                topic={query.topic}
                bookingRef={query.ref}
                known={known}
                signedIn={!!account}
                onRoleChange={setRole}
                onSentChange={setSent}
              />
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
