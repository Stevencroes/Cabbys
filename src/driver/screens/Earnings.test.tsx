import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";

const state: { completed: unknown[]; error: string | null } = { completed: [], error: null };

vi.mock("../lib/driver", async (orig) => ({
  ...(await orig<typeof import("../lib/driver")>()),
  loadCompleted: () => Promise.resolve({ jobs: state.error ? [] : state.completed, error: state.error }),
}));

import Earnings from "./Earnings";
import { driverPayoutUsd, usdToAwg } from "../../lib/quote";
import { todayInAruba } from "../../lib/datetime";

const driver = {
  id: "d1", fullName: "Ana Croes", email: "ana@example.com", phone: null, vehicle: null, plate: null, make: null, model: null, colour: null, year: null,
    seats: null, bags: null, photoUrl: null,
  status: "approved", isOnline: true, rating: 4.9, tripsCount: 210,
} as unknown as import("../lib/driver").DriverProfile;

/** A completed ride, priced the way a real one is: a florin fare on the row,
    the driver's dollar cut derived from it. */
const ride = (id: string, isoDay: string, hhmm: string, retailUsd: number, to = "Eagle Beach") => {
  const awg = usdToAwg(retailUsd);
  return {
    id, status: "completed",
    scheduledAt: `${isoDay}T${hhmm}:00.000Z`,
    completedAt: `${isoDay}T${hhmm}:00.000Z`,
    pickup: "Queen Beatrix International Airport", dropoff: to,
    vehicle: "Sedan", passengers: 2, luggage: 2, childSeats: 0,
    fareAwg: awg, payoutUsd: driverPayoutUsd(awg), bookingRef: "CB-" + id,
    contactName: null, contactPhone: null, flightNumber: null,
    pickupLat: null, pickupLng: null, pickupNote: null,
  };
};

/**
 * The fixtures are pinned to THIS week, whichever week the suite runs in.
 * A hard-coded date would pass until the calendar moved past it and then
 * fail for a reason that has nothing to do with earnings — the screen only
 * ever shows Monday to Sunday of the current Aruba week.
 *
 * 16:00Z is midday in Aruba (UTC−4), far enough from either midnight that
 * nothing slides into a neighbouring day.
 */
function thisWeek(offsetFromMonday: number): string {
  const today = todayInAruba();
  const noon = new Date(`${today}T12:00:00Z`);
  const dow = (noon.getUTCDay() + 6) % 7;
  const monday = noon.getTime() - dow * 86_400_000;
  return new Date(monday + offsetFromMonday * 86_400_000).toISOString().slice(0, 10);
}

beforeEach(() => {
  state.error = null;
  state.completed = [
    ride("a", thisWeek(0), "16:00", 48),                  // Monday
    ride("b", thisWeek(2), "14:00", 48),                  // Wednesday
    ride("c", thisWeek(2), "18:00", 75, "Baby Beach"),    // Wednesday
  ];
});

/**
 * `<div className="ev">${expr}</div>` puts the dollar sign and the digits in
 * two separate text nodes, so getByText("$128") never matches. Read the
 * element instead — which is also closer to what a driver sees.
 */
function mount() {
  const view = render(<MemoryRouter><Earnings driver={driver} /></MemoryRouter>);
  const text = (sel: string) => view.container.querySelector(sel)?.textContent?.trim() ?? "";
  return { ...view, total: () => text(".drv-etot .ev"), caption: () => text(".drv-etot .ed") };
}

describe("Earnings", () => {
  it("totals the driver's cut, never the guest's fare", async () => {
    const v = mount();
    // $48 + $48 + $75 of retail, 75% of each: 36 + 36 + 56.25 = $128.25
    await waitFor(() => expect(v.total()).toBe("$128"));
    // the guest pays $171 for the three, and the florin rows total ƒ306 —
    // neither number may ever reach a driver's screen as their earnings
    expect(v.total()).not.toBe("$171");
    expect(v.total()).not.toBe("$306");
  });

  /**
   * The reason the bars stopped being decoration. A week's total a driver
   * cannot take apart is a number they have to take on faith, and the
   * history screen exists mostly because this one could not answer
   * "which rides made that?".
   */
  it("opens a single day and shows the rides behind it", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    fireEvent.click(screen.getByRole("button", { name: /^Wednesday, \$92, 2 jobs$/ }));
    await waitFor(() => expect(v.total()).toBe("$92"));
    expect(v.caption()).toMatch(/2 jobs/);
    // both Wednesday rides are listed, Monday's is not
    expect(screen.getByText(/Baby Beach/)).toBeInTheDocument();
    expect(screen.getAllByText(/Eagle Beach/).length).toBe(1);
  });

  it("goes back to the week", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    fireEvent.click(screen.getByRole("button", { name: /^Monday, \$36, 1 jobs$/ }));
    await waitFor(() => expect(v.total()).toBe("$36"));
    fireEvent.click(screen.getByRole("button", { name: /whole week/i }));
    await waitFor(() => expect(v.total()).toBe("$128"));
  });

  it("labels every bar with its own money, so the chart is readable unseen", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    // a day with nothing on it still answers, rather than going silent
    expect(screen.getByRole("button", { name: /^Friday, \$0, 0 jobs$/ })).toBeInTheDocument();
  });

  /**
   * The screen used to promise "Next payout $340 · Monday". There is no
   * payouts table, no paid flag on a ride and no schedule agreed with the
   * client — and it summed the CURRENT week, which on a Wednesday is not
   * what Monday would pay even if the schedule were real. A driver told
   * the wrong payday once does not believe the next figure either.
   */
  it("does not invent a payday", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    expect(screen.queryByText(/next payout/i)).toBeNull();
    expect(screen.queryByText(/· Monday/)).toBeNull();
    // The block states what is known — the commission and the Mon–Sun
    // span — and names no day. The week's figure is the headline above
    // it, and printing it twice on one screen is not a second fact.
    expect(v.container.querySelector(".drv-payout .pk")?.textContent).toMatch(/Your payout/i);
    expect(screen.getByText(/confirms your payout schedule/i)).toBeInTheDocument();
    expect(v.container.querySelector(".drv-payout .pv")).toBeNull();
  });

  // The owner: a driver sees what they're paid — not the guest's fares,
  // not Cabby's 25%.
  it("states only the driver's earnings — no commission, no guest fares", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    expect(v.caption()).not.toMatch(/25%|cabby's/i);
    const text = v.container.textContent ?? "";
    expect(text).not.toMatch(/guest fares|commission|25%/i);
  });

  // §14 — three questions, and the screen used to answer only one of
  // them. A driver asking "what did the month come to" had to walk back
  // four weeks and add it up themselves.
  it("totals a whole month, not only a week", async () => {
    // Pinned to a mid-month Thursday. Run on the real clock this failed in
    // the first days of every month: on Thu 1 October the "earlier in the
    // month" ride on the 2nd fell inside THIS week (so the week read $111),
    // and this week's Monday fell in September (so the month could not
    // hold it). The premise — a ride this week and another earlier in the
    // same month — only exists once the month is a week old. Only Date is
    // faked, so waitFor's timers still run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-16T16:00:00Z"));
    try {
      // one ride in this week, one earlier in the same month
      const monthStart = `${todayInAruba().slice(0, 7)}-02`;
      state.completed = [ride("a", thisWeek(0), "16:00", 48), ride("z", monthStart, "16:00", 100)];
      const v = mount();
      await waitFor(() => expect(v.total()).toBe("$36"));   // the week alone

      fireEvent.click(screen.getByRole("button", { name: /^Month$/ }));
      // 75% of $48 + 75% of $100 = $36 + $75
      await waitFor(() => expect(v.total()).toBe("$111"));
      expect(v.caption()).toMatch(/whole month/i);
      expect(v.caption()).toMatch(/2 jobs/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("narrows to a single day without leaving the screen", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    fireEvent.click(screen.getByRole("button", { name: /^Today$/ }));
    // the fixtures are Monday and Wednesday; today is whatever it is, so
    // the only safe assertion is that the scope narrowed to one day
    await waitFor(() => expect(v.caption()).toMatch(/one day/i));
    // and a single day has nothing to chart
    expect(v.container.querySelector(".drv-chart")).toBeNull();
  });

  // The arithmetic a driver is doing in their head anyway. Derived from
  // the same two figures as the total, so the lines cannot disagree with
  // each other or with the headline.
  it("no longer breaks the figure into guest fares and Cabby's share", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    expect(v.container.querySelector(".drv-made")).toBeNull();
    expect(v.container.textContent).not.toContain("$171"); // the guest fares
  });

  // A busy month is forty rides, and this screen's job is to make a total
  // checkable rather than to be a second history — which exists, has
  // search and month bands, and is one tab away.
  it("caps the breakdown and says where the rest are", async () => {
    const month = todayInAruba().slice(0, 7);
    state.completed = Array.from({ length: 15 }, (_, i) =>
      ride(`r${i}`, `${month}-${String((i % 27) + 1).padStart(2, "0")}`, "16:00", 48));
    const v = mount();
    fireEvent.click(screen.getByRole("button", { name: /^Month$/ }));
    await waitFor(() => expect(v.caption()).toMatch(/15 jobs/));
    expect(v.container.querySelectorAll(".drv-breakdown .drv-hrow")).toHaveLength(12);
    expect(screen.getByText(/3 more in this month/i)).toBeInTheDocument();
  });

  // Forty rides all reading "12:00 PM · The Scout" tell a driver nothing
  // about which of them is which.
  it("dates the rows once the span is wider than a day", async () => {
    const v = mount();
    await waitFor(() => expect(v.total()).toBe("$128"));
    const first = v.container.querySelector(".drv-breakdown .hm")?.textContent ?? "";
    expect(first).toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+ \w+ ·/);
  });

  it("has nothing to reconcile when nothing is earned", async () => {
    state.completed = [];
    const v = mount();
    expect(await screen.findByText(/Nothing earned yet/i)).toBeInTheDocument();
    expect(v.total()).toBe("$0");
  });

  // The one screen whose whole job is to be believed. A read that failed
  // used to arrive here as an empty list and be printed as "Nothing
  // earned yet" over a week of completed work.
  it("says the trips could not be read, rather than that nothing was earned", async () => {
    state.error = "permission denied for table rides";
    const v = mount();
    expect(await screen.findByText(/Can't read your earnings/i)).toBeInTheDocument();
    expect(screen.getByText(/permission denied for table rides/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing earned yet/i)).toBeNull();
    // and no figure at all, rather than a $0 that reads as an answer
    expect(v.container.querySelector(".drv-etot")).toBeNull();
    state.error = null;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(v.total()).toBe("$128"));
  });
});
