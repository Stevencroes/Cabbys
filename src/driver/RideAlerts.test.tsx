import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

const played: string[] = [];
let permission = "unsupported";
vi.mock("./lib/chime", () => ({
  primeAudio: () => played.push("prime"),
  chime: () => { played.push("chime"); return Promise.resolve(); },
  buzz: () => played.push("buzz"),
}));
vi.mock("./lib/notify", () => ({
  alertPermission: () => permission,
  isInstalled: () => false,
  askForAlerts: () => { permission = "granted"; return Promise.resolve("granted"); },
}));

import RideAlerts from "./RideAlerts";

beforeEach(() => { played.length = 0; permission = "unsupported"; });

describe("Ride alerts, as the driver sees them", () => {
  // The only way to find out an offer can't be heard used to be missing one.
  it("plays the chime on demand, from the tap that unlocks it", () => {
    render(<RideAlerts />);
    fireEvent.click(screen.getByRole("button", { name: /play the chime/i }));
    expect(played).toEqual(["prime", "chime", "buzz"]);
  });

  // iOS Safari in a tab has no notifications at all; an installed app does.
  it("tells an iPhone in a browser tab to add the portal to the Home Screen first", () => {
    render(<RideAlerts />);
    expect(screen.getByText("Not available here")).toBeInTheDocument();
    expect(screen.getByText(/add the portal to your home screen first/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /turn on/i })).toBeNull();
  });

  it("offers to turn them on while the answer is open, and says what they can't do", async () => {
    permission = "default";
    render(<RideAlerts />);
    fireEvent.click(screen.getByRole("button", { name: /turn on/i }));
    expect(await screen.findByText("On")).toBeInTheDocument();
    expect(screen.getByText(/not once it's been closed/i)).toBeInTheDocument();
  });

  it("says how to undo a block, and does not re-ask", () => {
    permission = "denied";
    render(<RideAlerts />);
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /turn on/i })).toBeNull();
  });
});
