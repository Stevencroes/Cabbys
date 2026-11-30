import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { DRIVER_DOCUMENTS } from "../driver/lib/documents";

vi.mock("../components/auth/AuthModal", async () => {
  const actual = await vi.importActual<typeof import("../components/auth/AuthModal")>("../components/auth/AuthModal");
  return { ...actual, useAuthModal: () => ({ openAuth: vi.fn() }) };
});
vi.mock("../booking/useAuth", async () => {
  const actual = await vi.importActual<typeof import("../booking/useAuth")>("../booking/useAuth");
  return { ...actual, useAuth: () => ({ account: null, user: null, loading: false, signOut: vi.fn() }) };
});
vi.mock("../booking/useStartBooking", () => ({ useStartBooking: () => vi.fn() }));

import DriveWithUs, { APPLY_HREF } from "./DriveWithUs";

const mount = () => render(<MemoryRouter initialEntries={["/drive-with-us"]}><DriveWithUs /></MemoryRouter>);

describe("/drive-with-us", () => {
  it("is its own page with one heading, and hands over to the portal's application", () => {
    mount();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/drive with cabby/i);
    const apply = screen.getAllByRole("link", { name: /apply to drive/i });
    expect(apply.length).toBeGreaterThan(0);
    for (const a of apply) expect(a).toHaveAttribute("href", APPLY_HREF);
    expect(APPLY_HREF).toBe("/drive?apply=1");
    expect(screen.getByRole("link", { name: /already driving with us/i })).toHaveAttribute("href", "/drive");
  });

  // The upload screen and this page read one list, so they can't drift.
  it("asks for exactly the documents the upload screen takes, plus the car", () => {
    mount();
    for (const d of DRIVER_DOCUMENTS) expect(screen.getByText(d.label)).toBeInTheDocument();
    expect(screen.getByText("Your car")).toBeInTheDocument();
  });

  it("walks the four steps the portal's progress strip names, in order", () => {
    mount();
    const list = screen.getByRole("list", { name: /applying, step by step/i });
    expect(within(list).getAllByRole("heading").map((h) => h.textContent))
      .toEqual(["Create an account", "You and your car", "Send your documents", "Get approved"]);
  });

  it("marks its own link on the rail as the page you're on", () => {
    mount();
    const rail = document.querySelector(".nlinks")!;
    expect(within(rail as HTMLElement).getByRole("link", { name: /drive with us/i })).toHaveAttribute("aria-current", "page");
  });

  it("promises nothing the product doesn't set — no pay, hours or reply time", () => {
    mount();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/\$\s?\d|per hour|earn up to|within \d+ (hours|days)/i);
  });
});
