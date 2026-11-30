import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";

// lag = how many of the first reads come back before the write lands,
// which is the race a handback loses against open_rides.
const state: { open: unknown[]; error: string | null; claim: unknown; lag: number } =
  { open: [], error: null, claim: { ok: true, rideId: "r1" }, lag: 0 };
const navigate = vi.fn();
let loadCalls = 0;

vi.mock("../lib/driver", async (orig) => ({
  ...(await orig<typeof import("../lib/driver")>()),
  loadOpen: () => {
    loadCalls++;
    const late = loadCalls <= state.lag;
    return Promise.resolve({ jobs: late ? [] : state.open, error: state.error });
  },
  claimRide: () => Promise.resolve(state.claim),
}));
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

import Pool from "./Pool";
import { ShiftContext, type Shift } from "../shift";

/** The shift the shell would provide: online, matched on a sedan. */
let shift: Shift = { online: true, toggle: vi.fn(), vehicleClass: "sedan", attention: { car: [], docs: [] }, openCount: null };

const job = (id: string, pickup = "Queen Beatrix International Airport") => ({
  id, status: "confirmed", scheduledAt: "2026-09-01T18:35:00.000Z",
  pickup, dropoff: "The Ritz-Carlton Aruba", vehicle: "The Scout",
  passengers: 3, luggage: 2, childSeats: 0,
  // ƒ89.50 is what the guest pays; the driver's cut of it is $37.50
  fareAwg: 89.5, payoutUsd: (89.5 / 1.79) * 0.75, bookingRef: "CB-1",
});

const renderPool = (handedBack?: string) => render(
  <MemoryRouter initialEntries={[
    handedBack ? { pathname: "/drive/pool", state: { released: handedBack } } : "/drive/pool",
  ]}><ShiftContext.Provider value={shift}><Pool /></ShiftContext.Provider></MemoryRouter>,
);

beforeEach(() => {
  shift = { online: true, toggle: vi.fn(), vehicleClass: "sedan", attention: { car: [], docs: [] }, openCount: null };
  state.open = [job("r1")];
  state.error = null;
  state.claim = { ok: true, rideId: "r1" };
  state.lag = 0;
  navigate.mockClear();
  loadCalls = 0;
});

describe("Open pool", () => {
  // The pool leads with money, and it must be the DRIVER's money. This
  // used to print fare_total — the guest's fare, in florin — under a
  // dollar sign, so a ƒ89.50 job advertised itself as "$90" against a real
  // payout of $37.50. Two errors compounding: wrong currency, wrong party.
  it("leads with what the driver is paid, not what the guest pays", async () => {
    renderPool();
    expect(await screen.findByText(/Queen Beatrix International Airport/)).toBeInTheDocument();
    expect(screen.getByText("$38")).toBeInTheDocument();
    expect(screen.queryByText("$90")).toBeNull();
    expect(screen.queryByText("$89")).toBeNull();
    // the view withholds these; the card must not invent a place for them
    expect(screen.queryByText(/contact/i)).toBeNull();
    expect(screen.getByText(/no guest names or numbers shown until a job is yours/i)).toBeInTheDocument();
  });

  // Showing the right number is half of it; a bare "$38" beside a route
  // is still a number a driver has to guess the owner of. The label and
  // the guest's total under it are what make it unmistakable.
  // The owner: a driver sees what they're paid — never the guest's fare,
  // never Cabby's 25%.
  it("shows only the driver's pay — no guest fare, no commission", async () => {
    renderPool();
    expect(await screen.findByText("You earn")).toBeInTheDocument();
    expect(screen.getByText("$38")).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/guest pays|guest's fare|25%|commission/i);
  });

  // The owner: offline means not taking work, from the pool as well.
  it("offers no Accept while offline, and one way back on", async () => {
    shift = { ...shift, online: false, toggle: vi.fn() };
    renderPool();
    expect(await screen.findByText(/you're offline/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^accept$/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /go online/i }));
    expect(shift.toggle).toHaveBeenCalledOnce();
  });

  // The owner: a ride for a certain car only reaches drivers with that car.
  it("lists only rides this driver's car can serve", async () => {
    state.open = [
      { ...job("r1"), vehicleClass: "sedan" },
      { ...job("r2", "Eagle Beach"), vehicleClass: "sprinter" },
      { ...job("r3", "Palm Beach"), vehicleClass: null },
    ];
    renderPool();
    await screen.findAllByRole("button", { name: /^accept$/i });
    expect(screen.getAllByRole("button", { name: /^accept$/i })).toHaveLength(2);
    expect(screen.queryByText(/eagle beach/i)).toBeNull();
  });

  it("says why the pool is empty when the car type isn't set", async () => {
    shift = { ...shift, vehicleClass: null };
    state.open = [{ ...job("r1"), vehicleClass: "sedan" }];
    renderPool();
    expect(await screen.findByText(/your car type isn't set yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^accept$/i })).toBeNull();
  });

  it("explains an offline or wrong-car refusal in words", async () => {
    state.open = [job("r1")];
    state.claim = { ok: false, error: "wrong_vehicle" };
    renderPool();
    fireEvent.click(await screen.findByRole("button", { name: /^accept$/i }));
    expect(await screen.findByText(/needs a different car/i)).toBeInTheDocument();
  });

  it("opens the live screen when the job is about to happen", async () => {
    state.open = [{ ...job("r1"), scheduledAt: new Date(Date.now() + 20 * 60_000).toISOString() }];
    renderPool();
    fireEvent.click(await screen.findByRole("button", { name: /accept/i }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/drive/ride/r1"));
  });

  // Claiming Friday's job is scheduling, not dispatch — dropping the
  // driver onto "I'm on my way" three days early is just wrong.
  it("books a distant job into the schedule instead of opening it", async () => {
    state.open = [{ ...job("r1"), scheduledAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }];
    renderPool();
    fireEvent.click(await screen.findByRole("button", { name: /accept/i }));
    expect(await screen.findByText(/booked in/i)).toBeInTheDocument();
    expect(screen.getByText(/it's in your schedule/i)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalledWith(expect.stringContaining("/drive/ride/"));
  });

  it("losing the race retires the card quietly — no dialog, no alarm", async () => {
    state.claim = { ok: false, error: "already_taken" };
    renderPool();
    fireEvent.click(await screen.findByRole("button", { name: /accept/i }));

    // the card leaves and the list resyncs, but nothing is raised at the driver
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await waitFor(() => expect(loadCalls).toBeGreaterThan(1), { timeout: 2000 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("says so plainly when the pool is empty", async () => {
    state.open = [];
    renderPool();
    expect(await screen.findByText(/pool's empty/i)).toBeInTheDocument();
  });

  it("waits for a ride handed back before calling the pool empty", async () => {
    // Handing a ride back and landing on an empty pool is what makes a
    // driver hand it back twice. The row is there; the read was early.
    state.open = [job("r9")];
    state.lag = 1;
    renderPool("r9");
    expect(await screen.findByText(/the ritz-carlton aruba/i)).toBeInTheDocument();
    expect(screen.queryByText(/pool's empty/i)).toBeNull();
    expect(loadCalls).toBe(2);
  });

  it("reads once when no ride is owed", async () => {
    // The wait is the handback's to pay, not every driver's on every load.
    state.open = [job("r1")];
    state.lag = 1;
    renderPool();
    expect(await screen.findByText(/pool's empty/i)).toBeInTheDocument();
    expect(loadCalls).toBe(1);
  });

  it("stops waiting and shows the pool as it really is", async () => {
    // A ride that never returns is a fact — an admin may have reassigned
    // it in that second — not something to hide behind a spinner.
    state.open = [];
    state.lag = 9;
    renderPool("r9");
    // three reads, two half-second waits — past findByText's default
    expect(await screen.findByText(/pool's empty/i, undefined, { timeout: 2500 })).toBeInTheDocument();
    expect(loadCalls).toBe(3);
  });

  it("does not call a broken pool an empty one", async () => {
    state.open = [];
    state.error = "permission denied for view open_rides";
    renderPool();
    // the distinction is the whole point: one is normal, the other is a
    // setup problem the driver would otherwise wait out forever
    expect(await screen.findByText(/can't reach the pool/i)).toBeInTheDocument();
    expect(screen.queryByText(/pool's empty/i)).toBeNull();
    expect(screen.getByText(/permission denied for view open_rides/)).toBeInTheDocument();
  });

  // The pool is a snapshot. A driver comparing cards had no way to tell
  // how old the list was, or to ask for a fresher one without leaving.
  it("says when the list was read, and reads it again on request", async () => {
    renderPool();
    expect(await screen.findByText(/^Checked at /)).toBeInTheDocument();
    const before = loadCalls;
    state.open = [job("r1"), job("r2", "Arikok National Park")];
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    expect(await screen.findByText("Arikok National Park")).toBeInTheDocument();
    expect(loadCalls).toBe(before + 1);
  });

  it("offers a second look at an empty pool", async () => {
    state.open = [];
    renderPool();
    expect(await screen.findByText(/pool's empty/i)).toBeInTheDocument();
    state.open = [job("r9", "Arikok National Park")];
    fireEvent.click(screen.getByRole("button", { name: /check again/i }));
    expect(await screen.findByText("Arikok National Park")).toBeInTheDocument();
  });
});
