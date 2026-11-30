// Steps 2–4 — YOUR DETAILS · REVIEW · PAYMENT. Payment is a screen of its
// own only when a card can be taken; without a key review is the last
// step and books from there (see STEPS in BookingOverlay).
//
// One component, three screens. They share a ride draft, a Stripe elements
// instance and a confirm handler, and splitting them into three files would
// mean lifting all of that into the overlay — so what changes here is only
// what is RENDERED, chosen by state.step. The payment path itself is
// untouched: the same ensureRide → create-payment-intent → confirmPayment
// calls fire, just from step 4 instead of from the bottom of a long form.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Stripe, StripeElements, StripeCardNumberElement } from "@stripe/stripe-js";
import { useBooking } from "../../../booking/BookingContext";
import { useAuth } from "../../../booking/useAuth";
import { fullNameOf, phoneOf } from "../../../lib/displayName";
import { VEHICLES } from "../../../data/vehicles";
import { quote, usd, storedFare, CHILD_SEAT_USD } from "../../../lib/quote";
import { FREE_CANCEL_HOURS } from "../../../lib/policy";
import { seatNote } from "../../../lib/childSeats";
import type { Pricing } from "../../../lib/pricing";
import { collectAt, collectDate } from "../../../lib/derivedTime";
import { formatDateTime, formatTime, ARUBA_TZ_LABEL } from "../../../lib/datetime";
import { AIRPORT_ID } from "../../../data/places";
import { generateBookingRef } from "../../../lib/bookingRef";
import { formatFlightNumber } from "../../../lib/flight";
import { normalizePhone, isValidPhone, isValidEmail } from "../../../lib/contact";
import { createRide } from "../../../lib/rides";
import { rememberGuestDetails } from "../../../booking/rememberGuest";
import { getStripe } from "../../../lib/stripe";
import type { ConfirmedBooking } from "../../../booking/types";
import LiveMap from "../LiveMap";
import FieldError from "../FieldError";
import TripSchedule, { tripLost, validateReturnLeg } from "../TripSchedule";
import { driveToAirport, effectivePickupDate, effectivePickupTime, pushStep, unwindSteps, type StepProblem } from "./shared";
import { whatsappLink } from "../../../lib/whatsapp";
import { askToBookByHand } from "../../../lib/support";
import { LEGAL, bookingTermsReady } from "../../../lib/legal";
import { useMedia } from "../../../lib/useMedia";

/** One height for the map, shared by the live tiles and the sketch, so the
    panel does not resize under you when the tiles arrive. Mirrored by
    .tripmap in globals.css — change both. */
const MAP_H = 360;

/** Which screen this component is being asked for. Review is the fall-through
    at the bottom, so it needs no constant of its own. */
const DETAILS = 2, PAYMENT = 4;

/** One column instead of two — mirrors the 999px breakpoint on .pcols-map
    in globals.css. Change both. */
const STACKED = "(max-width: 999px)";

/** Whether a card can be taken at all. Without a key there is no payment
    step: review says the fare is cash to the driver, and books. */
const CARD_ENABLED = Boolean(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);

/**
 * What Stripe's three iframes are told to look like.
 *
 * These are the site's own input values, restated because an iframe cannot
 * read a stylesheet: --ink, --placeholder and --alert-ink from tokens.css,
 * at the 16px the rest of the form uses (under 16px iOS zooms the page on
 * focus). Keep them in step with tokens.css by hand — the alternative is
 * Stripe's own theme, which is what this replaced.
 *
 * They had drifted: #F2F5F8 and #7C93AC were the palette before Night Sea,
 * so the card number was a cooler white than the name typed above it and
 * its placeholder a blue-grey nothing else on the form uses.
 */
const CARD_STYLE = {
  base: {
    color: "#F5F5F3",
    fontFamily: "Inter, system-ui, -apple-system, sans-serif",
    fontSize: "16px",
    fontWeight: "400",
    lineHeight: "24px",
    "::placeholder": { color: "#808994" },
  },
  invalid: { color: "#E9968D", iconColor: "#E9968D" },
} as const;

/** The wordmarks a brand code stands for. Stripe returns "unknown" until
    the first digits identify one, and for cards we have no mark for. */
const BRANDS: Record<string, string> = {
  visa: "VISA", mastercard: "Mastercard", amex: "Amex",
  discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay",
};

export type PayPhase = "review" | "creating" | "payment" | "paying";

/** A copy of `rec` without `key` — the same object when the key is absent,
    so a state setter that changes nothing does not re-render. */
function omit(rec: Record<string, string>, key: string): Record<string, string> {
  if (!(key in rec)) return rec;
  const { [key]: _gone, ...rest } = rec;
  void _gone;
  return rest;
}

interface Step3Props {
  pricing: Pricing | null;
  problem: StepProblem | null;
  registerValidator: (fn: () => StepProblem | null) => void;
  phase: PayPhase;
  setPhase: (p: PayPhase) => void;
  onConfirmed?: (b: ConfirmedBooking) => void;
  error: string | null;
  setError: (e: string | null) => void;
  needsAuth: boolean;
  setNeedsAuth: (b: boolean) => void;
  /** invoked by the step foot's primary button */
  registerConfirm: (fn: () => Promise<void>) => void;
  /** the total + primary action, rendered flat under the step's own column */
  foot: React.ReactNode;
}

export default function Step3Details({
  pricing, problem, registerValidator, phase, setPhase, onConfirmed,
  error, setError, needsAuth, setNeedsAuth, registerConfirm, foot,
}: Step3Props) {
  const { state, setField, goTo, close } = useBooking();
  const { account } = useAuth();
  const stacked = useMedia(STACKED);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const stripeRef = useRef<Stripe | null>(null);
  const elementsRef = useRef<StripeElements | null>(null);
  /** the intent's secret, held here because the card fields are built
      without it — see startCardFlow */
  const secretRef = useRef<string | null>(null);
  const numberRef = useRef<HTMLDivElement | null>(null);
  const expiryRef = useRef<HTMLDivElement | null>(null);
  const cvcRef = useRef<HTMLDivElement | null>(null);
  const cardNumberElRef = useRef<StripeCardNumberElement | null>(null);
  /** what Stripe says about the number as it is typed: which card it is,
      and what is wrong with it. Ours to render, so it reads like the rest
      of the form rather than like an iframe's idea of an error. */
  const [brand, setBrand] = useState<string>("unknown");
  const [cardErr, setCardErr] = useState<Record<string, string>>({});
  const [cardName, setCardName] = useState("");
  // The booking terms, accepted or not. Starts UNCHECKED, always — a box
  // ticked on the customer's behalf is not their acceptance of anything.
  // Asked only once the Terms and Cancellation Policy are approved and
  // published: before that there is nothing real to accept.
  const termsRequired = bookingTermsReady();
  const [accepted, setAccepted] = useState(false);
  const [acceptError, setAcceptError] = useState(false);
  const acceptRef = useRef<HTMLInputElement>(null);
  const rideRef = useRef<{ id: string; bookingRef: string | null } | null>(null);
  const kickedRef = useRef(false);
  const [, force] = useState(0);
  void force;

  // What the profile already knows, so nobody retypes their own name at an
  // arrivals gate. Blanks only — a value on screen is something they chose,
  // and this must never overwrite it.
  useEffect(() => {
    if (!account) return;
    const name = fullNameOf(account);
    const phone = phoneOf(account);
    if (name && !state.contactName) setField("contactName", name);
    if (account.email && !state.contactEmail) setField("contactEmail", account.email);
    if (phone && !state.contactPhone) setField("contactPhone", phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  const vehicle = VEHICLES.find((v) => v.id === state.vehicle) ?? VEHICLES[0];
  const fromAirport = state.from?.id === AIRPORT_ID;
  const toAirport = state.to?.id === AIRPORT_ID;
  // Whether a driver will stand in arrivals holding a sign for this
  // booking: an airport pickup, or a return whose way back starts at the
  // airport. The owner confirmed drivers hold a name sign in arrivals, so
  // the name field says what it is for — but a one-way run TO the airport
  // is collected at a hotel door, where nobody holds a sign, and telling
  // that guest "the sign reads…" would promise a sign that never appears.
  const signTrip = fromAirport || (toAirport && state.journey === "return");
  const time = effectivePickupTime(state);
  // the pickup's own day: a flight home just after midnight is collected
  // the evening before, so state.date (the flight's) is not always it
  const date = effectivePickupDate(state);

  const q = state.from && state.to
    ? quote({ from: state.from, to: state.to, vehicle, isReturn: state.journey === "return", pricing, pickupTime: time, seats: state.seats })
    : null;
  const totalUsd = q?.totalUsd ?? 0;

  // Only the details screen can be blocked. Review has nothing to fill in,
  // and payment is gated by Stripe's own element, not by us.
  const focusById = (id: string) => () => document.getElementById(id)?.focus();
  const validate = useMemo(() => () => {
    if (state.step !== DETAILS) return null;
    // Checked in the order the step reads, so Continue sends focus to the
    // first gap on the page and never past one: a lost route first (it has
    // no field, and stops everything), then the name, which now leads the
    // form, then the return leg under it, then email and phone. When the
    // schedule moved below the name its check had to move with it — left
    // first, an empty return date was reported, and focused, under a name
    // the guest had also skipped.
    const lost = tripLost(state);
    if (lost) return lost;
    // The sign is back. 1d173f2 made this one line for every trip because
    // a name sign was not confirmed; the owner has since confirmed drivers
    // hold one in arrivals, so a guest who will be met there is told what
    // the name is for.
    if (state.contactName.trim().length < 2)
      return { field: "name", message: signTrip ? "A name lets the driver hold the right sign." : "A name lets the driver greet you.", focus: () => nameRef.current?.focus() };
    const leg = validateReturnLeg(state, { byId: focusById });
    if (leg) return leg;
    if (!isValidEmail(state.contactEmail))
      return { field: "email", message: "We need an email to send your confirmation.", focus: () => emailRef.current?.focus() };
    if (!isValidPhone(state.contactPhone))
      return { field: "phone", message: "A WhatsApp number lets your driver reach you on the day.", focus: () => phoneRef.current?.focus() };
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, signTrip]);
  useEffect(() => registerValidator(validate), [validate, registerValidator]);

  // A typed-in email or number that cannot work, said when the guest
  // leaves the box rather than after Continue. Submit-only validation sent
  // someone who had mistyped their address down to the button and back up
  // again; this answers on the blur, beside the field they just left. Only
  // for a box with something in it — an empty one is not a mistake yet,
  // and the step still reports gaps one at a time, top down, on Continue.
  // Dropped the moment the value works.
  const [blurred, setBlurred] = useState<Record<string, string>>({});
  const BLUR_RULES: Record<string, { ok: (v: string) => boolean; message: string }> = {
    email: { ok: isValidEmail, message: "That email looks incomplete — it needs an @ and a domain, like name@example.com." },
    phone: { ok: isValidPhone, message: "That doesn't look like a full phone number. Include the country code, like +1 555 000 0000." },
  };
  function onLeave(field: "email" | "phone", value: string) {
    const rule = BLUR_RULES[field];
    const bad = value.trim() !== "" && !rule.ok(value);
    setBlurred((b) => (bad ? { ...b, [field]: rule.message } : omit(b, field)));
  }
  useEffect(() => {
    setBlurred((b) => {
      let next = b;
      if (b.email && isValidEmail(state.contactEmail)) next = omit(next, "email");
      if (b.phone && isValidPhone(state.contactPhone)) next = omit(next, "phone");
      return next;
    });
  }, [state.contactEmail, state.contactPhone]);

  const err = (f: string) => (problem?.field === f ? problem.message : blurred[f]);
  const errId = (f: string) => (err(f) ? `err-${f}` : undefined);

  // A valid number with no country code. The guest is a visitor and the
  // driver dials from Aruba, where "555 000 1234" reaches nobody — but it is
  // a number, and refusing it would refuse a local guest's 7-digit Aruban
  // one too. So it passes, and the line under it says what would make it
  // work from here. Eight digits up: every Aruban number is seven.
  const phoneDigits = normalizePhone(state.contactPhone).replace(/\D/g, "");
  const needsCountryCode = isValidPhone(state.contactPhone) && !err("phone")
    && !/^(\+|00)/.test(state.contactPhone.trim()) && phoneDigits.length >= 8;

  // tripLost's backstop has no field of its own to sit under, and with
  // nowhere to render it Continue did nothing at all — a silent button on
  // the money path. It sits above the way on instead.
  const LOST = ["route", "date", "landing", "dep", "time"];
  const lostMessage = problem && LOST.includes(problem.field) ? problem.message : undefined;

  async function ensureRide(): Promise<boolean> {
    if (rideRef.current) return true;
    const noteParts = [
      state.from?.custom ? `Pickup address: ${state.from.name}${state.from.note ? ` (${state.from.note})` : ""} · area ${state.from.area}` : "",
      state.to?.custom ? `Drop-off address: ${state.to.name}${state.to.note ? ` (${state.to.note})` : ""} · area ${state.to.area}` : "",
      // "Child seats: 2 (ages 2 and 5)" — one readable line, the shape it
      // has always had, now built from one required age per seat.
      seatNote(state.seats, state.seatAges),
      state.journey === "return" ? `Return: ${formatDateTime(state.returnDate, state.returnTime)}${fromAirport ? ` (flight departs — collect ${formatTime(collectAt(state.returnTime, state.returnDestUS, driveToAirport(state)))}${collectDate(state.returnDate, state.returnTime, state.returnDestUS, driveToAirport(state)) !== state.returnDate ? " the evening before" : ""})` : ""}` : "",
      fromAirport && state.flightLanding ? `Flight lands ${formatTime(state.flightLanding)} AST` : "",
      toAirport && state.depTime ? `Flight departs ${formatTime(state.depTime)} AST (${state.destUS ? "US pre-clearance" : "international"})` : "",
      state.notes.trim(),
    ].filter(Boolean);

    const draft = {
      from: state.from?.name ?? "",
      to: state.to?.name ?? "",
      date,
      time,
      passengers: state.pax,
      luggage: state.bags,
      vehicle: state.vehicle,
      // From the same quote as the total on screen, seats included — see
      // storedFare in lib/quote.ts.
      ...storedFare({ oneWayUsd: q?.oneWayUsd ?? 0, totalUsd }),
      addonKeys: [] as string[],
      bookingRef: generateBookingRef(),
      contactName: state.contactName.trim(),
      contactPhone: normalizePhone(state.contactPhone),
      contactEmail: state.contactEmail.trim(),
      flightNumber: state.flightNumber ? formatFlightNumber(state.flightNumber) : "",
      notes: noteParts.join(" · "),
      childSeats: state.seats,
      returnDate: state.journey === "return" ? state.returnDate : "",
      returnTime: state.journey === "return" ? state.returnTime : "",
    };
    const { ride, error: createErr, needsAuth: wall } = await createRide(draft);
    if (!ride) {
      setError(createErr);
      setNeedsAuth(wall);
      return false;
    }
    rideRef.current = ride;
    // The return leg of the prefill at the top of this file. That effect
    // reads the account into blank fields; nothing had ever written the
    // account, so for most travellers it read an empty one forever and
    // they retyped their name on every booking.
    //
    // NOT awaited, and its result is dropped on the floor. The ride row
    // exists by this line and the card is next — a booking that stalled,
    // or failed, because a convenience write to user_metadata was slow
    // would be the worst trade available here. It fills blanks only, and
    // it is a no-op for a guest who is not signed in as a real account,
    // which is most of them: booking stays guest-first and this changes
    // nothing about that. See src/booking/rememberGuest.ts.
    void rememberGuestDetails({ name: draft.contactName, phone: draft.contactPhone });
    return true;
  }

  function confirmedPayload(paid: boolean): ConfirmedBooking {
    return {
      rideId: rideRef.current?.id ?? "",
      bookingRef: rideRef.current?.bookingRef ?? null,
      from: state.from?.name ?? "",
      to: state.to?.name ?? "",
      date,
      time,
      vehicle: state.vehicle,
      total: totalUsd, // USD — the only currency in the UI
      paid,
      flightNumber: state.flightNumber ? formatFlightNumber(state.flightNumber) : undefined,
      contactName: state.contactName || undefined,
    };
  }

  /** Put the card field on screen. Stepping back to review unmounts the node
      it was attached to, so re-entering re-mounts the SAME element rather
      than building a second one against the same client secret. */
  /**
   * Three fields, not one box.
   *
   * This was a single PaymentElement in "tabs" layout — Stripe's own
   * card/wallet UI, themed as close to the site as its appearance API
   * allows, which is never all the way: its own labels, its own spacing,
   * its own idea of an error. Split elements put the number, expiry and
   * CVC each inside THIS form's field shell, so the card row looks like
   * the name row above it. The digits still never touch our code — each
   * field is Stripe's iframe, the same PCI boundary as before — we only
   * own the chrome around them and the words when something is wrong.
   */
  function mountPayment() {
    requestAnimationFrame(() => {
      const els = elementsRef.current;
      if (!els || !numberRef.current || !expiryRef.current || !cvcRef.current) return;

      const number = els.getElement("cardNumber") ??
        els.create("cardNumber", { style: CARD_STYLE, placeholder: "1234 1234 1234 1234", showIcon: false });
      const expiry = els.getElement("cardExpiry") ?? els.create("cardExpiry", { style: CARD_STYLE });
      const cvc = els.getElement("cardCvc") ?? els.create("cardCvc", { style: CARD_STYLE });

      cardNumberElRef.current = number;
      // Stripe names the brand as soon as it can; the mark beside the field
      // is the oldest signal in card forms that the number was understood.
      number.on("change", (e) => {
        setBrand(e.brand ?? "unknown");
        setCardErr((p) => ({ ...p, number: e.error?.message ?? "" }));
      });
      expiry.on("change", (e) => setCardErr((p) => ({ ...p, expiry: e.error?.message ?? "" })));
      cvc.on("change", (e) => setCardErr((p) => ({ ...p, cvc: e.error?.message ?? "" })));

      number.mount(numberRef.current);
      expiry.mount(expiryRef.current);
      cvc.mount(cvcRef.current);
    });
  }

  async function startCardFlow(): Promise<boolean> {
    const res = await fetch("/api/create-payment-intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rideId: rideRef.current!.id }),
    });
    if (!res.ok) return false;
    const { clientSecret } = (await res.json()) as { clientSecret?: string };
    const stripe = await getStripe();
    if (!clientSecret || !stripe) return false;
    stripeRef.current = stripe;
    secretRef.current = clientSecret;
    // No clientSecret on the group: that mode is for the PaymentElement,
    // and split card fields confirm through confirmCardPayment with the
    // secret passed at the end instead. Each field carries its own style.
    elementsRef.current = stripe.elements();
    setPhase("payment");
    mountPayment();
    return true;
  }

  /** Reserve the ride and put a card field on screen. This is the work the
      old flow did when you pressed "Continue to payment" at the bottom of
      the form — the same calls, one screen later. Leaving kickedRef false on
      failure is what makes the button below a retry rather than a wall. */
  async function preparePayment() {
    if (kickedRef.current) return;
    kickedRef.current = true;
    setError(null);
    setNeedsAuth(false);
    setPhase("creating");
    try {
      const ok = await ensureRide();
      if (!ok) { setPhase("review"); kickedRef.current = false; return; }
      const mounted = await startCardFlow();
      // Stripe unreachable? Take the reservation rather than dead-end.
      if (!mounted) onConfirmed?.(confirmedPayload(false));
    } catch {
      if (rideRef.current) onConfirmed?.(confirmedPayload(false));
      else { setError("Something went wrong. Please try again."); setPhase("review"); kickedRef.current = false; }
    }
  }

  // Arriving at the step starts that work, so the card field is there by the
  // time the step has finished animating in — nothing to press first.
  useEffect(() => {
    if (state.step !== PAYMENT) return;
    // No key: the flow ends at review and this step is not reachable — but
    // if it ever were, it must NOT reserve on arrival. preparePayment's
    // "Stripe unreachable, take the booking anyway" path would book the
    // ride behind the traveller's back. Kept as the guard it was.
    if (!CARD_ENABLED) return;
    if (elementsRef.current) { setPhase("payment"); mountPayment(); return; }
    void preparePayment();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.step]);

  // The step foot's primary action, on the step that ends the flow: paying
  // on step 4, or — with no Stripe key configured — reserving from review,
  // which is then the last step (STEPS in BookingOverlay).
  useEffect(() => {
    registerConfirm(async () => {
      // Nothing is paid for or booked until the customer has said yes to
      // the terms. Checked here, at the one action that commits, rather
      // than by disabling the button — a disabled button explains nothing,
      // this says what is missing and puts focus on it.
      if (termsRequired && !accepted) {
        setAcceptError(true);
        acceptRef.current?.focus();
        return;
      }
      // With no card to take, the payment step's action is the booking
      // itself — the same path review used to end on.
      if (state.step === PAYMENT && CARD_ENABLED) {
        // The reservation or the card field never arrived — the button in
        // front of them is the retry, not a dead control.
        if (!stripeRef.current || !secretRef.current || !cardNumberElRef.current) {
          await preparePayment(); return;
        }
        setPhase("paying");
        setError(null);
        // confirmCardPayment, not confirmPayment: the latter wants a
        // PaymentElement, and these are three card fields. The number
        // element is the handle for all three — Stripe pairs them itself.
        const { error: payErr } = await stripeRef.current.confirmCardPayment(secretRef.current, {
          payment_method: {
            card: cardNumberElRef.current,
            billing_details: {
              name: cardName.trim() || state.contactName.trim() || undefined,
              email: state.contactEmail.trim() || undefined,
            },
          },
        });
        if (payErr) {
          setError(payErr.message ?? "Payment didn't go through. Your card was not charged.");
          setPhase("payment");
          return;
        }
        onConfirmed?.(confirmedPayload(true));
        return;
      }
      // review, no card on file to take: the fare is settled with the driver
      setError(null);
      setNeedsAuth(false);
      setPhase("creating");
      try {
        const ok = await ensureRide();
        if (!ok) { setPhase("review"); return; }
        onConfirmed?.(confirmedPayload(false));
      } catch {
        if (rideRef.current) onConfirmed?.(confirmedPayload(false));
        else { setError("Something went wrong. Please try again."); setPhase("review"); }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.step, phase, state, pricing, totalUsd, accepted, termsRequired]);

  const partyLabel = `${state.pax} guest${state.pax === 1 ? "" : "s"} · ${state.bags} bag${state.bags === 1 ? "" : "s"}${state.seats ? ` · ${state.seats} child seat${state.seats > 1 ? "s" : ""}` : ""}`;
  // never a bare 07/08 — the weekday and month name travel with every date
  // The way back only once it has a day: before the return date was
  // chosen, the details step's summary ended on a dangling "· returns".
  const returnLabel = state.journey === "return" && state.returnDate
    ? formatDateTime(state.returnDate, state.returnTime) : "";
  const whenLabel = [
    formatDateTime(date, time),
    returnLabel ? `returns ${returnLabel}` : "",
  ].filter(Boolean).join(" · ");

  /** Review's edit links land on the screen that owns the line, and leave a
      history entry so the back gesture returns to review. */
  function jumpTo(step: 1 | 2) {
    pushStep(step);
    goTo(step);
  }

  // The sentence used to name WhatsApp and hand over nothing to tap, on
  // the one screen where somebody has filled in a whole booking and been
  // refused. Telling a guest to message us without giving them the
  // message is the same fault as showing a control the database will
  // refuse, pointing the other way. Null when no number is configured,
  // and then the sentence does not mention a channel that isn't there.
  const byHand = whatsappLink(askToBookByHand({
    from: state.from?.name ?? "", to: state.to?.name ?? "", date, time,
  }));

  const errorBlock = error && (
    <div className="pay-error" role="alert">
      {error}
      {needsAuth && (
        <div style={{ marginTop: 12 }}>
          Sign in from the top of the page, then try again
          {byHand ? (
            <> — or <a href={byHand} target="_blank" rel="noreferrer">message us on WhatsApp</a> and
            we&rsquo;ll book it by hand, with everything you have already typed.</>
          ) : "."}
        </div>
      )}
    </div>
  );

  /** The journey, read back. Shared by details, review and payment, so the
      total never leaves the screen while money is on it.

      `full` adds what review is FOR: the route in words and who the driver
      is told to find. The route used to be left to the map ("the parts a
      map cannot draw"), so a review read When, Flight, Party, Car and never
      said where — the two place names lived only in chips on map tiles,
      which a screen reader cannot read and a failed map does not draw. */
  const facts = (full: boolean) => (
    <dl className="tm-facts">
      {full && <div><dt>From</dt><dd className="tm-wrap">{state.from?.name}</dd></div>}
      {full && <div><dt>To</dt><dd className="tm-wrap">{state.to?.name}</dd></div>}
      <div><dt>When</dt><dd>{whenLabel} <span className="rv-zone">{ARUBA_TZ_LABEL}</span></dd></div>
      {state.journey === "return" && <div><dt>Journey</dt><dd>Return</dd></div>}
      {state.flightNumber && <div><dt>Flight</dt><dd>{formatFlightNumber(state.flightNumber)} — tracked</dd></div>}
      <div><dt>Party</dt><dd>{partyLabel}</dd></div>
      <div><dt>Car</dt><dd>{vehicle.name}</dd></div>
      {/* The seats are a line of their own wherever the total is, so the
          total is never a number that grew without saying why. On the
          details step too, where the foot carries the total. */}
      {q && state.seats > 0 && (
        <div>
          <dt>Child seat{state.seats > 1 ? "s" : ""} ×{state.seats}</dt>
          <dd>{usd(q.seatsUsd)}<span className="rv-zone">{usd(CHILD_SEAT_USD)} per seat, each way</span></dd>
        </div>
      )}
      {full && state.contactName && <div><dt>{signTrip ? "Sign reads" : "Driver asks for"}</dt><dd>{state.contactName}</dd></div>}
      {full && state.contactPhone && <div><dt>WhatsApp</dt><dd>{state.contactPhone}</dd></div>}
      {/* Where the confirmation goes, read back before anything is booked.
          The WhatsApp number was here and the address was not, so a typo
          in it was found only by the confirmation that never arrived. */}
      {full && state.contactEmail && <div><dt>Email</dt><dd className="tm-wrap">{state.contactEmail.trim()}</dd></div>}
      {/* How the fare is settled, on the last screen before booking. It
          had a step of its own — a heading, a box and three sentences —
          when there is no card to take; here it is one line in the bill,
          beside the number it is about. The owner's terms, unchanged:
          cash, to the driver, dollars or florins, tip on top and optional. */}
      {full && !CARD_ENABLED && (
        <div>
          <dt>Payment</dt>
          <dd>Cash to your driver<span className="rv-zone">At the end of the ride, in US dollars or Aruban florins. Tips aren&rsquo;t included.</span></dd>
        </div>
      )}
      {/* on the details step the running total is already in the foot, a
          finger's width below — saying it twice reads as two numbers */}
      {full && <div className="tm-total"><dt>Total, all in</dt><dd>{usd(totalUsd)}</dd></div>}
    </dl>
  );

  /** The booking terms, on whichever screen books: payment when a card is
      taken, review when it is not. Names the exact documents being
      accepted, each opening in a NEW TAB: the booking lives in this tab's
      memory, and following a link here in the same tab would throw away
      everything the customer has typed. */
  const termsBlock = termsRequired && (
    <div className={`accept${acceptError ? " bad" : ""}`}>
      <input
        id="accept-terms"
        ref={acceptRef}
        type="checkbox"
        checked={accepted}
        onChange={(e) => { setAccepted(e.target.checked); if (e.target.checked) setAcceptError(false); }}
        aria-invalid={acceptError || undefined}
        aria-describedby={acceptError ? "accept-err" : undefined}
      />
      <label htmlFor="accept-terms">
        I accept Cabby&rsquo;s{" "}
        <a href={LEGAL.terms.path} target="_blank" rel="noopener noreferrer" aria-describedby="accept-newtab">
          {LEGAL.terms.title}
        </a>{" "}and{" "}
        <a href={LEGAL.cancellation.path} target="_blank" rel="noopener noreferrer" aria-describedby="accept-newtab">
          {LEGAL.cancellation.title}
        </a>
        {LEGAL.privacy.published && (
          <>
            , and I have read the{" "}
            <a href={LEGAL.privacy.path} target="_blank" rel="noopener noreferrer" aria-describedby="accept-newtab">
              {LEGAL.privacy.title}
            </a>
          </>
        )}
        .
      </label>
      {/* "Opens in a new tab" as each link's DESCRIPTION, not text
          inside it. Inside, it became part of the checkbox's own
          label and a screen reader announced the agreement as
          "Terms of Service opens in a new tab and…". */}
      <span id="accept-newtab" hidden>Opens in a new tab</span>
      {acceptError && (
        <p id="accept-err" className="accept-err" role="alert">
          To book, please accept the {LEGAL.terms.title} and {LEGAL.cancellation.title}.
        </p>
      )}
    </div>
  );

  /** One line under the button that commits, said once. It was three
      versions of the same sentence — the subheading, a box, and a
      letterspaced strip under the button — each restating dollars, cash
      and the cancellation window. */
  const cancelNote = (
    <p className="secure">Free cancellation up to {FREE_CANCEL_HOURS} hours before pickup.</p>
  );

  // ── step 2 · your details ──────────────────────────────────────────────
  if (state.step === DETAILS) {
    return (
      <div className="panel">
        {/* One serif line and nothing accented in it — the landing page's
            calm. The italic second voice ("Who are we *meeting?*") was the
            old page's, and every screen of the flow opened with one.
            tabIndex -1: the overlay moves focus here on arriving. */}
        <div className="phead">
          <h2 tabIndex={-1}>Who are we meeting?</h2>
          <p className="psub">{signTrip
            ? "The name on the sign, and your flight."
            : "So your driver knows who to look for."}</p>
        </div>

        <div className="pcols pcols-map">
        <div className="pcol pcol-form">
          {/* The name leads, at the owner's word: the heading asks "who
              are we meeting?" and the first field now answers it. The
              flight and the moment the driver waits from follow it, still
              together, so the waits card stays under the number it reads
              back. Every variant of the step takes this order, sign or no
              sign, so the name is always the first thing typed. */}
          <div className="fld">
            {/* 1d173f2 dropped "sign" from this label because a name sign
                was not confirmed. The owner has confirmed it: a driver in
                arrivals holds a sign with this name, so a guest met there
                is told what they are typing it for. */}
            <label htmlFor="b-name">{signTrip ? "Name for the driver's sign" : "Name for the driver"}</label>
            <input id="b-name" ref={nameRef} type="text" autoComplete="name" placeholder="Who are we meeting?" value={state.contactName}
              aria-invalid={!!err("name") || undefined} aria-describedby={errId("name")}
              onChange={(e) => setField("contactName", e.target.value)} />
            <FieldError id="err-name" message={err("name")} />
          </div>

          <TripSchedule problem={problem} lateNight={!!q?.lateNight} />

          <div className="frow">
            <div className="fld">
              <label htmlFor="b-email">Email</label>
              <input id="b-email" ref={emailRef} type="email" inputMode="email" autoComplete="email"
                autoCapitalize="none" autoCorrect="off" spellCheck={false}
                placeholder="For your confirmation" value={state.contactEmail}
                aria-invalid={!!err("email") || undefined} aria-describedby={errId("email")}
                onChange={(e) => setField("contactEmail", e.target.value)}
                onBlur={(e) => onLeave("email", e.target.value)} />
              <FieldError id="err-email" message={err("email")} />
            </div>
            <div className="fld">
              <label htmlFor="b-phone">WhatsApp / phone</label>
              <input id="b-phone" ref={phoneRef} type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 000 0000" value={state.contactPhone}
                aria-invalid={!!err("phone") || undefined}
                aria-describedby={errId("phone") ?? (needsCountryCode ? "hint-phone" : undefined)}
                onChange={(e) => setField("contactPhone", e.target.value)}
                onBlur={(e) => onLeave("phone", e.target.value)} />
              <FieldError id="err-phone" message={err("phone")} />
              {needsCountryCode && (
                <p className="fhint" id="hint-phone">
                  Add your country code — +1 for the US and Canada — so your driver can reach you from Aruba.
                </p>
              )}
            </div>
          </div>

          <div className="fld">
            <label htmlFor="b-notes">Anything we should know? <span className="soft">Optional</span></label>
            <textarea id="b-notes" rows={2} placeholder="A stroller, a surfboard, a stop on the way…"
              value={state.notes} onChange={(e) => setField("notes", e.target.value)} />
          </div>

          {lostMessage && <p className="ferr" role="alert">{lostMessage}</p>}
          {errorBlock}
          {foot}
        </div>

        <aside className="pcol pcol-map">
          <div className="tripmap">
            <LiveMap from={state.from} to={state.to} minutes={q?.minutes ?? null} fallbackHeight={MAP_H} ends />
          </div>
          {facts(false)}
        </aside>
        </div>
      </div>
    );
  }

  // ── step 4 · payment — only when a card can be taken ───────────────────
  if (state.step === PAYMENT) {
    return (
      <div className="panel">
        <div className="phead">
          <h2 tabIndex={-1}>Pay by card</h2>
          <p className="psub">Charged in US dollars, secured by Stripe.</p>
        </div>

        <div className="pcols pcols-map">
        <div className="pcol pcol-form">
          {/* Reserving the room the card field will need keeps the Pay
              button still instead of shunting it down the page when Stripe's
              iframe lands. An empty box is only worth that when something is
              still coming — a failed reservation shows its reason instead. */}
          {phase !== "review" ? (
            <div className="cardform">
              <div className="fld">
                <label htmlFor="card-name">Name on card</label>
                <input
                  id="card-name"
                  type="text"
                  autoComplete="cc-name"
                  placeholder={state.contactName || "As printed on the card"}
                  value={cardName}
                  onChange={(e) => setCardName(e.target.value)}
                />
              </div>

              {/* Stripe's iframe sits where an <input> would, inside this
                  form's own field shell — hence .fld wrapping .cardbox
                  rather than a bare mount point. */}
              <div className="fld">
                <label htmlFor="card-number">Card number</label>
                <div className={`cardbox${cardErr.number ? " bad" : ""}`}>
                  <div id="card-number" ref={numberRef} className="cardslot" />
                  <span className={`cardbrand${brand !== "unknown" ? " on" : ""}`} aria-hidden="true">
                    {BRANDS[brand] ?? ""}
                  </span>
                </div>
                {cardErr.number && <p className="fld-err" role="alert">{cardErr.number}</p>}
              </div>

              <div className="cardrow">
                <div className="fld">
                  <label htmlFor="card-expiry">Expiry</label>
                  <div className={`cardbox${cardErr.expiry ? " bad" : ""}`}>
                    <div id="card-expiry" ref={expiryRef} className="cardslot" />
                  </div>
                  {cardErr.expiry && <p className="fld-err" role="alert">{cardErr.expiry}</p>}
                </div>
                <div className="fld">
                  <label htmlFor="card-cvc">CVC</label>
                  <div className={`cardbox${cardErr.cvc ? " bad" : ""}`}>
                    <div id="card-cvc" ref={cvcRef} className="cardslot" />
                  </div>
                  {cardErr.cvc && <p className="fld-err" role="alert">{cardErr.cvc}</p>}
                </div>
              </div>

              {phase === "creating" && <p className="pay-wait" role="status">Holding your car…</p>}
            </div>
          ) : null}

          {termsBlock}
          {errorBlock}
          {foot}
          {cancelNote}
        </div>

        <aside className="pcol pcol-map">
          {facts(true)}
          <button type="button" className="tm-change" onClick={() => history.back()}>Change something</button>
        </aside>
        </div>
      </div>
    );
  }

  // ── step 3 · review ────────────────────────────────────────────────────
  // Without a card this is the last screen, so it carries what payment
  // used to: the terms and the button that books. Laid out as the car step
  // is — what you are choosing on the left, the map with the way on in the
  // rail beside it — and on a phone the bill, then the button, then the
  // ways to change it, with the map last.
  const commit = (
    <>
      {!CARD_ENABLED && termsBlock}
      {errorBlock}
      {foot}
      {cancelNote}
    </>
  );
  return (
    <div className="panel">
      <div className="phead">
        <h2 tabIndex={-1}>Does this look right?</h2>
        {/* "until you say so" implied a charge was coming. With card
            payment off there is none — the guest pays the driver. */}
        <p className="psub">{CARD_ENABLED ? "Nothing is charged until you pay." : "Nothing is charged today."}</p>
      </div>

      <div className="pcols pcols-map">
      <div className="pcol pcol-form">
        {facts(true)}
        {stacked && commit}
        {/* "Change the trip or the car" opened the car step, which can
            change the car and the party and nothing else — the route, the
            day and the hour live on the booking card, and a guest who had
            spotted the wrong date was sent somewhere it could not be fixed.
            Each link now names what its screen can change. The route's
            leaves the flow for the card, which still holds everything:
            closing hides the booking, it does not clear it. */}
        <div className="rv-edit">
          <button type="button" onClick={() => { if (!unwindSteps()) close(); }}>Change the route, date or time</button>
          <button type="button" onClick={() => jumpTo(1)}>Change guests, bags or car</button>
          <button type="button" onClick={() => jumpTo(2)}>Change your details</button>
        </div>
      </div>

      <aside className="pcol pcol-map">
        <div className="tripmap">
          <LiveMap from={state.from} to={state.to} minutes={q?.minutes ?? null} fallbackHeight={MAP_H} ends />
        </div>
        {!stacked && commit}
      </aside>
      </div>
    </div>
  );
}
