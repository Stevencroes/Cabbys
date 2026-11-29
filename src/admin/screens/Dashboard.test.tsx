import { act, render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { Board } from "../BoardContext";
import { attentionItems } from "../lib/attention";
import { makeBoard, makeDriver, makeRide } from "../lib/fixtures";
import { addDays, todayInAruba } from "../../lib/datetime";

const state: { board: Board; history: unknown } = {
  board: makeBoard(),
  history: { rides: [], error: null },
};
vi.mock("../BoardContext", () => ({ useBoard: () => state.board }));
// The charts' history read is the dashboard's own, like Earnings'. Mocked
// at the loader, so these tests are about what an operator is SHOWN.
vi.mock("../lib/admin", async (orig) => ({
  ...(await orig<typeof import("../lib/admin")>()),
  loadRideHistory: () => Promise.resolve(state.history),
}));

const navigate = vi.fn();
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

import Dashboard from "./Dashboard";

/** A ride at a fixed hour of TODAY, because the screen's whole job is to
    answer "today", and a fixture pinned to a date in the past would put
    every assertion on the wrong side of it. */
const todayAt = (hhmm: string) => `${todayInAruba()}T${hhmm}:00.000Z`;

async function renderBoard() {
  const r = render(<MemoryRouter><Dashboard /></MemoryRouter>);
  await act(async () => {});
  return r;
}

/** One reading on the tile row, found by its label. */
const tile = (label: string) => screen.getByText(label).closest(".adm-tile") as HTMLElement;

beforeEach(() => {
  state.board = makeBoard();
  state.history = { rides: [], error: null };
});

describe("the dashboard", async () => {
  // The single most load-bearing decision on this screen. An operator
  // who sees the same six panels every day, four of them permanently
  // blank, stops reading any of them — and the morning something IS
  // wrong the alert lands in furniture.
  it("shows no alerts section at all when nothing needs attention", async () => {
    state.board = makeBoard({
      rides: [makeRide({ status: "driver_assigned", driverId: "d1", driverName: "Ana", driverPlate: "A-1", scheduledAt: todayAt("22:00") })],
    });
    await renderBoard();
    expect(screen.queryByText("Needs you")).toBeNull();
    expect(screen.getByText("Coming up")).toBeInTheDocument();
  });

  it("leads with what needs a person the moment there is any", async () => {
    const rides = [makeRide({ scheduledAt: todayAt("22:00") })];
    state.board = makeBoard({ rides, attention: attentionItems(rides, []) });
    await renderBoard();
    expect(screen.getByText("Needs you")).toBeInTheDocument();
  });

  // "On the road now" is a section about cars that are moving. With
  // none, it is a heading over nothing.
  it("shows nothing about live rides when none are live", async () => {
    state.board = makeBoard({ rides: [makeRide({ scheduledAt: todayAt("22:00") })] });
    await renderBoard();
    expect(screen.queryByText("On the road now")).toBeNull();
  });

  it("shows the live rides when there are any", async () => {
    state.board = makeBoard({
      rides: [makeRide({ status: "en_route", driverId: "d1", driverName: "Ana Croes", driverPlate: "A-1", scheduledAt: todayAt("22:00") })],
    });
    await renderBoard();
    expect(screen.getByText("On the road now")).toBeInTheDocument();
  });

  // A revenue figure that counts tonight's bookings is the figure that
  // makes a company feel richer than it is.
  it("counts only completed work in today's money, and says so", async () => {
    state.board = makeBoard({
      rides: [
        makeRide({ id: "a", status: "completed", fareAwg: 89.5, scheduledAt: todayAt("14:00"), completedAt: todayAt("14:40") }),
        makeRide({ id: "b", status: "confirmed", fareAwg: 179, scheduledAt: todayAt("22:00") }),
      ],
    });
    await renderBoard();
    // the tile, not the weekly chart, which also counts today's $50
    expect(within(tile("Earned today")).getByText("$50")).toBeInTheDocument();
    expect(within(tile("Earned today")).getByText("completed rides only")).toBeInTheDocument();
    expect(screen.queryByText("$150")).toBeNull();
  });

  // The count that is only ever a problem when it is not zero carries a
  // word under it as well as a colour.
  it("says in words why the unassigned count matters", async () => {
    state.board = makeBoard({ rides: [makeRide({ scheduledAt: todayAt("22:00") })] });
    await renderBoard();
    expect(screen.getByText("nobody is driving these")).toBeInTheDocument();
  });

  it("does not call an unreadable board a quiet day", async () => {
    state.board = makeBoard({ ridesError: "permission denied for table rides" });
    await renderBoard();
    expect(screen.getByText(/can't read the rides/i)).toBeInTheDocument();
    expect(screen.queryByText("Coming up")).toBeNull();
  });

  it("says plainly that nothing is booked rather than showing an empty list", async () => {
    await renderBoard();
    expect(screen.getByText(/nothing else booked/i)).toBeInTheDocument();
  });

  // The house rule, for something that draws: a failed read is never a
  // flat line at zero. And the rest of the board stays up — a missing
  // history is not a reason to hide who is waiting at arrivals.
  it("says the history could not be read, and keeps the rest of the board", async () => {
    state.history = { rides: [], error: "permission denied for table rides" };
    state.board = makeBoard({ rides: [makeRide({ scheduledAt: todayAt("22:00") })] });
    await renderBoard();
    const weekly = screen.getByText("Earned per week").closest("section") as HTMLElement;
    expect(within(weekly).getByText(/can't read the ride history/i)).toBeInTheDocument();
    // no seven-day figure guessed at over a read that failed
    expect(within(weekly).queryByText("$0")).toBeNull();
    expect(screen.getByText("Coming up")).toBeInTheDocument();
    expect(screen.getByText("The next seven days")).toBeInTheDocument();
  });

  // Like for like: seven complete days against the seven before. The
  // comparison leads the weekly chart's card now, where the trend and
  // its shape are read together.
  it("compares the last seven days with the seven before them, in words", async () => {
    const day = (n: number) => addDays(todayInAruba(), n);
    state.history = {
      rides: [
        makeRide({ id: "a", status: "completed", fareAwg: 179, completedAt: `${day(-1)}T16:00:00.000Z` }),
        makeRide({ id: "b", status: "completed", fareAwg: 179, completedAt: `${day(-2)}T16:00:00.000Z` }),
        makeRide({ id: "c", status: "completed", fareAwg: 179, completedAt: `${day(-9)}T16:00:00.000Z` }),
      ],
      error: null,
    };
    await renderBoard();
    const lead = (screen.getByText("Earned per week").closest("section") as HTMLElement).querySelector(".adm-lead") as HTMLElement;
    expect(within(lead).getByText("$200")).toBeInTheDocument();
    // green with an arrow to an eye; the word "Up" for a screen reader,
    // which gets neither the glyph nor the colour
    expect(lead.querySelector(".adm-delta.up")?.textContent).toMatch(/Up 100%/);
  });

  // The owner's brief, November 2026: fewer graphs. Two charts, and the
  // donuts, rings and line that restated the tiles are gone.
  it("draws two charts, not seven", async () => {
    state.history = {
      rides: [makeRide({ id: "h", status: "completed", completedAt: `${addDays(todayInAruba(), -3)}T16:00:00.000Z` })],
      error: null,
    };
    state.board = makeBoard({ rides: [makeRide({ scheduledAt: todayAt("22:00") })] });
    await renderBoard();
    expect(document.querySelectorAll(".adm-ch")).toHaveLength(2);
    expect(screen.queryByText("Today, by state")).toBeNull();
    expect(screen.queryByText("The fleet")).toBeNull();
  });

  // The on-duty ring became a tile; a driver read that failed is said
  // on it, never shown as nobody working.
  it("reads who is on duty, and never calls a failed driver read zero", async () => {
    state.board = makeBoard({
      drivers: [makeDriver({ id: "d1", isOnline: true }), makeDriver({ id: "d2" })],
    });
    await renderBoard();
    expect(within(tile("On duty now")).getByText("1")).toBeInTheDocument();
    expect(within(tile("On duty now")).getByText("of 2 approved drivers")).toBeInTheDocument();

    state.board = makeBoard({ driversError: "permission denied for table drivers" });
    await renderBoard();
    const t = screen.getAllByText("On duty now").map((e) => e.closest(".adm-tile") as HTMLElement).pop()!;
    expect(within(t).getByText(/couldn't read the drivers/i)).toBeInTheDocument();
    expect(within(t).queryByText("0")).toBeNull();
  });

  // A column of the week ahead is a door to that day on the schedule.
  it("opens a day of the week ahead on the schedule", async () => {
    state.board = makeBoard({ rides: [makeRide({ scheduledAt: todayAt("22:00") })] });
    await renderBoard();
    const week = screen.getByText("The next seven days").closest("section") as HTMLElement;
    const today = within(week).getAllByRole("button").find((b) => /Open the day/.test(b.getAttribute("aria-label") ?? ""))!;
    expect(today).not.toHaveAttribute("aria-pressed");
    act(() => { today.click(); });
    expect(navigate).toHaveBeenCalledWith(`/admin/schedule?day=${todayInAruba()}`);
  });

  // A chart is never the only place a number lives.
  it("gives every chart a table view", async () => {
    state.board = makeBoard({ rides: [makeRide({ scheduledAt: todayAt("22:00") })] });
    await renderBoard();
    const next = screen.getByText("The next seven days").closest("section") as HTMLElement;
    act(() => { within(next).getByRole("button", { name: "Table" }).click(); });
    expect(within(next).getByRole("columnheader", { name: "Need a driver" })).toBeInTheDocument();
  });
});
