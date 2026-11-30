// Confirmation — the tag: a header bar, a perforated tear line between the
// booking and what happens next. USD only.
import { useEffect, useRef, useState } from "react";
import { lockBody, unlockBody } from "../lib/bodyLock";
import { confirmWindowLabel } from "../lib/policy";
import { useNavigate } from "react-router-dom";
import { useBooking } from "../booking/BookingContext";
import { usd } from "../lib/quote";
import { formatDate, formatTime, ARUBA_TZ_LABEL } from "../lib/datetime";
import { insideMinNotice } from "../lib/derivedTime";
import { refFromRideId } from "../lib/bookingRef";
import { downloadIcs } from "../lib/ics";
import { whatsappEnabled, whatsappLink } from "../lib/whatsapp";
import { askAboutTrip } from "../lib/support";
import { supportHref } from "../lib/supportRequest";
import { SITE_DOMAIN } from "../lib/site";
import { VEHICLES } from "../data/vehicles";
import type { ConfirmedBooking } from "../booking/types";

interface ConfirmationProps {
  booking: ConfirmedBooking | null;
  onDone?: () => void;
}

export default function Confirmation({ booking, onDone }: ConfirmationProps) {
  const { reset, close } = useBooking();
  const navigate = useNavigate();
  const [visible, setVisible] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (booking) {
      const t = setTimeout(() => setVisible(true), 20);
      return () => clearTimeout(t);
    }
    setVisible(false);
  }, [booking]);

  // A modal that takes the page has to take focus and scroll with it. The
  // booking overlay unmounts under this screen with focus on its Pay or
  // Reserve button, so focus fell to <body>: a screen reader announced
  // nothing, and Tab started from the top of the landing page hidden
  // behind. The heading takes it — the sentence that says what happened is
  // the first thing read. And the overlay's scroll lock is released as it
  // closes, so this screen holds its own while it is up.
  useEffect(() => {
    if (!booking) return;
    lockBody();
    headRef.current?.focus({ preventScroll: true });
    return () => unlockBody();
  }, [booking]);

  if (!booking) return null;

  const bookingRef = booking.bookingRef ?? refFromRideId(booking.rideId);
  const vehicleName = VEHICLES.find((v) => v.id === booking.vehicle)?.name ?? booking.vehicle;
  const dateLabel = formatDate(booking.date) || "—";
  // isAirportTransfer's own test, applied to the pickup end only: a guest
  // going TO the airport is met at their hotel, not in arrivals.
  const fromAirport = booking.from.toLowerCase().includes("airport");
  // The booking form's rule, on the island's clock — the same answer the
  // guest saw on the form, and the one the confirmation email gives.
  const shortNotice = insideMinNotice(booking.date, booking.time);
  // A short-notice ride is not confirmed yet — a person checks it can be
  // done and replies on WhatsApp (the note below says so). The tag said
  // "confirmed" in its biggest type above that sentence regardless, so the
  // two contradicted each other on the one screen meant to settle it.
  // And "Arrival" headed every booking, a ride to the airport included.
  // Through askAboutTrip so the date arrives in the same unambiguous
  // shape the rest of the flow uses. This line used to interpolate the
  // raw ISO date and a bare HH:MM, which is the one format a human
  // reading it at speed can misread by a month.
  const waHref = whatsappLink(askAboutTrip(bookingRef, booking));

  function handleCalendar() {
    if (!booking) return;
    downloadIcs(
      {
        title: `Cabby's transfer — ${booking.from} → ${booking.to}`,
        // The meeting line follows the pickup end, as the tag above does:
        // it once said "waits inside arrivals with your name" on every
        // booking, wrong for a guest collected at their hotel. The sign is
        // back on the airport line — 1d173f2 took it out as unconfirmed,
        // and the owner has since confirmed drivers hold one. The words
        // match the driver email's (api/booking-alerts.ts). The cash line
        // rides along because a calendar entry is what a guest opens on
        // the day, with the fare still to pay.
        description: `Booking ${bookingRef}. ${booking.flightNumber ? `Flight ${booking.flightNumber}. ` : ""}${fromAirport
          ? "Your driver waits inside the arrivals hall with a sign with your name on it."
          : "Your driver meets you at the pickup address."}${booking.paid ? "" : " Pay your driver in cash (USD or florins) at the end of the ride."}`,
        location: booking.from,
        date: booking.date,
        time: booking.time || "12:00",
        durationMinutes: 60,
        uid: `${booking.rideId}@${SITE_DOMAIN}`,
      },
      `cabbys-${bookingRef}.ics`,
    );
  }

  function handleDone() {
    reset();
    close();
    onDone?.();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Booking confirmed"
      style={{
        position: "fixed", inset: 0, zIndex: "var(--z-modal)" as unknown as number,
        background: "var(--ground)", overflowY: "auto",
        opacity: visible ? 1 : 0, transition: "opacity .5s var(--ease)",
      }}
    >
      <div className="conf">
        <div className="tag">
          <div className="tag-top">
            <span className="tk">{shortNotice ? "Booking received" : "Booking confirmed"}</span>
            <span className="tr">{bookingRef}</span>
          </div>
          <div className="tag-body">
            {/* One plain sentence. The forced break and the italic last
                word were the old two-voice heading the rest of the flow
                has dropped; text-wrap:balance does the breaking now. */}
            <h2 ref={headRef} tabIndex={-1}>
              {shortNotice ? "Your booking is in." : "Your car is confirmed."}
            </h2>
            <div className="tgrid">
              {/* The route across the whole tag: in half of it, "Queen
                  Beatrix International Airport → Hilton Aruba" broke into
                  four lines beside a one-line name. */}
              <div className="tg-wide"><div className="tl">Route</div><div className="tv">{booking.from} → {booking.to}</div></div>
              {booking.contactName && (
                <div><div className="tl">Guest</div><div className="tv">{booking.contactName}</div></div>
              )}
              <div><div className="tl">When</div><div className="tv">{dateLabel}</div></div>
              <div><div className="tl">Pickup</div><div className="tv">{formatTime(booking.time) || "—"}<span className="tv-zone">{ARUBA_TZ_LABEL}</span></div></div>
              <div><div className="tl">Car</div><div className="tv">{vehicleName}</div></div>
              <div>
                <div className="tl">{booking.paid ? "Paid" : "Fare, all in"}</div>
                <div className="tv" style={{ color: "var(--ink)" }}>{usd(booking.total)}</div>
              </div>
              {booking.flightNumber && (
                <div><div className="tl">Flight</div><div className="tv">{booking.flightNumber} — tracked</div></div>
              )}
            </div>
            {/* Both of these used to be fixed text. "Met at: Arrivals hall"
                showed on a resort-to-resort ride too, and "Driver details:
                Sent 12h before" promised a message nothing in the project
                sends. The guest's confirmation email repeats what this tag
                says, so the tag may only say what is true. */}
            <div className="perf">
              <div className="tgrid">
                {fromAirport && (
                  <div><div className="tl">Met at</div><div className="tv">Arrivals hall, AUA</div></div>
                )}
                <div><div className="tl">Driver details</div><div className="tv">By email once assigned</div></div>
              </div>
            </div>
          </div>
        </div>

        {/* What happens next — the same lines as the guest's confirmation
            email (api/booking-alerts.ts), which is kept and quoted back.
            A normal booking is confirmed by that email and hears about its
            driver by the next one. Only a ride inside the minimum notice (MIN_NOTICE_HOURS) needs
            a person to check it can be done, and only that one is promised
            a WhatsApp reply: promising it to every booking meant somebody
            answering within the hour at 3am for rides weeks away. */}
        <p className="conf-note">
          {shortNotice ? (
            <><b>This is short notice, so a person checks it: we'll confirm on WhatsApp within {confirmWindowLabel()}.</b>{" "}</>
          ) : (
            <><b>We'll email you your driver's name, car and plate once a driver is assigned.</b>{" "}</>
          )}
          {/* Card payment is off, so a guest leaving this screen needs to
              know they still owe the fare, and in what. Not said when a
              card was charged. */}
          {booking.paid ? "" : "Pay your driver in cash (USD or florins) at the end of the ride. "}
          A copy of this booking is on its way to your email.
          {booking.flightNumber ? " We're watching your flight — if it moves, we move with it." : ""} Nothing else to do.
        </p>

        <div className="conf-acts">
          <button type="button" className="prim" onClick={handleDone}>Done</button>
          <button type="button" className="gh" onClick={handleCalendar}>Add to calendar</button>
          {whatsappEnabled && waHref ? (
            <a className="gh" href={waHref} target="_blank" rel="noreferrer">WhatsApp us</a>
          ) : (
            // With no WhatsApp number configured this row offered no way
            // to reach anybody at all, on the one screen where a guest
            // has just noticed the wrong date. /support with the booking
            // already named — the same page every trip's help panel opens.
            <button type="button" className="gh" onClick={() => { handleDone(); navigate(supportHref({ ref: bookingRef })); }}>
              Contact support
            </button>
          )}
          <button type="button" className="gh" onClick={() => { handleDone(); navigate("/trips"); }}>My trips</button>
        </div>
      </div>
    </div>
  );
}
