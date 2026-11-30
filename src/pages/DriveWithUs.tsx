// ── /drive-with-us — the page a would-be driver lands on ─────────────────
//
// The owner wanted drivers to be able to apply from the site, as a page of
// its own rather than a section of the landing page, which is for guests.
// The application itself already exists, inside the portal (/drive): an
// account, then name, phone and car (src/driver/Apply.tsx), then documents
// (src/driver/Documents.tsx), then an operator's approval. This page does
// not duplicate any of it. It says what driving for Cabby's is, what an
// application asks for, and hands over to the portal opened on its sign-up
// side (/drive?apply=1, read by DriverGuard).
//
// Every claim is one the product already makes true: rides are booked
// ahead (the roster is a diary, src/driver/screens/Schedule.tsx), open
// rides wait in a pool to be claimed (Pool.tsx), and the Online switch is
// the driver's. The document list is DRIVER_DOCUMENTS itself, so this page
// and the upload screen can never ask for different things. Nothing here
// promises earnings, hours or a response time — none is set anywhere.
//
// In the voice the owner approved on /support and /profile: one serif
// heading, Inter for the rest, short lines, hairline rows, one silver
// button per screenful.
import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import { useAuthModal } from "../components/auth/AuthModal";
import { DRIVER_DOCUMENTS } from "../driver/lib/documents";

/** The portal, opened on "Sign up to drive" rather than on sign-in. */
export const APPLY_HREF = "/drive?apply=1";

function Mark({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

// The four steps the portal's own progress strip names (src/driver/Steps.tsx),
// in the same order, so the page and the form agree on what comes next.
const STEPS = [
  { key: "account", title: "Create an account", line: "An email and a password.",
    icon: <><circle cx="12" cy="8.5" r="3.6" /><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" /></> },
  { key: "details", title: "You and your car", line: "Your name, a phone guests can reach, and the car.",
    icon: <><path d="M5 16.5V12l1.8-4.6A2 2 0 0 1 8.7 6h6.6a2 2 0 0 1 1.9 1.4L19 12v4.5" /><path d="M3.8 12h16.4v4.5H3.8z" /><path d="M6 16.5V19M18 16.5V19" /></> },
  { key: "documents", title: "Send your documents", line: "Five PDFs, uploaded from your phone.",
    icon: <><path d="M7 3.5h7l4 4v13H7z" /><path d="M14 3.5v4h4M9.5 12.5h6M9.5 16h6" /></> },
  { key: "approval", title: "Get approved", line: "We check everything, then open your portal.",
    icon: <><circle cx="12" cy="12" r="8.5" /><path d="m8.3 12.3 2.5 2.5 5-5.3" /></> },
];

const REASONS = [
  { key: "ahead", title: "Rides booked ahead",
    body: "Airport and hotel transfers, booked days in advance. Your week is a diary, not a guess.",
    icon: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.2" /><path d="M3.5 9h17M8 3v3M16 3v3" /></> },
  { key: "choose", title: "Pick the rides you want",
    body: "Open rides wait in the pool for a driver to take them.",
    icon: <><path d="M4 7h16M4 12h10M4 17h7" /><path d="m15 16 2 2 4-4.5" /></> },
  { key: "online", title: "Work when you're online",
    body: "One switch in the portal says whether you're taking rides.",
    icon: <><rect x="2.5" y="8" width="19" height="8" rx="4" /><circle cx="17.5" cy="12" r="2.4" /></> },
];

export default function DriveWithUs() {
  const { openAuth } = useAuthModal();
  useEffect(() => { document.title = "Drive with Cabby's"; }, []);

  return (
    <>
      <Nav onSignIn={openAuth} />
      <main className="tp-main dw-main">
        <div className="wrap dw-wrap">
          <header className="dw-head">
            <h1 className="lg-title sp-title">Drive with Cabby&rsquo;s.</h1>
            <p className="sp-sub">
              Private transfers across Aruba, booked ahead. Apply online in a few minutes.
            </p>
            <div className="dw-acts">
              <a className="jbook" href={APPLY_HREF}>
                Apply to drive
                <Mark size={18}><path d="M5 12h13M13 6.5 18.5 12 13 17.5" /></Mark>
              </a>
              <Link className="sp-link dw-signin" to="/drive">Already driving with us? Sign in</Link>
            </div>
          </header>

          <section className="dw-sec" aria-labelledby="dw-why-h">
            <h2 id="dw-why-h" className="dw-h">Why drive with us</h2>
            <ul className="jreasons dw-reasons">
              {REASONS.map((r) => (
                <li key={r.key}>
                  <span className="jreason-icon" aria-hidden="true"><Mark size={20}>{r.icon}</Mark></span>
                  <span>
                    <strong>{r.title}</strong>
                    <span className="jreason-body">{r.body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="dw-sec" aria-labelledby="dw-how-h">
            <h2 id="dw-how-h" className="dw-h">How applying works</h2>
            <ol className="jstops" aria-label="Applying, step by step">
              {STEPS.map((s, i) => (
                <li key={s.key} className="jstop">
                  <span className="jring" aria-hidden="true">
                    <Mark>{s.icon}</Mark>
                    <span className="jnum">{i + 1}</span>
                  </span>
                  <span className="jlabel">
                    <h3>{s.title}</h3>
                    <span className="jline">{s.line}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="dw-sec" aria-labelledby="dw-need-h">
            <h2 id="dw-need-h" className="dw-h">What you&rsquo;ll need</h2>
            <p className="dw-d">Have these ready as PDFs. You can send them after you apply.</p>
            <dl className="dw-docs">
              {DRIVER_DOCUMENTS.map((d) => (
                <div key={d.slug} className="dw-doc">
                  <dt>{d.label}</dt>
                  <dd>{d.why}</dd>
                </div>
              ))}
              <div className="dw-doc">
                <dt>Your car</dt>
                <dd>Make, model, colour and plate — what a guest looks for at the kerb.</dd>
              </div>
            </dl>
          </section>

          <section className="dw-end" aria-label="Apply">
            <p className="dw-end-h">Ready when you are.</p>
            <a className="jbook" href={APPLY_HREF}>
              Apply to drive
              <Mark size={18}><path d="M5 12h13M13 6.5 18.5 12 13 17.5" /></Mark>
            </a>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
