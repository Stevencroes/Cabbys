import { useState } from "react";
import { Routes, Route } from "react-router-dom";
import { BookingProvider, useBooking } from "./booking/BookingContext";
import { AuthModalProvider } from "./components/auth/AuthModal";
import Landing from "./pages/Landing";
import HashScroll from "./components/HashScroll";
import BookingOverlay from "./components/booking/BookingOverlay";
import AuthCallback from "./pages/AuthCallback";
import AuthConfirm from "./pages/AuthConfirm";
import MyTrips from "./pages/MyTrips";
import Profile from "./pages/Profile";
import ResetPassword from "./pages/ResetPassword";
import PolicyPage from "./pages/PolicyPage";
import Support from "./pages/Support";
import DriveWithUs from "./pages/DriveWithUs";
import DriverPortal from "./driver/DriverPortal";
import DriverAlias from "./driver/DriverAlias";
import AdminPortal from "./admin/AdminPortal";
import Confirmation from "./components/Confirmation";
import type { ConfirmedBooking } from "./booking/types";

function AppRoutes() {
  const { close } = useBooking();
  const [confirmedBooking, setConfirmedBooking] = useState<ConfirmedBooking | null>(null);

  function handleConfirmed(booking: ConfirmedBooking) {
    setConfirmedBooking(booking);
    close();
  }

  function handleDone() {
    // Confirmation already called reset() + close(); clear local state.
    setConfirmedBooking(null);
  }

  return (
    <>
      <HashScroll />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/auth/confirm" element={<AuthConfirm />} />
        <Route path="/trips" element={<MyTrips />} />
        <Route path="/profile" element={<Profile />} />
        {/* where the password-recovery mail lands */}
        <Route path="/reset-password" element={<ResetPassword />} />
        {/* The policies, fed only by approved copy in src/content/legal —
            see src/lib/legal.ts for why nothing else may fill them. */}
        <Route path="/terms" element={<PolicyPage slug="terms" />} />
        <Route path="/privacy" element={<PolicyPage slug="privacy" />} />
        <Route path="/cancellation" element={<PolicyPage slug="cancellation" />} />
        {/* "Something went wrong? Tell us." — guests and drivers, signed in
            or not. Writes through submit_support_request; read in the
            admin inbox. See docs/support-schema.sql. */}
        <Route path="/support" element={<Support />} />
        {/* For would-be drivers: what applying asks for, handing over to the
            portal's own application. Its own page, not a landing section —
            the landing page is for guests. See DriveWithUs.tsx. */}
        <Route path="/drive-with-us" element={<DriveWithUs />} />
        {/* the driver portal is its own world: dark ground, own shell, own guard */}
        <Route path="/drive/*" element={<DriverPortal />} />
        {/* /driver too — the address people guess. A redirect, so the
            portal keeps one home (see DriverAlias). */}
        <Route path="/driver/*" element={<DriverAlias />} />
        {/* and so is the board. Same grounds, same identity system, its
            own guard — /admin is gated on a row in `admins`, not on a
            separate login. See docs/admin-schema.sql. */}
        <Route path="/admin/*" element={<AdminPortal />} />
      </Routes>
      <BookingOverlay onConfirmed={handleConfirmed} />
      <Confirmation booking={confirmedBooking} onDone={handleDone} />
    </>
  );
}

export default function App() {
  return (
    <BookingProvider>
      <AuthModalProvider>
        <AppRoutes />
      </AuthModalProvider>
    </BookingProvider>
  );
}
