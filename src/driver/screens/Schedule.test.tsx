import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { todayInAruba, weekDays, weekdayLong, addDays, arubaInstant } from "../../lib/datetime";

const state: {
  assigned: unknown[]; completed: unknown[]; cancelled: unknown[];
  error: string | null; completedError: string | null;
} = { assigned: [], completed: [], cancelled: [], error: null, completedError: null };
const navigate = vi.fn();

vi.mock("../lib/driver", async (orig) => ({
  ...(await orig<typeof import("../lib/driver")>()),
  loadAssigned: () => Promise.resolve({ jobs: state.assigned, error: state.error }),
  loadCompleted: () => Promise.resolve({ jobs: state.completed, error: state.completedError }),
  loadCancelled: () => Promise.resolve({ jobs: state.cancelled, error: null }),
}));
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

import Schedule from "./Schedule";

const driver = {
  id: "d1", fullName: "Steven Croes", email: "ana@example.com", phone: null, vehicle: null, plate: null, make: null, model: null, colour: null, year: null,
    seats: null, bags: null, photoUrl: null,
  status: "approved" as const, rating: 4.9, tripsCount: 12, isOnline: true, vehicleClass: "sedan" as const,
};

const job = (id: string, day: string, time: string, pickup: string) => ({
  id, status: "driver_assigned", scheduledAt: arubaInstant(day, time),
  pickup, dropoff: "The Ritz-Carlton Aruba", vehicle: "The Scout",
  passengers: 2, luggage: 2, childSeats: 0,
  fareAwg: 89.5, payoutUsd: (89.5 / 1.79) * 0.75, bookingRef: "CB-1",
  contactName: null, contactPhone: null, flightNumber: null,
  pickupLat: null, pickupLng: null, pickupNote: null,
});

const week = weekDays(todayInAruba());

/**
 * A day this week that the screen will name by its WEEKDAY.
 *
 * The day view calls today "Today", tomorrow "Tomorrow" and yesterday
 * "Yesterday" — those names beat the weekday, and rightly so. Asserting
 * on weekdayLong() therefore only means anything for a day that is none
 * of the three, and picking a fixed index made the assertion depend on
 * which day of the week the suite happened to run.
 *
 * It did, and it went unnoticed because it still passed: on a Wednesday
 * "Wednesday" was in the page's own masthead, which names today, so a
 * substring match found it there while the day view underneath said
 * "Today". The assertion was green for a year without once looking at
 * the thing it claimed to check.
 */
const plainDayIndex = (() => {
  const t = todayInAruba();
  const named = new Set([t, addDays(t, 1), addDays(t, -1)]);
  // the last one, so it leans towards a day still ahead
  for (let i = week.length - 1; i >= 0; i--) if (!named.has(week[i])) return i;
  throw new Error("a Monday-first week always holds one");
})();
const renderSchedule = () => render(<MemoryRouter><Schedule driver={driver} /></MemoryRouter>);

/**
 * The week's agenda, and only it. The Up next card above it carries the
 * next job too — on purpose, it is the screen's headline — so a query for
 * a pickup's name across the whole screen finds it twice whenever that
 * job happens to be the next one, which depends on the day the suite runs.
 * Asking the roster is asking the question the test means.
 */
const roster = () => screen.getByRole("region", { name: /your roster/i });

beforeEach(() => {
  state.assigned = [];
  state.completed = [];
  state.cancelled = [];
  state.error = null;
  state.completedError = null;
  navigate.mockClear();
});
afterEach(() => { vi.useRealTimers(); });

describe("The weekly roster", () => {
  // The screen this replaced had three buckets — Today, Tomorrow, Later —
  // and "Later" is not a day of the week. A driver asked to take Saturday
  // could not see what Saturday already held.
  it("lays the week out as seven real days, Monday first", async () => {
    renderSchedule();
    const strip = await screen.findByRole("group", { name: /days of the week/i });
    const days = strip.querySelectorAll("button");
    expect(days).toHaveLength(7);
    expect(days[0].getAttribute("aria-label")).toMatch(/^Monday/);
    expect(days[6].getAttribute("aria-label")).toMatch(/^Sunday/);
    // and every one of them says how much work is on it
    expect(days[0].getAttribute("aria-label")).toMatch(/0 jobs/);
  });

  it("files each job on the weekday it is actually driven", async () => {
    state.assigned = [
      job("a", week[0], "09:15", "Queen Beatrix International Airport"),
      job("b", week[4], "18:40", "Bucuti & Tara Beach Resort"),
    ];
    renderSchedule();
    await screen.findByText("Queen Beatrix International Airport", { selector: ".drv-ritem .lp" });
    expect(within(roster()).getByText("Queen Beatrix International Airport")).toBeInTheDocument();
    expect(within(roster()).getByText("Bucuti & Tara Beach Resort")).toBeInTheDocument();

    const strip = screen.getByRole("group", { name: /days of the week/i });
    const days = strip.querySelectorAll("button");
    expect(days[0].getAttribute("aria-label")).toMatch(/1 job$/);
    expect(days[4].getAttribute("aria-label")).toMatch(/1 job$/);
    expect(days[1].getAttribute("aria-label")).toMatch(/0 jobs$/);
  });

  // "Later" could only shrug at a job three weeks out. A calendar can walk
  // to it.
  it("walks to another week and shows the work standing in it", async () => {
    const nextMonday = addDays(week[0], 7);
    state.assigned = [job("c", nextMonday, "11:00", "Arikok National Park")];
    renderSchedule();

    // not in this week's roster — though Up next already names it, which
    // is the point of a card that looks past the week being browsed
    expect(await screen.findByRole("region", { name: /up next/i })).toHaveTextContent("Arikok National Park");
    expect(within(roster()).queryByText("Arikok National Park")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /next week/i }));
    expect(await within(roster()).findByText("Arikok National Park")).toBeInTheDocument();
    // and the way home is where the bar says how far from it you are
    fireEvent.click(screen.getByRole("button", { name: /back to this week/i }));
    await waitFor(() => expect(within(roster()).queryByText("Arikok National Park")).toBeNull());
  });

  it("opens a single day onto its own clock, with the gap between pickups named", async () => {
    const day = week[plainDayIndex];
    state.assigned = [
      job("a", day, "08:00", "Queen Beatrix International Airport"),
      job("b", day, "14:30", "Bucuti & Tara Beach Resort"),
    ];
    renderSchedule();
    const strip = await screen.findByRole("group", { name: /days of the week/i });
    fireEvent.click(strip.querySelectorAll("button")[plainDayIndex]);

    // the DAY VIEW's own heading, not the masthead above it — the whole
    // point of tapping a day is that the panel says which one you opened
    const head = await screen.findByText(weekdayLong(day), { selector: ".dn" });
    expect(head).toBeInTheDocument();
    expect(screen.getByText("8:00 AM")).toBeInTheDocument();
    expect(screen.getByText("2:30 PM")).toBeInTheDocument();
    expect(screen.getByText(/6h 30m between pickups/)).toBeInTheDocument();
  });

  // An empty Thursday is information, not an absence of it.
  it("says a day is clear rather than leaving it blank", async () => {
    state.assigned = [job("a", week[0], "09:15", "Queen Beatrix International Airport")];
    renderSchedule();
    const strip = await screen.findByRole("group", { name: /days of the week/i });
    fireEvent.click(strip.querySelectorAll("button")[3]);
    expect(await screen.findByText(/the day is clear|nothing was driven/i)).toBeInTheDocument();
  });

  // A ride cancelled under a driver used to leave their world without a
  // word — loadAssigned filtered it out and nothing else asked. On the
  // morning of a 6am airport run that is indistinguishable from the
  // roster being wrong, and a driver who trusts the roster drives to the
  // airport for a ride called off the night before.
  it("says out loud when a ride still ahead has been cancelled", async () => {
    state.cancelled = [
      { ...job("x", week[5], "06:00", "Queen Beatrix International Airport"), status: "cancelled",
        scheduledAt: new Date(Date.now() + 2 * 86_400_000).toISOString() },
    ];
    renderSchedule();
    expect(await screen.findByRole("alert")).toHaveTextContent(/a ride was cancelled/i);
    expect(screen.getByText(/don't drive to it/i)).toBeInTheDocument();
  });

  // Behind them it is history, not an alarm — but it still has to be on
  // the roster rather than absent from it, or the day reads as a gap
  // nobody can explain.
  it("keeps a cancelled ride on the day, and out of the day's count", async () => {
    state.assigned = [job("a", week[2], "08:00", "Queen Beatrix International Airport")];
    state.cancelled = [
      { ...job("b", week[2], "14:30", "Bucuti & Tara Beach Resort"), status: "cancelled" },
    ];
    renderSchedule();
    expect(await within(await screen.findByRole("region", { name: /your roster/i }))
      .findByText("Bucuti & Tara Beach Resort")).toBeInTheDocument();
    expect(within(roster()).getAllByText(/cancelled/i).length).toBeGreaterThan(0);

    const strip = screen.getByRole("group", { name: /days of the week/i });
    // one job that day, not two: a cancelled ride is shown, never counted
    expect(strip.querySelectorAll("button")[2].getAttribute("aria-label")).toMatch(/1 job$/);
  });

  // "Overdue" and "Cancelled" share the alert chip, and the struck-through
  // treatment was keyed on that chip — so a late job, which is the most
  // urgent work on the roster, was being drawn as dead.
  it("does not draw a late job as a dead one", async () => {
    state.assigned = [
      { ...job("late", week[0], "08:00", "Queen Beatrix International Airport"),
        // v2. This was Date.now() - 90 minutes, which is only "earlier
        // today" for 22½ hours out of every 24. For the first 90 minutes
        // of a Monday in Aruba it lands on the SUNDAY BEFORE the week on
        // screen — the roster cannot draw a card for a day it is not
        // showing — and the test failed every night between midnight and
        // 01:30. A test that passes 94% of the day is worse than one that
        // fails: it teaches you to re-run it instead of read it.
        //
        // Midnight today is overdue for the whole of every day and can
        // never fall outside the week being rendered.
        scheduledAt: arubaInstant(todayInAruba(), "00:00") },
    ];
    state.cancelled = [
      { ...job("off", week[0], "14:00", "Bucuti & Tara Beach Resort"), status: "cancelled" },
    ];
    renderSchedule();
    await screen.findByText("Queen Beatrix International Airport", { selector: ".drv-ritem .lp" });
    // Monday holds nothing still standing, so on any later day of the week
    // it is folded away above today — open it to read it
    const fold = within(roster()).queryByRole("button", { name: /earlier this week/i });
    if (fold) fireEvent.click(fold);

    const rows = roster().querySelectorAll(".drv-ritem");
    const struck = [...rows].filter((c) => c.classList.contains("off"));
    expect(struck).toHaveLength(1);
    expect(struck[0].textContent).toContain("Bucuti & Tara Beach Resort");
    // and the late one says so, on its own row and at the top of the screen
    expect(within(roster()).getByText("Overdue")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /running late/i })).toHaveTextContent("Queen Beatrix International Airport");
  });

  it("does not call an unreadable schedule an empty one", async () => {
    state.error = "permission denied for table rides";
    renderSchedule();
    expect(await screen.findByText(/can't read your schedule/i)).toBeInTheDocument();
    expect(screen.getByText(/permission denied for table rides/)).toBeInTheDocument();
    expect(screen.queryByText(/nothing booked this week/i)).toBeNull();
  });

  // A driver between rides wants one answer before any other: what's next.
  // It was a 16px "Today 2:30 PM" in the last of four stat tiles.
  it("leads with the next job — when, where, and what it pays — and opens it", async () => {
    const t = todayInAruba();
    state.assigned = [{
      ...job("n", t, "23:59", "Queen Beatrix International Airport"),
      scheduledAt: new Date(Date.now() + 2 * 3_600_000 + 15 * 60_000).toISOString(),
      flightNumber: null,
    }];
    renderSchedule();
    const up = await screen.findByRole("region", { name: /up next/i });
    expect(up).toHaveTextContent(/in 2h 1[45]m/);
    expect(up).toHaveTextContent("Queen Beatrix International Airport");
    expect(up).toHaveTextContent("$38");
    fireEvent.click(within(up).getByRole("button"));
    expect(navigate).toHaveBeenCalledWith("/drive/ride/n");
  });

  it("says when nothing is booked ahead, and offers the pool", async () => {
    renderSchedule();
    expect(await screen.findByText(/nothing booked ahead/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /open the pool/i })[0]);
    expect(navigate).toHaveBeenCalledWith("/drive/pool");
  });

  // The finished rides are where the week's money is. Dropping their error
  // drew every driven day as "Free" and the week as $0 earned.
  it("does not call a week with unreadable finished rides a week that earned nothing", async () => {
    state.assigned = [job("a", addDays(todayInAruba(), 1), "10:00", "Arikok National Park")];
    state.completedError = "permission denied for table rides";
    renderSchedule();
    expect(await screen.findByText(/part of your roster didn't load/i)).toBeInTheDocument();
    expect(screen.getByText("permission denied for table rides")).toBeInTheDocument();
    // the work ahead still shows; the earned figure does not pretend
    expect(document.querySelector(".drv-ledger")?.textContent).toMatch(/— earned/);
    expect(document.querySelector(".drv-ledger")?.textContent).not.toMatch(/\$0 earned/);
  });

  describe("on a Saturday", () => {
    // Fixed, because whether a day is "earlier this week" is the whole
    // question — and only Date is faked, so the loaders still resolve.
    const saturday = "2026-11-28";
    const monday = "2026-11-23";
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(arubaInstant(saturday, "11:00")));
    });

    // On a Saturday the roster opened on Monday, and a driver scrolled
    // past five days of finished work to reach the one they were in.
    it("folds the finished days into one line above today, and opens them", async () => {
      state.completed = [{
        ...job("m", monday, "09:00", "Baby Beach"), status: "completed",
        completedAt: arubaInstant(monday, "09:40"),
      }];
      state.assigned = [job("s", saturday, "15:00", "Arikok National Park")];
      renderSchedule();
      const fold = await within(await screen.findByRole("region", { name: /your roster/i }))
        .findByRole("button", { name: /earlier this week/i });
      expect(fold).toHaveAttribute("aria-expanded", "false");
      expect(fold).toHaveTextContent(/1 job · \$38 earned/);
      expect(within(roster()).queryByText("Baby Beach")).toBeNull();
      expect(within(roster()).getByText("Arikok National Park")).toBeInTheDocument();

      fireEvent.click(fold);
      expect(fold).toHaveAttribute("aria-expanded", "true");
      expect(within(roster()).getByText("Baby Beach")).toBeInTheDocument();
    });

    // A job nobody closed is still work standing. Folding it away would
    // hide the one row on the roster that is wrong.
    it("never folds away a day with work still standing on it", async () => {
      state.assigned = [
        job("old", monday, "09:00", "Baby Beach"),
        job("s", saturday, "15:00", "Arikok National Park"),
      ];
      renderSchedule();
      await within(await screen.findByRole("region", { name: /your roster/i })).findByText("Baby Beach");
      expect(within(roster()).queryByRole("button", { name: /earlier this week/i })).toBeNull();
      // and Monday's leftover does not take over the top of the screen
      expect(screen.getByRole("region", { name: /up next/i })).toHaveTextContent("Arikok National Park");
    });

    it("marks where now falls on today", async () => {
      state.assigned = [
        { ...job("am", saturday, "08:00", "Baby Beach"), status: "in_progress" },
        job("pm", saturday, "15:00", "Arikok National Park"),
      ];
      renderSchedule();
      const today = await within(await screen.findByRole("region", { name: /your roster/i }))
        .findByRole("region", { name: /^today/i });
      const items = [...today.querySelectorAll(".drv-agenda > li")].map((li) =>
        li.classList.contains("drv-now") ? "now" : li.textContent ?? "");
      const at = items.indexOf("now");
      expect(at).toBeGreaterThan(0);
      expect(items[at - 1]).toContain("Baby Beach");
      expect(items[at + 1]).toContain("Arikok National Park");
      expect(today).toHaveTextContent("Now · 11:00 AM");
    });
  });
});
