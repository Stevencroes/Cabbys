import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { driverPayoutUsd, usdToAwg } from "../../lib/quote";
import { arubaInstant } from "../../lib/datetime";

const state: {
  rides: { scheduledAt: string }[]; gone: { scheduledAt: string }[];
  error: string | null; goneError: string | null;
} = { rides: [], gone: [], error: null, goneError: null };
/** every range asked for, as [from, to] */
const asked: [string, string][] = [];
const navigate = vi.fn();

const within_ = (r: { scheduledAt: string }, from: string, to: string) => r.scheduledAt >= from && r.scheduledAt < to;
vi.mock("../lib/driver", async (orig) => ({
  ...(await orig<typeof import("../lib/driver")>()),
  loadCompletedRange: (_id: string, from: string, to: string) => {
    asked.push([from, to]);
    if (state.error) return Promise.resolve({ jobs: [], error: state.error });
    return Promise.resolve({ jobs: state.rides.filter((r) => within_(r, from, to)), error: null });
  },
  loadCancelledRange: (_id: string, from: string, to: string) => {
    if (state.goneError) return Promise.resolve({ jobs: [], error: state.goneError });
    return Promise.resolve({ jobs: state.gone.filter((r) => within_(r, from, to)), error: null });
  },
}));
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

import History from "./History";

const driver = {
  id: "d1", fullName: "Ana Croes", email: "ana@example.com", phone: null, vehicle: null, plate: null, make: null, model: null, colour: null, year: null,
    seats: null, bags: null, photoUrl: null,
  status: "approved" as const, rating: 4.9, tripsCount: 210, isOnline: false, vehicleClass: "sedan" as const,
};

const ride = (id: string, isoDay: string, retailUsd: number, to: string, status = "completed") => {
  const awg = usdToAwg(retailUsd);
  return {
    id, status,
    scheduledAt: arubaInstant(isoDay, "10:00"), completedAt: arubaInstant(isoDay, "10:40"),
    pickup: "Queen Beatrix International Airport", dropoff: to,
    vehicle: "The Scout", passengers: 2, luggage: 1, childSeats: 0,
    fareAwg: awg, payoutUsd: driverPayoutUsd(awg), bookingRef: `CBY-${id}`,
    contactName: "Amelia Ross", contactPhone: null, flightNumber: null,
    pickupLat: null, pickupLng: null, pickupNote: null,
  };
};

const renderHistory = (at = "/drive/history") =>
  render(<MemoryRouter initialEntries={[at]}><History driver={driver} /></MemoryRouter>);

beforeEach(() => {
  // the 20th of August in Aruba; only Date is faked, so loaders resolve
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(arubaInstant("2026-08-20", "12:00")));
  state.rides = [
    ride("a", "2026-08-14", 100, "Arikok National Park"),   // $75 to the driver
    ride("b", "2026-08-03", 60, "Eagle Beach"),             // $45
    ride("c", "2026-07-28", 40, "Palm Beach"),              // $30
  ];
  state.gone = [ride("x", "2026-08-10", 80, "Baby Beach", "cancelled")];
  state.error = null;
  state.goneError = null;
  asked.length = 0;
  navigate.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { vi.useRealTimers(); });

describe("History, a month at a time", () => {
  // One range read per month — never the ever-growing "show earlier"
  // list, which re-read everything already on screen with every tap.
  it("opens on this month and reads exactly that month, on Aruba's clock", async () => {
    renderHistory();
    expect(await screen.findByText("August 2026")).toBeInTheDocument();
    expect(asked).toEqual([["2026-08-01T04:00:00.000Z", "2026-09-01T04:00:00.000Z"]]);
    expect(screen.queryByText(/Palm Beach/)).toBeNull(); // July's
  });

  // A dispute is about a month: its rides, and what they paid the driver.
  it("sums the month — rides, the driver's pay and the average — without the called-off one", async () => {
    renderHistory();
    const sum = await screen.findByRole("complementary", { name: /august at a glance/i });
    await waitFor(() => expect(sum.querySelector(".drv-msum")?.textContent).toMatch(/Rides2/));
    expect(sum.querySelector(".drv-msum")?.textContent).toMatch(/You earned\$120/);
    expect(sum.querySelector(".drv-msum")?.textContent).toMatch(/Per ride\$60/);
  });

  it("groups the rides by day, newest first, each day with its own count and pay", async () => {
    renderHistory();
    const days = await screen.findAllByRole("heading", { level: 2 });
    const text = days.map((h) => h.textContent ?? "");
    const fri = text.findIndex((t) => /^14Friday/.test(t));
    const mon = text.findIndex((t) => /^3Monday/.test(t));
    expect(fri).toBeGreaterThanOrEqual(0);
    expect(mon).toBeGreaterThan(fri);
    expect(text[fri]).toMatch(/1 ride · \$75/);
  });

  // The record of what was called off is part of the argument — shown on
  // its day, quietly, and never in a total.
  it("keeps a called-off ride on its day, marked, and out of the money", async () => {
    renderHistory();
    const row = await screen.findByRole("button", { name: /Baby Beach/ });
    expect(row).toHaveClass("off");
    expect(row).toHaveTextContent(/called off/i);
    const day = screen.getAllByRole("heading", { level: 2 }).find((h) => /^10Monday/.test(h.textContent ?? ""))!;
    expect(day.textContent).toMatch(/0 rides · \$0/);
  });

  it("walks back a month, and keeps the month in the address", async () => {
    renderHistory();
    await screen.findByText("August 2026");
    fireEvent.click(screen.getByRole("button", { name: /previous month/i }));
    expect(await screen.findByText("July 2026")).toBeInTheDocument();
    expect(await screen.findByText(/Palm Beach/)).toBeInTheDocument();
    expect(asked[asked.length - 1]).toEqual(["2026-07-01T04:00:00.000Z", "2026-08-01T04:00:00.000Z"]);
    fireEvent.click(screen.getByRole("button", { name: /back to this month/i }));
    expect(await screen.findByText("August 2026")).toBeInTheDocument();
  });

  it("opens on the month in the address, and never on one that hasn't happened", async () => {
    const { unmount } = renderHistory("/drive/history?month=2026-07");
    expect(await screen.findByText("July 2026")).toBeInTheDocument();
    unmount();
    renderHistory("/drive/history?month=2027-01");
    expect(await screen.findByText("August 2026")).toBeInTheDocument();
    // and at this month there is no way forward to walk
    expect(screen.queryByRole("button", { name: /next month/i })).toBeNull();
  });

  // "Tuesday the 17th" is one tap, not a scroll.
  it("jumps to a day from the month's calendar", async () => {
    renderHistory();
    const grid = await screen.findByRole("group", { name: /jump to a day/i });
    const fri = await within(grid).findByRole("button", { name: /^Fri 14: 1 ride$/ });
    // a day with no rides is a date, not a control
    expect(within(grid).queryByRole("button", { name: /^Sat 15/ })).toBeNull();
    fireEvent.click(fri);
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^14Friday/));
  });

  // They arrive knowing a place, not a date — "that Arikok run".
  it("finds a ride by where it went", async () => {
    renderHistory();
    await screen.findByText(/Arikok National Park/);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "arikok" } });
    expect(screen.getByText(/Arikok National Park/)).toBeInTheDocument();
    expect(screen.queryByText(/Eagle Beach/)).toBeNull();
  });

  // A full month and a missed search are different facts — and the run
  // is often a month further back than the driver thinks.
  it("does not call a missed search an empty month, and offers the month before", async () => {
    renderHistory();
    await screen.findByText(/Arikok National Park/);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "palm" } });
    expect(screen.getByText(/nothing in august matches/i)).toBeInTheDocument();
    expect(screen.queryByText(/no rides in august/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /look in july/i }));
    // the words are kept, so July opens already narrowed to them
    expect(await screen.findByText(/Palm Beach/)).toBeInTheDocument();
  });

  it("opens the ride behind a row", async () => {
    renderHistory();
    fireEvent.click(await screen.findByRole("button", { name: /Arikok National Park/ }));
    expect(navigate).toHaveBeenCalledWith("/drive/ride/a");
  });

  it("says where the month ends", async () => {
    renderHistory();
    expect(await screen.findByText(/that's every ride booked for august/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /show earlier/i })).toBeNull();
  });

  it("says an empty month is empty", async () => {
    state.rides = [];
    state.gone = [];
    renderHistory();
    expect(await screen.findByText(/no rides in august/i)).toBeInTheDocument();
  });

  // A ride called off for a date still ahead is on the roster, not in
  // the record of the past.
  it("leaves a ride cancelled for a date still ahead to the roster", async () => {
    state.gone = [ride("y", "2026-08-25", 80, "Mangel Halto", "cancelled")];
    renderHistory();
    await screen.findByText(/Arikok National Park/);
    expect(screen.queryByText(/Mangel Halto/)).toBeNull();
  });

  // History is opened to settle a dispute. "No rides" over a read that
  // failed is the sentence that starts the argument.
  it("does not call a failed read an empty month", async () => {
    state.error = "network request failed";
    renderHistory();
    expect(await screen.findByText(/can't read your rides for august/i)).toBeInTheDocument();
    expect(screen.queryByText(/no rides in august/i)).toBeNull();
    expect(document.querySelector(".drv-msum")).toBeNull();
    state.error = null;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(/Arikok National Park/)).toBeInTheDocument();
  });

  it("still shows the month when only the called-off rides failed, and says so", async () => {
    state.goneError = "permission denied";
    renderHistory();
    expect(await screen.findByText(/Arikok National Park/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/cancelled rides didn't load/i);
  });
});
