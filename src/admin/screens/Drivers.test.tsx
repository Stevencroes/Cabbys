import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { Board } from "../BoardContext";
import { makeBoard, makeDriver, makeRide } from "../lib/fixtures";

// The directory, and only the directory. Approve, put on hold and the
// five-document review used to open inside this table and now live on
// the driver's own page — their tests moved with them to
// DriverProfile.test.tsx rather than being dropped.
const state: { board: Board } = { board: makeBoard() };
const navigate = vi.fn();

vi.mock("../BoardContext", () => ({ useBoard: () => state.board }));
const setClass = vi.fn();
vi.mock("../lib/admin", async (orig) => ({
  ...(await orig<typeof import("../lib/admin")>()),
  setDriverVehicleClass: (...a: unknown[]) => setClass(...a),
}));
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

import Drivers from "./Drivers";

const renderList = () => render(<MemoryRouter><Drivers /></MemoryRouter>);

beforeEach(() => {
  state.board = makeBoard({ drivers: [makeDriver()] });
  navigate.mockClear();
});

// The owner looked for the car type on this list and it wasn't here — it
// lived only on a driver's own page. Setting up a fleet happens row by row.
describe("car type, from the list", () => {
  it("sets a driver's car type in place, without opening the driver", async () => {
    setClass.mockResolvedValue({ ok: true });
    const refresh = vi.fn().mockResolvedValue(undefined);
    state.board = makeBoard({ drivers: [makeDriver({ id: "d1", fullName: "Ana Croes", vehicleClass: null })], refresh });
    renderList();
    const select = screen.getByRole("combobox", { name: /car type for ana croes/i });
    fireEvent.click(select);
    fireEvent.change(select, { target: { value: "suv" } });
    expect(navigate).not.toHaveBeenCalled();
    expect(setClass).toHaveBeenCalledWith("d1", "suv");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("counts approved drivers with no car type, and says what that costs them", () => {
    state.board = makeBoard({ drivers: [
      makeDriver({ id: "d1", status: "approved", vehicleClass: null }),
      makeDriver({ id: "d2", status: "approved", vehicleClass: "sedan" }),
      makeDriver({ id: "d3", status: "pending", vehicleClass: null }),
    ] });
    renderList();
    expect(screen.getByText(/1 approved driver has no car type/i)).toBeInTheDocument();
  });

  it("says a refused save in words", async () => {
    setClass.mockResolvedValue({ ok: false, detail: "That isn't one of the four car types." });
    state.board = makeBoard({ drivers: [makeDriver({ id: "d1", fullName: "Ana Croes" })] });
    renderList();
    fireEvent.change(screen.getByRole("combobox", { name: /car type for ana croes/i }), { target: { value: "suv" } });
    expect(await screen.findByText(/car type not saved/i)).toBeInTheDocument();
  });
});

describe("the driver directory", () => {
  it("shows each driver with the car a guest would be looking for", () => {
    renderList();
    expect(screen.getByText("Ana Croes")).toBeInTheDocument();
    expect(screen.getByText("Black Mercedes V-Class")).toBeInTheDocument();
    expect(screen.getByText("A-12345")).toBeInTheDocument();
  });

  // Progressive disclosure, and the reason this screen was emptied: a
  // panel that opens inside a table moves every row under it, so the
  // operator's eye loses the person they were deciding about at the
  // exact moment they decide.
  it("keeps the decisions off the list and opens the driver instead", () => {
    renderList();
    expect(screen.queryByRole("button", { name: /approve/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /put on hold/i })).toBeNull();
    fireEvent.click(screen.getByText("Ana Croes").closest("tr")!);
    expect(navigate).toHaveBeenCalledWith("/admin/drivers/d1");
  });

  it("gives every row a real link, so a keyboard can open it too", () => {
    renderList();
    expect(screen.getByRole("link", { name: "Ana Croes" })).toHaveAttribute("href", "/admin/drivers/d1");
  });

  // Waiting first. It is the only row on this screen with a deadline on
  // it: a driver who applied yesterday is sitting outside the portal
  // looking at "Application received" until somebody acts.
  it("puts the drivers who are waiting at the top", () => {
    state.board = makeBoard({
      drivers: [
        makeDriver({ id: "d1", fullName: "Ana Croes", status: "approved" }),
        makeDriver({ id: "d2", fullName: "Luis Wever", status: "pending" }),
      ],
    });
    renderList();
    const names = screen.getAllByRole("link").map((a) => a.textContent);
    expect(names[0]).toBe("Luis Wever");
  });

  // is_online is the only availability flag this database has, so what
  // the driver is DOING comes from their live work rather than from an
  // invented status column.
  it("says what each driver is doing right now, in words", () => {
    state.board = makeBoard({
      drivers: [makeDriver({ id: "d1" })],
      rides: [makeRide({ driverId: "d1", status: "en_route", driverPlate: "A-12345" })],
    });
    renderList();
    expect(screen.getByText("On a ride")).toBeInTheDocument();
  });

  it("calls a driver on hold what they are, rather than merely offline", () => {
    state.board = makeBoard({ drivers: [makeDriver({ status: "suspended" })] });
    renderList();
    // in the row, not the "On hold" count above the table
    const row = screen.getByText("Ana Croes").closest("tr") as HTMLElement;
    expect(within(row).getByText("On hold")).toBeInTheDocument();
    expect(within(row).getByText(/can't take new work/i)).toBeInTheDocument();
  });

  // The fleet's make-up moved here from the dashboard's donut: four
  // readings over the rows they count, with the one that wants a
  // decision marked in words as well as colour.
  it("counts the fleet over the table, and says who is waiting on a decision", () => {
    state.board = makeBoard({
      drivers: [
        makeDriver({ id: "d1", isOnline: true }),
        makeDriver({ id: "d2", fullName: "Luis Wever" }),
        makeDriver({ id: "d3", fullName: "Rudy Tromp", status: "pending" }),
        makeDriver({ id: "d4", fullName: "Jair Maduro", status: "suspended" }),
      ],
    });
    renderList();
    const fig = (label: string) => screen.getAllByText(label).find((e) => e.closest(".adm-fig"))!.closest(".adm-fig") as HTMLElement;
    expect(within(fig("Approved")).getByText("2")).toBeInTheDocument();
    expect(within(fig("Approved")).getByText("of 4 on the books")).toBeInTheDocument();
    expect(within(fig("On duty now")).getByText("1")).toBeInTheDocument();
    expect(fig("Waiting for review")).toHaveClass("alarm");
    expect(within(fig("Waiting for review")).getByText(/outside the portal until approved/)).toBeInTheDocument();
  });

  // The counts are of the fleet, not of the search: a search that
  // matches nobody keeps them in place rather than collapsing the page.
  it("keeps the fleet counts when a search matches nobody", () => {
    state.board = makeBoard({ drivers: [makeDriver()] });
    renderList();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("Nobody matches that.")).toBeInTheDocument();
    expect(screen.getByText("Waiting for review")).toBeInTheDocument();
  });

  // A drivers row with no user_id is a record of a person, not an
  // account: every write path in this project keys on the auth id.
  it("says when a row has no account behind it", () => {
    state.board = makeBoard({ drivers: [makeDriver({ id: "" })] });
    renderList();
    expect(screen.getByText(/no account linked/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ana Croes" })).toBeNull();
  });

  it("says so plainly when Cabby's has no drivers at all", () => {
    state.board = makeBoard({ drivers: [] });
    renderList();
    expect(screen.getByText(/no drivers yet/i)).toBeInTheDocument();
  });

  // "drivers: read as admin" is an additive RLS policy; without it the
  // select succeeds and returns zero rows. An operator told "no drivers
  // yet" would go and re-create people who are already there.
  it("does not call an unreadable drivers table an empty one", () => {
    state.board = makeBoard({ drivers: [], driversError: "permission denied for table drivers" });
    renderList();
    expect(screen.getByText(/can't read the drivers/i)).toBeInTheDocument();
    expect(screen.getByText(/permission denied for table drivers/)).toBeInTheDocument();
    expect(screen.queryByText(/no drivers yet/i)).toBeNull();
  });

  // A count that could not be read shows as a sentence rather than as
  // zero: "0 of 5" over an unreadable table sends somebody to chase five
  // documents that are already on file.
  it("shows an unreadable paperwork count as unreadable, not as zero", () => {
    state.board = makeBoard({ drivers: [makeDriver()], docsError: "permission denied for table driver_documents" });
    renderList();
    expect(screen.getByText(/can't read them/i)).toBeInTheDocument();
    expect(screen.queryByText("0 of 5")).toBeNull();
  });

  it("filters by name, number or plate", () => {
    state.board = makeBoard({
      drivers: [makeDriver({ id: "d1", fullName: "Ana Croes" }), makeDriver({ id: "d2", fullName: "Luis Wever", plate: "A-99999" })],
    });
    renderList();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "A-99999" } });
    expect(screen.getByText("Luis Wever")).toBeInTheDocument();
    expect(screen.queryByText("Ana Croes")).toBeNull();
  });
});
