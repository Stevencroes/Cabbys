// What the steps agree on: how a blocked step reports itself, and the one
// pickup moment every step has to agree about.
import type { BookingState } from "../../../booking/BookingContext";
import { driverWaitsFrom, collectAt, collectDate } from "../../../lib/derivedTime";
import { legDuration } from "../../../lib/quote";
import { AIRPORT_ID } from "../../../data/places";

/**
 * Enter a step as a real history entry, so the back gesture walks the
 * steps instead of leaving the site.
 *
 * Each entry carries its DEPTH — how many entries the flow has pushed so
 * far, the opening #step-1 being 1 — because "Close" has to unwind all of
 * them at once. It used to be a single history.back(), which from step two
 * landed on #step-1 and re-entered the flow there: the button named Close
 * walked the guest backwards one step per press, and from the payment step
 * it took four presses to get out. The depth is read off the entry rather
 * than counted beside it, so review's "change" links, which push too, and
 * the browser's own back and forward all stay in step with it.
 */
export function pushStep(step: number): void {
  const depth = stepDepth() + 1;
  history.pushState({ cb: step, d: depth }, "", `#step-${step}`);
}

/** Leave the flow the way it was entered: unwind every step entry at once,
    so the back stack is the page's again and the popstate that lands there
    closes the overlay. False when there is nothing to unwind (the flow was
    opened without a history entry), and the caller closes it directly. */
export function unwindSteps(): boolean {
  const depth = stepDepth();
  if (depth <= 0) return false;
  history.go(-depth);
  return true;
}

/** How many of the flow's entries sit at and below the current one. */
export function stepDepth(): number {
  const d = (history.state as { d?: unknown } | null)?.d;
  return typeof d === "number" && d > 0 ? d : 0;
}

export interface StepProblem {
  /** which control the message belongs under */
  field: string;
  message: string;
  focus?: () => void;
}

/** The drive to the airport, which a flight-home pickup works back from
    as well as the airport lead. The same estimate the flow shows beside
    the price (legDuration). */
export function driveToAirport(state: BookingState): number {
  return state.from && state.to ? legDuration(state.from, state.to) : 0;
}

/** §3.6 — the moment the car is actually there. An airport end derives it
    from the flight; anywhere else it is what the traveller asked for. */
export function effectivePickupTime(state: BookingState): string {
  const fromAirport = state.from?.id === AIRPORT_ID;
  const toAirport = state.to?.id === AIRPORT_ID;
  if (fromAirport && state.flightLanding) return driverWaitsFrom(state.flightLanding);
  if (toAirport && state.depTime) return collectAt(state.depTime, state.destUS, driveToAirport(state));
  return state.pickupTime;
}

/** The day of that moment. state.date is the FLIGHT's date for a ride to
    the airport, and an early-morning take-off is collected the evening
    before — see collectDate. Everything that stores or shows the pickup
    reads this, never state.date beside effectivePickupTime. */
export function effectivePickupDate(state: BookingState): string {
  if (state.to?.id === AIRPORT_ID && state.from?.id !== AIRPORT_ID && state.depTime) {
    return collectDate(state.date, state.depTime, state.destUS, driveToAirport(state));
  }
  return state.date;
}
