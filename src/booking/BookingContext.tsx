import React, { createContext, useCallback, useContext, useMemo, useReducer } from "react";
import { AIRPORT, selFromPlace, type PlaceSel } from "../data/places";
import { isOnIsland } from "../lib/geo";
import { todayInAruba } from "../lib/datetime";

// v3 booking — three steps: the ride, the car, then you. The ride and the
// car used to share one screen; three columns of questions at once read as
// a form to survive rather than a trip to look forward to.
// Four steps, not five. The hero card already took the route, so the flow
// never asks for it again — it shows it as a summary you can edit in place.
// What the card could NOT ask (a flight time, a return leg) rides with that
// summary; what it never touched (party, contact, payment) gets its own step.
export const STEP_NAMES = ["Your car", "Your details", "Review", "Payment"] as const;

/** 1-indexed, and there are exactly as many as STEP_NAMES. All four are
    always in the flow — what the last one can DO depends on whether a card
    can be taken, but it is a step either way, and it says which it is. */
export type Step = 1 | 2 | 3 | 4;

export interface BookingState {
  open: boolean;
  step: Step;
  // the ride — symmetric: airport arrival is just the case where pickup
  // happens to be the airport. No mode toggle.
  from: PlaceSel | null;
  to: PlaceSel | null;
  date: string;
  journey: "one" | "return";
  // §3.6 — derived timing. Which fields apply follows from the route.
  flightNumber: string;   // pickup = airport
  flightLanding: string;  // scheduled landing HH:MM
  depTime: string;        // drop-off = airport: departure HH:MM
  destUS: boolean;        // flying to the US? (island pre-clearance → 3 h)
  pickupTime: string;     // neither end is the airport
  // §3.7 — "Bring us back" opens real fields
  returnDate: string;
  returnTime: string;     // collect-us-at, or return flight departure
  returnDestUS: boolean;
  // party
  pax: number;
  bags: number;
  seats: number;          // child seats
  // One age per seat, as SEAT_AGE_OPTIONS values ("0" is under 1, "" is
  // not chosen yet). Required for every seat — see src/lib/childSeats.ts.
  // Written to the ride as one readable string ("2 and 5"), never as this.
  seatAges: string[];
  vehicle: string;        // vehicle id
  // you
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
}

type StateKey = keyof BookingState;

const initialState: BookingState = {
  open: false,
  step: 1,
  from: null,
  to: null,
  // The island's today, not UTC's. toISOString() is UTC, four hours ahead
  // of Aruba, so from 8 PM on the island the card opened on TOMORROW —
  // and a guest booking a ride from the airport the evening they landed
  // was one unnoticed default away from a car that came a day late. The
  // calendar's own floor (min) was already todayInAruba().
  date: todayInAruba(),
  journey: "one",
  flightNumber: "",
  flightLanding: "",
  depTime: "",
  destUS: true,
  pickupTime: "",
  returnDate: "",
  returnTime: "",
  returnDestUS: true,
  pax: 2,
  bags: 2,
  seats: 0,
  seatAges: [],
  vehicle: "sedan",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  notes: "",
};

export type Prefill = Partial<Pick<BookingState, "from" | "to" | "date" | "pax" | "vehicle">>;

type Action =
  | { type: "OPEN"; prefill?: Prefill }
  | { type: "CLOSE" }
  | { type: "GO_TO"; step: Step }
  | { type: "SWAP" }
  | { type: "RESET" }
  | { type: "SET_FIELD"; key: StateKey; value: BookingState[StateKey] };

function reducer(state: BookingState, action: Action): BookingState {
  switch (action.type) {
    case "OPEN": {
      const next = { ...state, ...action.prefill, open: true, step: 1 as const };
      // Planning from abroad? Pickup defaults to the airport (§3.8's
      // timezone hint) — on-island guests know where they are.
      if (!next.from && !isOnIsland()) next.from = selFromPlace(AIRPORT);
      // Same-vehicle guarantee between hero and modal (§3.4): default
      // bags from guests so auto-selection can't diverge.
      if (action.prefill?.pax !== undefined && state.bags === initialState.bags) {
        next.bags = Math.min(next.pax, 2);
      }
      return next;
    }
    case "CLOSE":
      return { ...state, open: false };
    case "GO_TO":
      return { ...state, step: action.step };
    case "SWAP":
      // exchanges pickup and drop-off, including custom addresses
      return { ...state, from: state.to, to: state.from };
    case "RESET":
      return { ...initialState, date: todayInAruba() };
    case "SET_FIELD":
      if (state[action.key] === action.value) return state;
      return { ...state, [action.key]: action.value };
    default:
      return state;
  }
}

interface BookingContextValue {
  state: BookingState;
  STEP_NAMES: typeof STEP_NAMES;
  open: (prefill?: Prefill) => void;
  close: () => void;
  goTo: (step: Step) => void;
  swap: () => void;
  reset: () => void;
  setField: <K extends StateKey>(key: K, value: BookingState[K]) => void;
}

const BookingContext = createContext<BookingContextValue | null>(null);

export function BookingProvider({ children }: { children: React.ReactNode }) {
  // today is read when the provider mounts, not when this module loaded
  const [state, dispatch] = useReducer(reducer, initialState, (s) => ({ ...s, date: todayInAruba() }));

  const open = useCallback((prefill?: Prefill) => dispatch({ type: "OPEN", prefill }), []);
  const close = useCallback(() => dispatch({ type: "CLOSE" }), []);
  const goTo = useCallback((step: Step) => dispatch({ type: "GO_TO", step }), []);
  const swap = useCallback(() => dispatch({ type: "SWAP" }), []);
  const reset = useCallback(() => dispatch({ type: "RESET" }), []);
  const setField = useCallback(<K extends StateKey>(key: K, value: BookingState[K]) =>
    dispatch({ type: "SET_FIELD", key, value }), []);

  const value = useMemo<BookingContextValue>(
    () => ({ state, STEP_NAMES, open, close, goTo, swap, reset, setField }),
    [state, open, close, goTo, swap, reset, setField],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}

export function useBooking(): BookingContextValue {
  const ctx = useContext(BookingContext);
  if (!ctx) throw new Error("useBooking must be used within a BookingProvider");
  return ctx;
}

/** Like useBooking, but null outside a provider (standalone pages/tests). */
export function useBookingOptional(): BookingContextValue | null {
  return useContext(BookingContext);
}
