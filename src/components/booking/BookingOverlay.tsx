// The booking modal — three steps, or four with a card to take (see STEPS),
// real URLs per step (§3.10), a running total that sits flat at the end of
// the step, iOS-safe scroll lock, and a focus trap.
import { useCallback, useEffect, useRef, useState } from "react";
import { useBooking, STEP_NAMES, type Step } from "../../booking/BookingContext";
import Step2Car from "./steps/Step2Car";
import Step3Details, { type PayPhase } from "./steps/Step3Details";
import { effectivePickupTime, pushStep, unwindSteps, type StepProblem } from "./steps/shared";
import StepFoot from "./StepFoot";
import { VEHICLES } from "../../data/vehicles";
import { loadPricing, type Pricing } from "../../lib/pricing";
import { quote, usd } from "../../lib/quote";
import { lockBody, unlockBody } from "../../lib/bodyLock";
import type { ConfirmedBooking } from "../../booking/types";

const STRIPE_KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined;

/** The steps, in order. The header row, the progress fill and where the
    flow ENDS are all derived from this.

    Payment is a step only when there is a card to take. 1b63d5d made it
    a step always, so the card screen could be seen without live keys and
    the count would not change with an environment variable. But without a
    key the screen it kept was one paragraph ("you pay your driver in
    cash") and the same button review could have carried: a whole step,
    and a second "are you sure", with nothing to decide on it. Cash is now
    how the fare is settled, so review says it, in the summary beside the
    total, and books from there — one screen shorter for every guest. With
    a key the card step is exactly what it was. */
const STEPS: readonly string[] = STRIPE_KEY ? STEP_NAMES : STEP_NAMES.slice(0, 3);
const LAST = STEPS.length as Step;

/** "Step two of three" reads; "Step 2/3" is a receipt. Falls back to the
    numeral past the point where spelling it out helps anyone. */
const WORDS = ["", "one", "two", "three", "four", "five", "six"] as const;
const word = (n: number) => WORDS[n] ?? String(n);

/** #step-2 is state, not a place — but it is a real history entry, so the
    back gesture walks the steps instead of leaving the site. */
const stepFromHash = (hash: string): Step | null => {
  const n = Number(/^#step-(\d+)$/.exec(hash)?.[1]);
  return n >= 1 && n <= LAST ? (n as Step) : null;
};

interface BookingOverlayProps {
  onConfirmed?: (booking: ConfirmedBooking) => void;
}

export default function BookingOverlay({ onConfirmed }: BookingOverlayProps) {
  const { state, close, goTo } = useBooking();
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [problem, setProblem] = useState<StepProblem | null>(null);
  const [phase, setPhase] = useState<PayPhase>("review");
  const [error, setError] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const validatorRef = useRef<(() => StepProblem | null) | null>(null);
  const confirmRef = useRef<(() => Promise<void>) | null>(null);
  const bookRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadPricing().then((p) => !cancelled && setPricing(p));
    return () => { cancelled = true; };
  }, []);

  const registerValidator = useCallback((fn: () => StepProblem | null) => {
    validatorRef.current = fn;
  }, []);
  const registerConfirm = useCallback((fn: () => Promise<void>) => {
    confirmRef.current = fn;
  }, []);

  // ── §3.10 back button: each step is a real history entry ──
  useEffect(() => {
    if (state.open && !wasOpen.current) {
      wasOpen.current = true;
      lockBody();
      setProblem(null);
      setPhase("review");
      setError(null);
      pushStep(1);
    } else if (!state.open && wasOpen.current) {
      wasOpen.current = false;
      unlockBody();
      if (location.hash.startsWith("#step")) {
        history.replaceState({}, "", location.pathname + location.search);
      }
    }
  }, [state.open]);

  useEffect(() => {
    function onPop() {
      if (!wasOpen.current) return;
      const step = stepFromHash(location.hash);
      if (step) { goTo(step); setProblem(null); }
      else close(); // the back gesture leaves the modal, not the site
    }
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, [goTo, close]);

  /** The way out — Close and Escape. Unwinds every step entry the flow
      pushed (see pushStep), so it lands on the page the guest opened the
      booking from and onPop above closes the overlay there. Nothing typed
      is lost: closing only hides the flow, and "See prices" reopens it
      with the same route, car and details. */
  const leave = useCallback(() => {
    if (!unwindSteps()) close();
  }, [close]);

  // deep-link restore: opening /#step-2 re-enters the booking there
  useEffect(() => {
    const step = stepFromHash(location.hash);
    if (!state.open && step && step > 1 && wasOpen.current) goTo(step);
  }, [state.open, goTo]);

  // Escape + focus trap
  useEffect(() => {
    if (!state.open) return;
    function onKey(e: KeyboardEvent) {
      // A date or time popover claims Escape first — closing the whole
      // booking flow because someone dismissed a calendar loses the ride.
      if (e.key === "Escape") { if (!e.defaultPrevented) leave(); return; }
      if (e.key !== "Tab" || !bookRef.current) return;
      const focusables = bookRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state.open, leave]);

  // Declared before the heading's focus below, so it reads the opener
  // while focus is still on it.
  //
  // Hand focus back to whatever opened the flow when it closes — but only
  // if it was dropped. The confirmation screen takes it for its own
  // heading as the overlay closes under it, and must keep it.
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (state.open) {
      const a = document.activeElement as HTMLElement | null;
      if (a && a !== document.body && !bookRef.current?.contains(a)) opener.current = a;
      return;
    }
    const back = opener.current;
    opener.current = null;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (back?.isConnected && lost) back.focus({ preventScroll: true });
  }, [state.open]);

  // scroll to top on step change (scrollTo is absent in jsdom)
  //
  // And focus goes to the new step's heading. The button that was pressed
  // belongs to the step that just unmounted, so focus fell to <body>: a
  // screen reader heard only the step count, Tab started again from the
  // landing page behind the modal, and on the first screen focus had never
  // entered the dialog at all — it stayed on "See prices" underneath. The
  // heading is what the screen is for, so it is the first thing read.
  useEffect(() => {
    if (!state.open) return;
    if (bodyRef.current && typeof bodyRef.current.scrollTo === "function") {
      bodyRef.current.scrollTo(0, 0);
    }
    bodyRef.current?.querySelector<HTMLElement>(".phead h2")?.focus({ preventScroll: true });
    setProblem(null);
  }, [state.step, state.open]);

  // A message stops being true the moment its own field is filled in.
  // Validation only ever ran on submit, so "set the hour, minutes and AM/PM"
  // stayed under a time that already read back "your driver waits from 2 PM".
  // Re-run the validator as the form changes and drop the message once that
  // field clears — but never promote the NEXT field's error to the screen,
  // because nobody has tried to walk past it yet.
  useEffect(() => {
    if (!problem) return;
    const still = validatorRef.current?.();
    if (!still || still.field !== problem.field) setProblem(null);
  }, [state, problem]);

  if (!state.open) return null;

  const vehicle = VEHICLES.find((v) => v.id === state.vehicle) ?? VEHICLES[0];
  const q = state.from && state.to && state.from.id !== state.to.id
    ? quote({ from: state.from, to: state.to, vehicle, isReturn: state.journey === "return", pricing,
              pickupTime: effectivePickupTime(state), seats: state.seats })
    : null;

  function handlePrimary() {
    const found = validatorRef.current?.();
    if (found) {
      setProblem(found);
      found.focus?.();
      return;
    }
    setProblem(null);
    if (state.step < LAST) {
      const next = (state.step + 1) as Step;
      pushStep(next);
      goTo(next);
    } else {
      void confirmRef.current?.();
    }
  }

  const busy = phase === "creating" || phase === "paying";
  // Each label names the screen it opens, so the button is a signpost and
  // not a dare — except on the last one, where it names what it costs.
  const primaryLabel = state.step === 1
    ? "Your details"
    : state.step === 2
    ? "Review"
    : state.step < LAST
    ? "Continue to payment"
    : phase === "paying" ? "Processing…"
    : phase === "creating" ? (STRIPE_KEY ? "Preparing…" : "Reserving…")
    // back at "review" on the payment step means the reservation or the
    // card field did not arrive, and the button is the way to try again
    // No key: there is no card to take, so the last action — on review —
    // is the booking itself and must not promise a charge that cannot happen.
    // Checked BEFORE the retry branch — with no key the phase never leaves
    // "review", and "Try again" would be asking for a retry of nothing.
    : !STRIPE_KEY ? "Reserve your car"
    : phase === "review" ? "Try again"
    : `Pay ${q ? usd(q.totalUsd) : ""}`;

  const foot = (
    <StepFoot
      // review and payment carry the total in the facts table beside them
      total={state.step < 3 ? (q ? usd(q.totalUsd) : "—") : undefined}
      // The seats are named under the total they are part of, so the number
      // that grew when one was added says why it grew.
      meta={q ? `${q.minutes} min · ${vehicle.name}${state.journey === "return" ? " · return" : ""}${state.seats ? ` · ${state.seats} child seat${state.seats > 1 ? "s" : ""}` : ""}` : "Route sets the fare"}
      primaryLabel={primaryLabel}
      onPrimary={handlePrimary}
      onBack={state.step > 1 ? () => history.back() : undefined}
      busy={busy}
    />
  );

  return (
    <div className="book open" role="dialog" aria-modal="true" aria-label="Book your transfer" ref={bookRef}>
      {/* The whole step indicator: a line that grows. Not a control, so it
          is not focusable and carries no role — the header text beside it
          says the same thing to a screen reader. */}
      <div className="bprog" aria-hidden="true">
        <span className="bprog-fill" style={{ width: `${Math.round((state.step / STEPS.length) * 100)}%` }} />
      </div>

      <div className="bhead">
        {/* full bleed for the hairline, the site rail's container for the
            contents — the wordmark must not move when the modal opens */}
        <div className="bhead-inner">
        <span className="brand">Cabby<span className="ap">'</span>s</span>
        <p className="bstep" role="status">
          Step <span className="bstep-n">{word(state.step)}</span> of {word(STEPS.length)}
          {/* The step's name gives way on a phone, the count does not: the
              row has room for "Step two of four" beside the wordmark and
              Close, and how far there is to go is what a guest booking on
              a phone most needs to see. Still read out there — see
              .bstep-name in globals.css. */}
          <span className="bstep-name">{" · "}{STEPS[state.step - 1]}</span>
        </p>
        <button type="button" className="bclose" aria-label="Close" onClick={leave}>
          Close
          {/* drawn, as the booking card's own Close is — the ✕ character
              took whatever weight and baseline the font gave it */}
          <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="M4 4 L14 14 M14 4 L4 14" />
          </svg>
        </button>
        </div>
      </div>

      {/* the running total travels with the step's own column, flat under
          the last choice — no pinned bar stealing a fifth of the viewport */}
      <div className="bbody" ref={bodyRef}>
        {state.step === 1 ? (
          <Step2Car pricing={pricing} problem={problem} registerValidator={registerValidator} foot={foot} />
        ) : (
          <Step3Details
            pricing={pricing}
            problem={problem}
            registerValidator={registerValidator}
            phase={phase}
            setPhase={setPhase}
            onConfirmed={onConfirmed}
            error={error}
            setError={setError}
            needsAuth={needsAuth}
            setNeedsAuth={setNeedsAuth}
            registerConfirm={registerConfirm}
            foot={foot}
          />
        )}
      </div>
    </div>
  );
}
