// ── Payment history, on /profile ─────────────────────────────────────────
//
// The latest few rides that involved money, a line each, and the way on to
// the rest in My trips. It decides nothing about a trip for itself: the
// rows come from the loader My trips reads (src/lib/myRides), and every
// word about payment from src/lib/tripStatus — paymentState() for what was
// recorded, paymentWords() for how that reads given where the trip now
// stands. So this list says "Not paid online" exactly where the trip card
// does, and never a status of its own invention.
//
// What counts as "involved money":
//   · any ride with a card record (payment_status written by the Stripe
//     webhook), wherever the trip stands — a hold on a ride next week is
//     money the guest wants to see;
//   · a cash ride once it is behind the guest, completed or cancelled,
//     with the trips page's own words for it.
// A cash ride still ahead is left out. Nothing has happened to any money
// yet, and "Pay your driver" in a list headed Payment history would read
// as a bill.
//
// A row opens the receipt or trip summary only where the trip card offers
// one — a completed trip. A summary on a ride still ahead would say
// payment "was not taken online" over a card hold that is very much on
// the card. Every other row opens the trip in My trips instead.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../Icon";
import TripReceipt from "../trips/TripReceipt";
import { fareUsdOf, receiptFor, type Ride } from "../trips/TripCard";
import { loadMyRides } from "../../lib/myRides";
import { paymentState, paymentWords, tripState, formatUsd, type PaymentState, type TripState } from "../../lib/tripStatus";
import { arubaDayOf, dayOfMonth, monthShort } from "../../lib/datetime";
import { refFromRideId } from "../../lib/bookingRef";
import { findPlaceByName } from "../../data/places";
import { useStartBooking } from "../../booking/useStartBooking";
import type { BilledTo } from "../../lib/billing";

/** How many rows the profile shows before handing over to My trips. */
export const HISTORY_ROWS = 5;

type Entry = { ride: Ride; state: TripState; pay: PaymentState };

function involvesMoney(e: Entry): boolean {
  if (e.pay !== "with_driver") return true;
  return e.state.placement === "past" || e.state.placement === "cancelled";
}

const pickupMs = (e: Entry) => (e.state.pickupAt ? Date.parse(e.state.pickupAt) : NaN);
/** Most recent first, undated last. */
const latest = (a: Entry, b: Entry) => (pickupMs(b) || 0) - (pickupMs(a) || 0);

/** "12 Nov 2026" — a history spans years, so the year stays. */
function dateOf(pickupAt: string | null): string | null {
  const day = arubaDayOf(pickupAt);
  if (!day) return null;
  return `${dayOfMonth(day)} ${monthShort(day)} ${day.slice(0, 4)}`;
}

/** The catalogue's short name where it has one: "Queen Beatrix Airport",
    not the full "Queen Beatrix International Airport", in a one-line row. */
function placeShort(name: string): string {
  const p = findPlaceByName(name);
  return p?.short ?? p?.name ?? name;
}

function Skeleton() {
  return (
    <div className="pf-hist-sk" role="status">
      <span className="sr-only">Loading your payments…</span>
      {[0, 1, 2].map((i) => (
        <span key={i} className="pf-hist-sk-row" aria-hidden="true">
          <span className="pf-sk pf-sk-a" /><span className="pf-sk pf-sk-b" />
        </span>
      ))}
    </div>
  );
}

export default function PaymentHistory({ accountId, billing }: { accountId: string; billing: BilledTo | null }) {
  const startBooking = useStartBooking();
  const [rides, setRides] = useState<Ride[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [reloadKey, setReloadKey] = useState(0);
  const [receipt, setReceipt] = useState<Ride | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    void loadMyRides(accountId).then((res) => {
      if (!alive) return;
      // Failed is failed: the list stays unknown, and the guest is told
      // so — never "No payments yet" over a read that did not happen.
      if (res.ok) { setRides(res.rides); setLoadedAt(Date.now()); } else setFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [accountId, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  if (loading && !rides) return <Skeleton />;

  if (failed && !rides) {
    return (
      <div className="pf-hist-note" role="alert">
        <p className="pf-hist-note-h">We couldn&rsquo;t load your payments.</p>
        <p className="pf-hist-note-p">The connection dropped or something failed on our side. Nothing about your bookings has changed.</p>
        <button type="button" className="sp-link" onClick={retry} disabled={loading}>
          {loading ? "Trying again…" : "Try again"}
        </button>
      </div>
    );
  }

  const entries = (rides ?? [])
    .map((ride) => ({ ride, state: tripState(ride, loadedAt), pay: paymentState(ride) }))
    .filter(involvesMoney)
    .sort(latest);

  if (entries.length === 0) {
    return (
      <div className="pf-hist-note">
        <p className="pf-hist-note-h">No payments yet.</p>
        <p className="pf-hist-note-p">Your receipts will be here after your first ride.</p>
        <button type="button" className="sp-link" onClick={() => startBooking()}>Book a transfer</button>
      </div>
    );
  }

  const shown = entries.slice(0, HISTORY_ROWS);

  return (
    <>
      {/* A refresh that failed behind rows already shown says so, rather
          than passing old rows off as current. */}
      {failed && (
        <p className="pf-hist-stale" role="alert">
          Couldn&rsquo;t refresh. <button type="button" className="sp-link" onClick={retry}>Try again</button>
        </p>
      )}
      <ul className="pf-hist" aria-label="Recent payments">
        {shown.map(({ ride, state, pay }) => {
          const ref = ride.booking_ref ?? refFromRideId(ride.id);
          const fare = fareUsdOf(ride);
          const words = paymentWords(pay, state.placement);
          const date = dateOf(state.pickupAt) ?? "Date not recorded";
          const completed = state.status === "completed";
          const go = completed ? (pay === "paid" ? "Receipt" : "Summary") : "View trip";
          const body = (
            <>
              <span className="pf-hist-main">
                <span className="pf-hist-route">
                  {placeShort(ride.pickup_location)}
                  <span className="pf-hist-to" aria-hidden="true"> → </span>
                  <span className="sr-only"> to </span>
                  {placeShort(ride.dropoff_location)}
                </span>
                <span className="pf-hist-meta">
                  <span>{date}</span>
                  <span className="pf-hist-ref"><span className="sr-only">, booking </span>{ref}</span>
                </span>
              </span>
              <span className="pf-hist-money">
                {fare > 0 && <span className="pf-hist-amt"><span className="sr-only">, {words.total} </span>{formatUsd(fare)}</span>}
                <span className={`pf-hist-st pay-${pay}`}><span className="sr-only">, </span>{words.label}</span>
              </span>
              <span className="pf-hist-go">
                <span className="pf-hist-go-t"><span className="sr-only">, </span>{go}</span>
                <span className="pf-hist-chev" aria-hidden="true"><Icon name="chevron-left" size={16} /></span>
              </span>
            </>
          );
          return (
            <li key={ride.id}>
              {completed ? (
                <button type="button" className="pf-hist-row" onClick={() => setReceipt(ride)}>{body}</button>
              ) : (
                <Link className="pf-hist-row" to={`/trips?show=${state.placement}`}>{body}</Link>
              )}
            </li>
          );
        })}
      </ul>
      <p className="pf-hist-all">
        <Link className="sp-link" to="/trips">View all in My trips</Link>
        {entries.length > HISTORY_ROWS && <span className="pf-hist-count">{entries.length} payments in all</span>}
      </p>

      {receipt && (
        <TripReceipt onClose={() => setReceipt(null)} billing={billing} {...receiptFor(receipt, Date.now())} />
      )}
    </>
  );
}
