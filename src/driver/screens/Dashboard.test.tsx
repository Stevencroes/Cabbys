import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { todayInAruba, addDays, arubaInstant } from "../../lib/datetime";
import { ShiftContext, type Shift } from "../shift";

const state: {
  assigned: unknown[]; completed: unknown[]; cancelled: unknown[]; open: unknown[];
  error: string | null; completedError: string | null; openError: string | null;
} = { assigned: [], completed: [], cancelled: [], open: [], error: null, completedError: null, openError: null };
const navigate = vi.fn();

vi.mock("../lib/driver", async (orig) => ({
  ...(await orig<typeof import("../lib/driver")>()),
  loadAssigned: () => Promise.resolve({ jobs: state.assigned, error: state.error }),
  loadCompleted: () => Promise.resolve({ jobs: state.completed, error: state.completedError }),
  loadCancelled: () => Promise.resolve({ jobs: state.cancelled, error: null }),
  loadOpen: () => Promise.resolve({ jobs: state.open, error: state.openError }),
}));
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

import Dashboard from "./Dashboard";

const driver = {
  id: "d1", fullName: "Marisol Croes", email: "m@example.com", phone: null, vehicle: null, plate: "T-1",
  make: null, model: null, colour: null, year: null, seats: null, bags: null, photoUrl: null,
  status: "approved" as const, rating: 4.9, tripsCount: 12, isOnline: true, vehicleClass: "sedan" as const,
};

const MIN = 60_000;
/** an assigned job `mins` from now (now is pinned to noon, below) */
const job = (id: string, mins: number, over: Record<string, unknown> = {}) => ({
  id, status: "driver_assigned", scheduledAt: new Date(Date.now() + mins * MIN).toISOString(),
  pickup: "Queen Beatrix International Airport", dropoff: "Bucuti & Tara Beach Resort",
  vehicle: "The Scout", vehicleClass: "sedan", passengers: 2, luggage: 2, childSeats: 0,
  fareAwg: 89.5, payoutUsd: 38, bookingRef: `CB-${id}`,
  contactName: "Amelia Ross", contactPhone: "+1 305 555 0142", flightNumber: null,
  pickupLat: null, pickupLng: null, pickupNote: null, bookingNotes: null, arrivedAt: null, startedAt: null,
  ...over,
});
const open = (id: string, cls: string, pay: number) => ({
  id, status: "confirmed", scheduledAt: new Date(Date.now() + 120 * MIN).toISOString(),
  pickup: "Hilton Aruba", dropoff: "Queen Beatrix International Airport", vehicle: "The Scout",
  vehicleClass: cls, passengers: 2, luggage: 1, childSeats: 0, fareAwg: 100, payoutUsd: pay, bookingRef: id,
});

const toggle = vi.fn();
function renderHome(shift: Partial<Shift> = {}) {
  const value: Shift = {
    online: true, toggle, vehicleClass: "sedan", attention: { car: [], docs: [] }, openCount: null, ...shift,
  };
  return render(
    <MemoryRouter initialEntries={["/drive"]}>
      <ShiftContext.Provider value={value}><Dashboard driver={driver} /></ShiftContext.Provider>
    </MemoryRouter>,
  );
}

// Noon in Aruba, today. "Two hours from now" and "two hours ago" are both
// today at noon, and at 00:30 one of them is not — a test that passes
// twenty-two hours a day teaches you to re-run it instead of read it.
// Only Date is faked, so the loaders still resolve.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(arubaInstant(todayInAruba(), "12:00")));
});
afterEach(() => { vi.useRealTimers(); });

beforeEach(() => {
  state.assigned = []; state.completed = []; state.cancelled = []; state.open = [];
  state.error = null; state.completedError = null; state.openError = null;
  navigate.mockClear();
  toggle.mockClear();
});

describe("Home — the shift", () => {
  // A driver between rides wants one answer before any other: what's next
  // — and then to act on it without opening a second screen.
  it("leads with the next job, its countdown and pay, and the actions on it", async () => {
    state.assigned = [job("n", 135)];
    renderHome();
    const up = await screen.findByRole("region", { name: /up next/i });
    expect(up).toHaveTextContent(/in 2h 1[45]m/);
    expect(up).toHaveTextContent("Queen Beatrix International Airport");
    expect(up).toHaveTextContent("$38");
    expect(within(up).getByRole("link", { name: /navigate/i }).getAttribute("href"))
      .toBe(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent("Queen Beatrix International Airport")}`);
    expect(within(up).getByRole("link", { name: /call amelia ross/i })).toHaveAttribute("href", "tel:+13055550142");
    expect(within(up).getByRole("link", { name: /whatsapp amelia ross/i }).getAttribute("href")).toBe("https://wa.me/13055550142");
    fireEvent.click(within(up).getByRole("button", { name: /details/i }));
    expect(navigate).toHaveBeenCalledWith("/drive/ride/n");
  });

  // Nothing drawn that would do nothing: no number, no Call.
  it("offers Call and WhatsApp only when the ride carries a guest number", async () => {
    state.assigned = [job("n", 60, { contactPhone: null })];
    renderHome();
    const up = await screen.findByRole("region", { name: /up next/i });
    expect(within(up).queryByRole("link", { name: /call/i })).toBeNull();
    expect(within(up).queryByRole("link", { name: /whatsapp/i })).toBeNull();
    expect(within(up).getByRole("link", { name: /navigate/i })).toBeInTheDocument();
  });

  it("leads with the job in flight, aimed at the drop-off once the guest is aboard", async () => {
    state.assigned = [job("a", 60), job("r", -20, { status: "in_progress" })];
    renderHome();
    const up = await screen.findByRole("region", { name: /aboard/i });
    expect(within(up).getByRole("link", { name: /navigate/i }).getAttribute("href"))
      .toContain(encodeURIComponent("Bucuti & Tara Beach Resort"));
  });

  it("says a job is running late rather than skipping past it", async () => {
    state.assigned = [{ ...job("late", 0), scheduledAt: arubaInstant(todayInAruba(), "00:00") }, job("n", 60)];
    renderHome();
    expect(await screen.findByRole("region", { name: /running late/i })).toBeInTheDocument();
  });

  it("says when nothing is booked ahead, and offers the pool", async () => {
    renderHome();
    expect(await screen.findByText(/nothing booked ahead/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /open the pool/i })[0]);
    expect(navigate).toHaveBeenCalledWith("/drive/pool");
  });

  it("does not call an unreadable schedule an empty one", async () => {
    state.error = "permission denied for table rides";
    renderHome();
    expect(await screen.findByText(/can't read your schedule/i)).toBeInTheDocument();
    expect(screen.getByText(/permission denied for table rides/)).toBeInTheDocument();
    expect(screen.queryByText(/nothing booked ahead/i)).toBeNull();
    expect(screen.queryByRole("region", { name: /^today$/i })).toBeNull();
  });

  // A 6am airport run called off last night is the most expensive thing
  // this screen can fail to mention.
  it("says out loud when a ride still ahead has been cancelled", async () => {
    state.cancelled = [{ ...job("x", 24 * 60), status: "cancelled" }];
    renderHome();
    const needs = await screen.findByRole("region", { name: /needs you/i });
    expect(needs).toHaveTextContent(/a ride was cancelled/i);
    expect(needs).toHaveTextContent(/don't drive to it/i);
  });

  it("lists what Cabby's is still waiting on, with the way to fix it", async () => {
    renderHome({ attention: { car: ["your plate"], docs: [] } });
    const needs = await screen.findByRole("region", { name: /needs you/i });
    expect(needs).toHaveTextContent(/your guests can't spot you/i);
    expect(needs).toHaveTextContent(/your plate/);
    fireEvent.click(within(needs).getByRole("button", { name: /fix it/i }));
    expect(navigate).toHaveBeenCalledWith("/drive/profile");
  });

  it("draws no 'needs you' at all when nothing does", async () => {
    state.assigned = [job("n", 60)];
    renderHome();
    await screen.findByRole("region", { name: /up next/i });
    expect(screen.queryByRole("region", { name: /needs you/i })).toBeNull();
  });

  // What today pays, split the way a driver counts it.
  it("sums today: earned so far, and still to drive", async () => {
    state.assigned = [job("n", 30, { payoutUsd: 40 })];
    state.completed = [{
      ...job("d", -120, { payoutUsd: 50 }), status: "completed",
      completedAt: new Date(Date.now() - 80 * MIN).toISOString(),
    }];
    renderHome();
    const today = await screen.findByRole("region", { name: /^today$/i });
    await waitFor(() => expect(today).toHaveTextContent(/Today pays\$90/));
    expect(today).toHaveTextContent(/Earned\$50/);
    expect(today).toHaveTextContent(/To drive\$40/);
  });

  // A failed read of the finished rides is not a $0 day.
  it("does not call unreadable finished rides a day that earned nothing", async () => {
    state.assigned = [job("n", 30, { payoutUsd: 40 })];
    state.completedError = "permission denied for table rides";
    renderHome();
    const today = await screen.findByRole("region", { name: /^today$/i });
    expect(today).toHaveTextContent(/Earned—/);
    expect(today).not.toHaveTextContent(/Earned\$0/);
    expect(await screen.findByRole("region", { name: /needs you/i })).toHaveTextContent(/part of today didn't load/i);
  });

  // Only what this car can take — the pool screen's own rule.
  it("counts the open rides this car can take, and opens the pool", async () => {
    state.open = [open("o1", "sedan", 37), open("o2", "sedan", 68), open("o3", "sprinter", 110)];
    renderHome();
    const pool = await screen.findByRole("region", { name: /open rides/i });
    await waitFor(() => expect(pool).toHaveTextContent(/2open rides for your car/));
    expect(pool).toHaveTextContent(/best pays \$68/);
    expect(pool).not.toHaveTextContent("$110");
    fireEvent.click(within(pool).getByRole("button", { name: /open the pool/i }));
    expect(navigate).toHaveBeenCalledWith("/drive/pool");
  });

  it("does not call an unreadable pool an empty one", async () => {
    state.openError = "permission denied for view open_rides";
    renderHome();
    const pool = await screen.findByRole("region", { name: /open rides/i });
    await waitFor(() => expect(pool).toHaveTextContent(/couldn't check the pool/i));
    expect(pool).not.toHaveTextContent(/no open rides/i);
  });

  // Offline, the way into the pool is the way online: claim_ride refuses
  // an offline driver, so Accept would be a control the database refuses.
  it("offline, says what it costs and offers the one way back on", async () => {
    state.open = [open("o1", "sedan", 37)];
    renderHome({ online: false });
    expect(await screen.findByText(/you're offline/i)).toBeInTheDocument();
    const pool = screen.getByRole("region", { name: /open rides/i });
    fireEvent.click(within(pool).getByRole("button", { name: /go online to take one/i }));
    expect(toggle).toHaveBeenCalled();
  });

  it("says a car type not yet set is why no rides show", async () => {
    state.open = [open("o1", "sedan", 37)];
    renderHome({ vehicleClass: null });
    const pool = await screen.findByRole("region", { name: /open rides/i });
    expect(pool).toHaveTextContent(/car type isn't set yet/i);
  });

  it("walks into the week from the days ahead", async () => {
    const tomorrow = addDays(todayInAruba(), 1);
    state.assigned = [job("t", 0, { scheduledAt: arubaInstant(tomorrow, "10:00") })];
    renderHome();
    const ahead = await screen.findByRole("region", { name: /coming up/i });
    fireEvent.click(within(ahead).getByRole("button", { name: /tomorrow/i }));
    expect(navigate).toHaveBeenCalledWith(`/drive/week?day=${tomorrow}&view=day`);
  });
});
