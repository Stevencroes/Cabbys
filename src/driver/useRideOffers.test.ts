import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const state: { open: unknown[]; error: string | null; permission: string } = { open: [], error: null, permission: "default" };
let polls = 0;

vi.mock("./lib/driver", async (orig) => ({
  ...(await orig<typeof import("./lib/driver")>()),
  loadOpen: () => { polls++; return Promise.resolve({ jobs: state.error ? [] : state.open, error: state.error }); },
  claimRide: () => Promise.resolve({ ok: true, rideId: "r1" }),
}));

vi.mock("./lib/notify", () => ({ alertPermission: () => state.permission }));

import { useRideOffers } from "./useRideOffers";

const job = (id: string) => ({
  id, status: "confirmed", scheduledAt: "2026-09-01T18:35:00.000Z",
  pickup: "Queen Beatrix International Airport", dropoff: "Eagle Beach",
  vehicle: "The Scout", passengers: 2, luggage: 1, childSeats: 0,
  fareAwg: 89.5, payoutUsd: 37.5, bookingRef: "CB-1",
});

/** jsdom reports "visible" and offers no way to set it — stand in for it. */
function setVisibility(value: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => { state.open = []; state.error = null; state.permission = "default"; polls = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); setVisibility("visible"); });

describe("Watching the pool", () => {
  it("adopts the backlog silently — opening the app never chimes at a queue", async () => {
    state.open = [job("old")];
    const { result } = renderHook(() => useRideOffers(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.offer).toBeNull();

    // one that arrives AFTER the watch started is an interruption
    state.open = [job("old"), job("new")];
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
    expect(result.current.offer?.id).toBe("new");
  });

  it("does not ask at all while the driver is offline", async () => {
    renderHook(() => useRideOffers(false));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(polls).toBe(0);
  });

  // A phone in a mount for a ten-hour shift asked three thousand times,
  // most of them with the screen off. An offer is an interruption, and
  // there is nobody behind another app to interrupt.
  it("stands down once the portal has been out of sight for a while", async () => {
    renderHook(() => useRideOffers(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const atStart = polls;

    act(() => setVisibility("hidden"));
    // inside the grace period it keeps watching — switching to Maps
    // mid-job must not drop the watch
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(polls).toBeGreaterThan(atStart);

    const beforeSleep = polls;
    await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
    const asleep = polls;
    expect(asleep).toBeGreaterThan(beforeSleep);   // it polled its way there
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    expect(polls).toBe(asleep);                    // and then stopped
  });

  it("catches up the moment someone looks at it again", async () => {
    renderHook(() => useRideOffers(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => setVisibility("hidden"));
    await act(async () => { await vi.advanceTimersByTimeAsync(400_000); });
    const asleep = polls;

    act(() => setVisibility("visible"));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(polls).toBeGreaterThan(asleep);
  });

  // The pool tab's badge. Unknown is not zero: offline, before the first
  // look, and after a failed read, there is no count to show.
  it("counts the open rides that fit the car, and only when it knows", async () => {
    state.open = [job("a"), { ...job("b"), vehicleClass: "sprinter" }, { ...job("c"), vehicleClass: "sedan" }];
    const { result, rerender } = renderHook(({ on }) => useRideOffers(on, "sedan"), { initialProps: { on: true } });
    expect(result.current.openCount).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.openCount).toBe(2); // the Sprinter booking is not this car's

    state.error = "network request failed";
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
    expect(result.current.openCount).toBeNull();

    rerender({ on: false });
    expect(result.current.openCount).toBeNull();
  });

  // Opened from a tapped notification (/drive?offer=<id>): the one ride
  // the driver came for goes up, even though the first look adopts the
  // backlog silently.
  it("puts up the ride the portal was opened for", async () => {
    state.open = [job("old"), job("wanted")];
    const { result } = renderHook(() => useRideOffers(true, null, "wanted"));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.offer?.id).toBe("wanted");
  });

  it("puts up nothing when the ride it was opened for has gone", async () => {
    state.open = [job("old")];
    const { result } = renderHook(() => useRideOffers(true, null, "taken"));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.offer).toBeNull();
  });

  // Tapped while the portal is alive: the lapsed offer comes back up.
  it("reopens a lapsed offer from its notification", async () => {
    const { result } = renderHook(() => useRideOffers(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    state.open = [job("new")];
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
    act(() => result.current.dismiss());
    expect(result.current.offer).toBeNull();
    expect(result.current.missed?.id).toBe("new");

    act(() => result.current.reopen("new"));
    expect(result.current.offer?.id).toBe("new");
    expect(result.current.missed).toBeNull();
    // and a ride the pool no longer holds stays down
    act(() => result.current.dismiss());
    act(() => result.current.reopen("gone"));
    expect(result.current.offer).toBeNull();
  });

  // With notifications allowed there IS someone behind another app to
  // reach, so the watch keeps going for longer — and still stops.
  it("keeps watching longer in the background once notifications can reach the driver", async () => {
    state.permission = "granted";
    renderHook(() => useRideOffers(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    act(() => setVisibility("hidden"));
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    const fiveMinutesIn = polls;
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(polls).toBeGreaterThan(fiveMinutesIn); // past the plain two minutes
    await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
    const asleep = polls;
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    expect(polls).toBe(asleep);
  });
});
