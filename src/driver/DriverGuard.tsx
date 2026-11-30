// The approval gate.
//
// This is a route guard, not hidden UI: an unapproved driver never gets the
// portal rendered at all, so there is nothing to reveal with devtools. The
// database agrees — claim_ride and set_ride_status both refuse anyone whose
// drivers.status is not 'approved'.
//
// Drivers sign in with the same accounts as passengers — one Supabase
// project, one identity system (see AuthForm). What decides whether they
// get the portal is not a separate login, but whether their signed-in
// account has an approved row in `drivers`. That split matters for
// diagnosis: "not signed in", "signed in but no driver row", "signed in
// but not yet approved" and "approved" are different problems with
// different fixes, so they get different screens.
//
// There is now a fifth, and it is the one this file got wrong. A missing
// drivers ROW and an unreadable drivers TABLE both arrived here as null,
// so a driver on hotel wifi with one bar — or a deployment where
// docs/driver-schema.sql had not been run — was told "No driver profile
// for this account" and shown their own account id to quote at support.
// They would then spend a morning proving an account exists that was
// never in question. Every other screen in this portal draws that line
// ("Can't reach the pool", "Can't read your schedule"); the gate, which
// is where a driver hits it first, was the last place that didn't.
//
// Two more things every gate now has, because a driver standing outside
// the portal has exactly two useful moves and neither was offered:
//   · Check again — approval happens on Cabby's side while this screen is
//     open, and the only way to see it land was to sign out and back in.
//   · A way to reach a human, carrying the account id, so the first reply
//     is an answer rather than a request for details.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import AuthForm, { type Mode } from "../components/auth/AuthForm";
import { useAuth } from "../booking/useAuth";
import { supabase } from "../lib/supabase";
import { getAuthedUser, loadDriverById, type AuthedUser, type DriverProfile } from "./lib/driver";
import Documents from "./Documents";
import Apply from "./Apply";
import Steps from "./Steps";
import { whatsappLink } from "../lib/whatsapp";
import "../styles/driver.css";

interface GateProps {
  /**
   * `reload` re-reads the drivers row. Profile needs it: saving a car
   * updates the database but not the copy the shell is holding, so the
   * "your guests can't spot you" band would sit there over a driver who
   * had just fixed exactly that, until they reloaded the page.
   */
  children: (driver: DriverProfile, reload: () => void) => ReactNode;
}

type State =
  | { phase: "loading" }
  | { phase: "signed-out" }
  | { phase: "no-driver"; user: AuthedUser }
  | { phase: "unreachable"; user: AuthedUser; detail: string }
  | { phase: "blocked"; driver: DriverProfile; user: AuthedUser }
  | { phase: "ready"; driver: DriverProfile };

export default function DriverGuard({ children }: GateProps) {
  const [state, setState] = useState<State>({ phase: "loading" });
  /** a re-check the driver asked for, so the button can say it is working */
  const [checking, setChecking] = useState(false);
  const live = useRef(true);
  const { signOut } = useAuth();
  /** which side of the sign-in form is showing, so the page can say so */
  // /drive?apply=1 is "Apply to drive" on /drive-with-us: someone who has
  // just read what applying asks for, so the form opens on its sign-up side.
  // Sign-in stays the default for every other open of /drive (see below).
  const applying = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("apply") === "1";
  const [authMode, setAuthMode] = useState<Mode>(applying ? "signup" : "signin");
  /** bumped to reopen the form on the sign-up side (see "Sign up to drive") */
  const [signUpKey, setSignUpKey] = useState(applying ? 1 : 0);

  const refresh = useCallback(async () => {
    const user = await getAuthedUser();
    if (!live.current) return;
    if (!user) { setState({ phase: "signed-out" }); return; }
    const { driver, error } = await loadDriverById(user.id);
    if (!live.current) return;
    if (error) { setState({ phase: "unreachable", user, detail: error }); return; }
    if (!driver) { setState({ phase: "no-driver", user }); return; }
    // The address a driver signs in with lives in auth, not in the
    // drivers row — the gate is the only place that holds both, so it is
    // the only place that can put them together. Profile shows it so a
    // driver asking support "which account am I?" has the answer where
    // they are already looking.
    const withEmail = { ...driver, email: user.email ?? driver.email };
    if (driver.status !== "approved") { setState({ phase: "blocked", driver: withEmail, user }); return; }
    setState({ phase: "ready", driver: withEmail });
  }, []);

  /** the same read, with a word that it is happening */
  const check = useCallback(async () => {
    setChecking(true);
    await refresh();
    if (live.current) setChecking(false);
  }, [refresh]);

  useEffect(() => {
    live.current = true;
    refresh();
    // Sign-in and sign-out both land here without a page reload — a
    // password sign-in resolves in place, and Google OAuth returns via
    // /auth/callback?next=/drive (see useAuth.signInWithProvider).
    const { data } = supabase.auth.onAuthStateChange(() => { refresh(); });
    return () => {
      live.current = false;
      data.subscription.unsubscribe();
    };
  }, [refresh]);

  if (state.phase === "ready") return <>{children(state.driver, refresh)}</>;

  // The hold. Short, but it is the first thing a driver sees on every cold
  // open, and it was an unstyled grey line on a black screen.
  if (state.phase === "loading") {
    return (
      <Gate>
        <Wordmark />
        <p className="drv-hold">One moment.</p>
      </Gate>
    );
  }

  // Always opens on email and password, with signing up as a button under
  // the form. It briefly opened on "Apply to drive" for a browser that had
  // not been in before, remembered in localStorage; the owner found the
  // portal "goes direct to a sign up" — on every new phone, every cleared
  // browser and every private window, a driver starting a shift met a
  // form for somebody else. Signing in is what most opens of /drive are
  // for, so it is the default for everybody; applying is one tap below it.
  if (state.phase === "signed-out") {
    const applying = authMode === "signup";
    return (
      <Gate>
        <Wordmark />
        {/* Applying is the first step of four, and saying so up front is
            what makes a form asking for a password feel like a start
            rather than the whole of it. */}
        {applying && <Steps current={1} />}
        <h1>{applying ? "Drive with Cabby's." : "This is the driver portal."}</h1>
        <p>
          {applying
            ? "Create an account to apply. Then tell us about you and your car, send your documents, and we'll approve you."
            : "Sign in with your email and password to see your rides."}
        </p>
        <div className="drv-auth-wrap">
          {/* allowSignUp off: the form's own small "create an account"
              link is replaced by the button below, so there is one way to
              sign up rather than two. On the sign-up side the form still
              offers "Already have an account? Sign in" to come back. The
              key reopens it on the sign-up side when the button is used. */}
          <AuthForm
            key={signUpKey}
            oauthNext="/drive"
            onSuccess={refresh}
            initialMode={signUpKey > 0 ? "signup" : "signin"}
            onModeChange={setAuthMode}
            allowSignUp={false}
          />
        </div>
        {authMode === "signin" && (
          <div className="drv-signup">
            <span>New driver?</span>
            <button type="button" className="drv-cta ghost" onClick={() => setSignUpKey((k) => k + 1)}>
              Sign up to drive
            </button>
          </div>
        )}
        {/* A guest who lands here by accident had no way out but the back
            button — and the back button is where they came from. */}
        <a className="drv-wayout" href="/">Not a driver? Book a ride instead</a>
      </Gate>
    );
  }

  if (state.phase === "unreachable") {
    return (
      <Gate>
        <Mark tone="alert"><Broken /></Mark>
        <h1>Can't reach Cabby's.</h1>
        <p>
          Your account is fine — this portal just can't read it right now. Check your
          signal and try again; if it keeps happening, message us and we'll sort it.
        </p>
        <Diag user={state.user} id />
        {/* Not for the driver. This is the line whoever fixes it needs,
            and it says where the fix lives — which is not on this screen. */}
        <p className="drv-why">
          {state.detail}
          <br />Run the latest docs/driver-schema.sql if this persists.
        </p>
        <Actions
          user={state.user}
          checking={checking}
          onCheck={check}
          onSignOut={signOut}
          checkLabel="Try again"
          topic="the driver portal can't read my account"
        />
      </Gate>
    );
  }

  // Signed in, the table read fine, and no row: somebody who has an
  // account and has not applied yet. This was a dead end — "No driver
  // profile for this account" and an id to quote at support — while
  // Cabby's made every driver record by hand. Now it is the application.
  if (state.phase === "no-driver") {
    return (
      <Gate>
        <Apply user={state.user} suggestedName={state.user.name ?? ""} onApplied={check} onSignOut={signOut} />
      </Gate>
    );
  }

  const suspended = state.driver.status === "suspended";
  return (
    <Gate>
      {!suspended && <Steps current={3} />}
      <Mark tone={suspended ? "alert" : "wait"}>{suspended ? <Hold /> : <Clock />}</Mark>
      <h1>{suspended ? "Your account is on hold." : "Application received."}</h1>
      <p>
        {suspended
          ? "You can't take jobs until this is lifted. Anything we've sent back is below — replacing it is usually the quickest way through. Message us if it isn't clear."
          : "We check your licence, your insurance and your permit before you carry anybody. Send them below and you'll get a message the moment you're approved — usually within a day of the last one landing."}
      </p>
      {/* Whose application. A driver with two accounts, waiting on the
          wrong one, cannot see that from a screen that names neither. */}
      <Diag user={state.user} name={state.driver.fullName} nameLabel={suspended ? "Driver" : "Applied as"} />
      {/* The gate is a route guard, so a waiting driver never reaches the
          shell and never reaches Profile. Until this was here, the
          paragraph above promised a check on documents the portal gave
          them no way to send — the whole process lived on WhatsApp. It
          is shown to a suspended driver too: a lapsed insurance
          certificate is a common reason to be held, and the way back is
          to replace it. */}
      <Documents uid={state.user.id} compact />
      <Actions
        user={state.user}
        checking={checking}
        onCheck={check}
        onSignOut={signOut}
        checkLabel={suspended ? "Check again" : "Check if I'm approved"}
        urgent={suspended}
        topic={suspended ? "my driver account is on hold" : "I'm waiting on driver approval"}
      />
    </Gate>
  );
}

/** Every gate is the same frame — one mark, one sentence, one way forward. */
function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="drv">
      <div className="drv-gate">{children}</div>
    </div>
  );
}

function Wordmark() {
  return (
    <span className="drv-mark gate">
      Cabby<span className="ap">'</span>s
      <small>Driver</small>
    </span>
  );
}

/** The gate's one mark. Its ring takes the state's status hue (THE FOUR
    STATUS COLOURS in driver.css): red for held or unreachable, yellow for
    an application still pending. It is aria-hidden — the heading under it
    says the same thing in words. */
function Mark({ children, tone }: { children: ReactNode; tone?: "alert" | "wait" }) {
  const cls = tone === "alert" ? " stop" : tone === "wait" ? " wait" : "";
  return <div className={`gi${cls}`} aria-hidden="true">{children}</div>;
}

/**
 * Who this is. The account id shows only where finding a mismatch is the
 * task — a driver waiting on approval needs to know WHICH account they
 * are waiting on, not to read a UUID off their own screen. The message
 * link carries it either way.
 */
function Diag({ user, name, nameLabel = "Applied as", id }: {
  user: AuthedUser; name?: string; nameLabel?: string; id?: boolean;
}) {
  return (
    <div className="drv-diag">
      {name && <div className="row"><span className="k">{nameLabel}</span><span className="v">{name}</span></div>}
      <div className="row"><span className="k">Signed in as</span><span className="v">{user.email ?? "—"}</span></div>
      {id && <div className="row"><span className="k">Account ID</span><span className="v mono">{user.id}</span></div>}
    </div>
  );
}

interface ActionsProps {
  user: AuthedUser;
  checking: boolean;
  onCheck: () => void;
  onSignOut: () => void;
  checkLabel?: string;
  /** the suspended case, where reaching a human IS the instruction */
  urgent?: boolean;
  /** what the driver is writing to us about, dropped into the message */
  topic: string;
}

function Actions({ user, checking, onCheck, onSignOut, checkLabel, urgent, topic }: ActionsProps) {
  // Carries the account id, so the first reply out of Cabby's can be an
  // answer rather than a request for details.
  const help = whatsappLink(
    `Hello Cabby's — ${topic}. My account is ${user.email ?? "(no email on file)"}, id ${user.id}.`,
  );
  const recheck = (
    <button type="button" className="drv-cta ghost" onClick={onCheck} disabled={checking}>
      {checking ? "Checking…" : checkLabel ?? "Check again"}
    </button>
  );
  const message = help && (
    <a className={`drv-cta ${urgent ? "red" : "ghost"}`} href={help} target="_blank" rel="noreferrer">
      Message Cabby's ↗
    </a>
  );
  // Reading order is priority order. On a held account, messaging us IS
  // the instruction in the paragraph above — it should not be sitting
  // underneath a button that will keep answering "still on hold".
  return (
    <div className="drv-gateacts">
      {urgent ? <>{message}{recheck}</> : <>{recheck}{message}</>}
      <button type="button" className="drv-quiet" onClick={onSignOut}>Sign out</button>
    </div>
  );
}

/* Drawn, not typed. The pending state wore an hourglass emoji, which
   every platform renders in its own colours — the one thing in a
   monochrome system guaranteed not to match it. */
function Clock() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.2l3.4 2" strokeLinecap="round" />
    </svg>
  );
}

function Hold() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.4 8.4l7.2 7.2" strokeLinecap="round" />
    </svg>
  );
}

function Broken() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M10.5 7.5L13 5a3.5 3.5 0 0 1 5 5l-2.5 2.5" strokeLinecap="round" />
      <path d="M13.5 16.5L11 19a3.5 3.5 0 0 1-5-5l2.5-2.5" strokeLinecap="round" />
      <path d="M4 4l16 16" strokeLinecap="round" opacity=".45" />
    </svg>
  );
}
