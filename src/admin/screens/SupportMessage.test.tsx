import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Board } from "../BoardContext";
import { makeBoard, makeRide, makeSupport } from "../lib/fixtures";

const state: { board: Board } = { board: makeBoard() };
vi.mock("../BoardContext", () => ({ useBoard: () => state.board }));

let rpcAnswer: { data: unknown; error: { code?: string; message?: string } | null };
const rpc = vi.fn((..._a: unknown[]) => Promise.resolve(rpcAnswer));
const maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  },
}));

import SupportMessage from "./SupportMessage";

const refresh = vi.fn(() => Promise.resolve());

const renderAt = (id = "s1") =>
  render(
    <MemoryRouter initialEntries={[`/admin/support/${id}`]}>
      <Routes><Route path="/admin/support/:id" element={<SupportMessage />} /></Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  rpc.mockClear();
  refresh.mockClear();
  maybeSingle.mockClear();
  rpcAnswer = { data: { ok: true, status: "in_progress", admin_note: null, updated_at: "x", resolved_at: null }, error: null };
  state.board = makeBoard({ support: [makeSupport()], rides: [makeRide({ id: "r1", bookingRef: "CB-7KM4Q" })], refresh });
});

describe("one message", () => {
  it("shows their words, how to answer them, and the booking it is about", () => {
    renderAt();
    expect(screen.getByText("Left a black backpack on the back seat.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "marta@example.com" }).getAttribute("href")).toMatch(/^mailto:marta@example\.com\?subject=/);
    expect(screen.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/31612345678");
    expect(screen.getByRole("link", { name: /open the ride/i })).toHaveAttribute("href", "/admin/rides/r1");
  });

  // Matched once, on insert, against every ride — so no match is a fact,
  // and the screen says what to do about it.
  it("says when no booking had the reference they gave", () => {
    state.board = makeBoard({ support: [makeSupport({ rideId: null, bookingRef: "CB-ZZZZZ" })], refresh });
    renderAt();
    expect(screen.getByText(/may be mistyped/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open the ride/i })).toBeNull();
  });

  it("changes the status through the function, carrying what the screen was showing", async () => {
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: "In progress" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_update_support_request", {
      p_id: "s1", p_status: "in_progress", p_note: null, p_seen: "2026-09-01T14:00:00.123456+00:00",
    }));
    expect(await screen.findByText(/marked in progress/i)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("saves a note only once there is a change to save", async () => {
    renderAt();
    const save = screen.getByRole("button", { name: /save note/i });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Driver has the bag." } });
    fireEvent.click(save);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_update_support_request",
      expect.objectContaining({ p_note: "Driver has the bag.", p_status: null })));
  });

  // Two people answering one guest is what an inbox exists to stop.
  it("refuses to write over somebody else's change, and says so", async () => {
    rpcAnswer = { data: { ok: false, error: "moved_on" }, error: null };
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: "Resolved" }));
    expect(await screen.findByText(/changed by somebody else/i)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("offers no way to delete a message, because nothing may", () => {
    renderAt();
    expect(screen.queryByRole("button", { name: /delete|remove|archive/i })).toBeNull();
  });

  it("never shows an unreadable inbox as a missing message", () => {
    state.board = makeBoard({ supportError: "permission denied for table support_requests", refresh });
    renderAt();
    expect(screen.getByText(/can't read the message/i)).toBeInTheDocument();
    expect(screen.queryByText(/nothing at/i)).toBeNull();
  });
});
