// Confirmation — the outcome, then the tag: the route and its facts above a
// perforated tear line, the fare on the stub below it. USD only.
import { useEffect, useRef, useState, type ReactNode } from "react";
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

  // The tag's facts, in pairs. The grid used to leave a cell empty beside
  // whichever fact came out odd — "Fare" alone on its row, "Driver
  // details" wrapping into two lines beside nothing — which is most of
  // why the tag read unfinished. An odd one out now takes the full row.
  const facts: { k: string; v: ReactNode }[] = [
    { k: "Date", v: dateLabel },
    { k: "Pickup", v: <>{formatTime(booking.time) || "—"}<span className="tv-zone">{ARUBA_TZ_LABEL}</span></> },
    { k: "Car", v: vehicleName },
    ...(booking.contactName ? [{ k: "Guest", v: booking.contactName }] : []),
    ...(booking.flightNumber ? [{ k: "Flight", v: `${booking.flightNumber}, tracked` }] : []),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={shortNotice ? "Booking received" : "Booking confirmed"}
      style={{
        position: "fixed", inset: 0, zIndex: "var(--z-modal)" as unknown as number,
        background: "var(--ground)", overflowY: "auto",
        opacity: visible ? 1 : 0, transition: "opacity .5s var(--ease)",
      }}
    >
      <div className="conf">
        {/* The outcome first, above the tag: a mark, the sentence, the
            reference. The heading used to sit inside the tag under a bar
            that said the same thing in small type ("Booking confirmed"
            over "Your car is confirmed."). A short-notice booking is not
            confirmed yet, so it gets a clock in an open ring, never the
            check — the mark must not say more than the sentence does. */}
        <header className="conf-head">
          <span className={`conf-mark${shortNotice ? " wait" : ""}`} aria-hidden="true">
            {shortNotice ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
          </span>
          <h2 ref={headRef} tabIndex={-1}>
            {shortNotice ? "Your booking is in." : "Your car is confirmed."}
          </h2>
          <p className="conf-ref">Booking reference <b>{bookingRef}</b></p>
        </header>

        <div className="tag">
          <div className="tag-body">
            {/* The route as the two stops it is, pinned like the driver's
                ticket. "Queen Beatrix International Airport → Hilton
                Aruba" on one line broke wherever the width ran out,
                arrow included. */}
            <div className="tg-route">
              <div className="rt-stop a"><span className="rt-pin" aria-hidden="true" /><span className="tl">From</span><span className="tv">{booking.from}</span></div>
              <div className="rt-stop b"><span className="rt-pin" aria-hidden="true" /><span className="tl">To</span><span className="tv">{booking.to}</span></div>
            </div>
            <div className="tgrid">
              {facts.map((f, i) => (
                <div key={f.k} className={facts.length % 2 === 1 && i === facts.length - 1 ? "tg-wide" : undefined}>
                  <div className="tl">{f.k}</div>
                  <div className="tv">{f.v}</div>
                </div>
              ))}
            </div>
          </div>
          {/* The fare is the stub below the tear line: the one figure the
              guest still has to act on, so it is set as a figure, with how
              to pay it beside it. Card payment is off, so a guest leaving
              this screen needs to know they still owe the fare, and in
              what. Not said when a card was charged. */}
          <div className="perf tag-stub">
            <div>
              <div className="tl">{booking.paid ? "Paid" : "Fare, all in"}</div>
              <div className="ts-how">{booking.paid ? "Charged to your card." : "Cash to your driver at the end of the ride, in USD or florins."}</div>
            </div>
            <div className="ts-fig">{usd(booking.total)}</div>
          </div>
        </div>

        {/* What happens next — the same lines as the guest's confirmation
            email (api/booking-alerts.ts), which is kept and quoted back.
            A normal booking is confirmed by that email and hears about its
            driver by the next one. Only a ride inside the minimum notice
            (MIN_NOTICE_HOURS) needs a person to check it can be done, and
            only that one is promised a WhatsApp reply: promising it to
            every booking meant somebody answering within the hour at 3am
            for rides weeks away. These were one centred paragraph of five
            lines; a list says the same and can be scanned.
            "Met at" follows the pickup end (fromAirport above): it once
            showed on a resort-to-resort ride too. The sign is the owner's
            word, as in the calendar entry below. */}
        <section className="conf-next" aria-labelledby="conf-next-h">
          <h3 id="conf-next-h">What happens next</h3>
          <ul>
            {shortNotice && (
              <li className="lead">
                <NextIcon d="M12 7.5V12l3 2M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0Z" />
                <span>This is short notice, so a person checks it: we'll confirm on WhatsApp within {confirmWindowLabel()}.</span>
              </li>
            )}
            <li>
              <NextIcon d="M3.5 6.5h17v11h-17zM4 7l8 6 8-6" />
              <span>A copy of this booking is on its way to your email.</span>
            </li>
            {!shortNotice && (
              <li>
                <NextIcon d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20a7.5 7.5 0 0 1 15 0" />
                <span>We'll email you your driver's name, car and plate once a driver is assigned.</span>
              </li>
            )}
            {fromAirport && (
              <li>
                <NextIcon d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
                <span>Your driver waits inside the arrivals hall at AUA, with a sign with your name on it.</span>
              </li>
            )}
            {booking.flightNumber && (
              <li>
                <NextIcon d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
                <span>We're watching your flight — if it moves, we move with it.</span>
              </li>
            )}
          </ul>
        </section>

        {/* One primary, two equals, and the way to reach a person set as
            help rather than as a fourth button: four pills of four widths
            wrapping into two ragged rows was the other half of why this
            screen looked unfinished. */}
        <div className="conf-acts">
          <button type="button" className="prim" onClick={handleDone}>Done</button>
          <div className="conf-acts-row">
            <button type="button" className="gh" onClick={handleCalendar}>Add to calendar</button>
            <button type="button" className="gh" onClick={() => { handleDone(); navigate("/trips"); }}>My trips</button>
          </div>
        </div>
        <p className="conf-help">
          Something not right?{" "}
          {whatsappEnabled && waHref ? (
            <a href={waHref} target="_blank" rel="noreferrer">WhatsApp us</a>
          ) : (
            // With no WhatsApp number configured this screen offered no way
            // to reach anybody at all, on the one screen where a guest
            // has just noticed the wrong date. /support with the booking
            // already named — the same page every trip's help panel opens.
            <button type="button" onClick={() => { handleDone(); navigate(supportHref({ ref: bookingRef })); }}>
              Contact support
            </button>
          )}
        </p>
      </div>
    </div>
  );
}

/** A line icon for the "what happens next" list — one path, drawn in the
    list's silver so the words, not the pictures, carry the weight. */
function NextIcon({ d }: { d: string }) {
  return (
    <svg className="cn-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
