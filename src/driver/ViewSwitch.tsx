// Today, or the week — two views of the same diary, one tap apart.
//
// The owner asked whether a driver's home should be a calendar or a
// dashboard. Both, in that order: the shift is what a driver opens the
// portal for between two rides, and the week is what they plan with on a
// Sunday evening. Links rather than a toggle, so each view has its own
// address and the back button walks between them.
import { NavLink } from "react-router-dom";

export default function ViewSwitch() {
  return (
    <nav className="drv-views" aria-label="Today or the week">
      <NavLink to="/drive" end className={({ isActive }) => (isActive ? "on" : "")}>Today</NavLink>
      <NavLink to="/drive/week" className={({ isActive }) => (isActive ? "on" : "")}>Week</NavLink>
    </nav>
  );
}
