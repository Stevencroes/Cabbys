import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { Board } from "../BoardContext";
import { attentionItems } from "../lib/attention";
import { makeBoard, makeRide, makeSupport } from "../lib/fixtures";

const state: { board: Board } = { board: makeBoard() };
vi.mock("../BoardContext", () => ({ useBoard: () => state.board }));

import Support from "./Support";

const NOW = Date.now();
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

const withRides = (rides = [makeRide({ scheduledAt: at(40) })]) =>
  makeBoard({ rides, attention: attentionItems(rides, [], NOW) });

const renderSupport = () => render(<MemoryRouter><Support /></MemoryRouter>);

beforeEach(() => { state.board = makeBoard(); });

describe("support", () => {
  // The best screen in the portal, and it should look like it — not like
  // a feature that failed to load.
  it("says plainly that nothing needs a person", () => {
    renderSupport();
    expect(screen.getByText(/the board is clear/i)).toBeInTheDocument();
    expect(screen.getByText(/fills itself back in the moment that stops being true/i)).toBeInTheDocument();
  });

  it("lists what needs a person, with a grade in words", () => {
    state.board = withRides();
    renderSupport();
    expect(screen.getAllByText("Now").length).toBeGreaterThan(0);
    expect(screen.getByText(/Nobody is driving/i)).toBeInTheDocument();
  });

  // Every item goes somewhere. A row that cannot be acted on is a
  // notification, and this board is not a feed.
  it("sends every item to the thing it is about", () => {
    state.board = withRides();
    renderSupport();
    expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "/admin/rides/r1");
  });

  it("filters by grade without pretending the list is empty", () => {
    state.board = withRides();
    renderSupport();
    fireEvent.click(screen.getByRole("button", { name: /^watch/i }));
    expect(screen.getByText(/nothing under "watch"/i)).toBeInTheDocument();
    expect(screen.getByText(/the list itself isn't empty/i)).toBeInTheDocument();
  });

  // An empty list here would mean "we couldn't look", not "all clear",
  // and an operator reading the second over the first would go back to
  // bed while a guest stood at arrivals.
  it("never reports an unreadable board as all clear", () => {
    state.board = makeBoard({ ridesError: "permission denied for table rides" });
    renderSupport();
    expect(screen.getByText(/can't read the rides/i)).toBeInTheDocument();
    expect(screen.queryByText(/the board is clear/i)).toBeNull();
  });

  // Nothing here can be ticked off, and somebody looking for the button
  // deserves to be told why rather than to keep looking.
  it("says why there is nothing to close", () => {
    state.board = withRides();
    renderSupport();
    expect(screen.getByText(/nothing to archive/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /dismiss|resolve|close/i })).toBeNull();
  });
});

describe("support — the inbox", () => {
  it("lists messages first, each opening on its own screen, new before in progress", () => {
    state.board = makeBoard({
      support: [
        makeSupport({ id: "s2", ref: "SR-AAAAA", status: "in_progress", topic: "payment", createdAt: "2026-08-30T10:00:00Z" }),
        makeSupport({ id: "s1" }),
      ],
    });
    renderSupport();
    expect(screen.getByRole("heading", { name: "1 new message" })).toBeInTheDocument();
    const rows = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/admin/support/"));
    expect(rows.map((a) => a.getAttribute("href"))).toEqual(["/admin/support/s1", "/admin/support/s2"]);
    expect(within(rows[0]).getByText("New")).toBeInTheDocument();
    expect(within(rows[0]).getByText(/left something in a car/i)).toBeInTheDocument();
  });

  it("files resolved messages out of the open list without losing them", () => {
    state.board = makeBoard({ support: [makeSupport({ status: "resolved", resolvedAt: "2026-09-02T10:00:00Z" })] });
    renderSupport();
    expect(screen.getByText(/every message has been dealt with/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^resolved/i }));
    expect(screen.getByRole("link", { name: /left something in a car/i })).toHaveAttribute("href", "/admin/support/s1");
  });

  it("marks a guest with no driver as urgent, in words", () => {
    state.board = makeBoard({ support: [makeSupport({ topic: "no_show" })] });
    renderSupport();
    expect(screen.getByText(/^Urgent ·/)).toBeInTheDocument();
  });

  // The house rule, for the new table: an inbox nobody could open is
  // never an empty inbox.
  it("says the SQL hasn't been run rather than that nobody wrote", () => {
    state.board = makeBoard({
      supportError: 'relation "public.support_requests" does not exist',
      supportMissing: true,
    });
    renderSupport();
    expect(screen.getByText(/can't read the support inbox/i)).toBeInTheDocument();
    expect(screen.getByText(/run docs\/support-schema\.sql/i)).toBeInTheDocument();
    expect(screen.queryByText(/nobody has written in/i)).toBeNull();
  });

  it("says plainly when nobody has written in", () => {
    renderSupport();
    expect(screen.getByText(/nobody has written in/i)).toBeInTheDocument();
  });
});
