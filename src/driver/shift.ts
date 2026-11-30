// The shift, shared: whether the driver is taking work, and which car they
// are matched on. The shell owns the switch (DriverShell); screens that act
// on it — the pool above all — read it here instead of each keeping a copy
// that can disagree with the switch in the header.
import { createContext, useContext } from "react";
import type { VehicleClass } from "./lib/driver";

export interface Shift {
  online: boolean;
  /** flip the switch, exactly as the header's toggle does */
  toggle: () => void;
  vehicleClass: VehicleClass | null;
  /**
   * What Cabby's is still waiting on, as the shell already works it out —
   * the car details a guest looks for, and the paperwork — so the home
   * screen can list it without a second copy of the rule. Empty when
   * nothing is missing, or when the paperwork could not be read (a band
   * that nags because it could not count is worse than none).
   */
  attention: { car: string[]; docs: string[] };
  /** open rides that fit this car, from the offer watch; null = not known */
  openCount: number | null;
}

export const ShiftContext = createContext<Shift>({
  online: false, toggle: () => {}, vehicleClass: null,
  attention: { car: [], docs: [] }, openCount: null,
});

export const useShift = () => useContext(ShiftContext);

/** What a refused claim means, in a driver's words. One table, so the pool
    and the offer can't explain the same refusal two ways. */
export function claimRefusal(error: string, detail?: string): string {
  switch (error) {
    case "not_approved": return "Your account isn't approved to take jobs yet.";
    case "offline": return "You're offline. Go online to take rides.";
    case "wrong_vehicle": return "This ride needs a different car from yours.";
    default: return detail ?? "The claim was refused.";
  }
}
