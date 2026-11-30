import { render, screen, act, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let ringing = 0;
let stopped = 0;
vi.mock("./lib/chime", () => ({
  startRinging: () => { ringing++; return () => { stopped++; }; },
}));

import RideOffer, { OFFER_SECONDS } from "./RideOffer";

const job = {
  id: "o1", status: "confirmed", scheduledAt: "2026-09-01T14:18:00.000Z",
  pickup: "Queen Beatrix International Airport", dropoff: "Bucuti & Tara Beach Resort",
  vehicle: "The Scout", vehicleClass: "sedan", passengers: 2, luggage: 1, childSeats: 1,
  fareAwg: 100, payoutUsd: 41.6, bookingRef: "CB-1",
};

beforeEach(() => { ringing = 0; stopped = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("The ride offer", () => {
  it("names the one figure as the driver's pay", () => {
    render(<RideOffer job={job} onAccept={() => {}} onDismiss={() => {}} />);
    expect(screen.getByRole("dialog", { name: /new ride/i })).toHaveAccessibleDescription(/you earn \$42/i);
  });

  // It rings from the moment it lands until it is answered.
  it("rings until the driver answers, then stops", () => {
    const { rerender } = render(<RideOffer job={job} onAccept={() => {}} onDismiss={() => {}} />);
    expect(ringing).toBe(1);
    rerender(<RideOffer job={job} onAccept={() => {}} onDismiss={() => {}} busy />);
    expect(stopped).toBe(1);
  });

  it("stops ringing when it goes away", () => {
    const { unmount } = render(<RideOffer job={job} onAccept={() => {}} onDismiss={() => {}} />);
    unmount();
    expect(stopped).toBe(1);
  });

  // Focus moves into the offer, so it is announced and the next Tab is
  // Accept — onto the sheet, so no ring is drawn before anyone has acted.
  it("takes focus when it arrives, with Accept the first stop inside it", () => {
    render(<RideOffer job={job} onAccept={() => {}} onDismiss={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(within(dialog).getAllByRole("button")[0]).toHaveTextContent("Accept");
  });

  it("lapses back to the pool when its time runs out", () => {
    const onDismiss = vi.fn();
    render(<RideOffer job={job} onAccept={() => {}} onDismiss={onDismiss} />);
    act(() => { vi.advanceTimersByTime(OFFER_SECONDS * 1000 + 300); });
    expect(onDismiss).toHaveBeenCalled();
  });

  // claim_ride refused it (offline, wrong car, not approved) — the same
  // tap would be refused again, so there is no Accept to tap.
  it("offers no Accept after a refusal, only the reason and a way out", () => {
    render(<RideOffer job={job} onAccept={() => {}} onDismiss={() => {}} refused="You're offline. Go online to take rides." />);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(/you're offline/i);
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });
});
