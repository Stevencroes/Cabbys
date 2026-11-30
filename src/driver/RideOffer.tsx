// The incoming-ride offer.
//
// A card at the bottom of a list is not an offer — a driver in a mount
// will never see it. When a new unclaimed ride appears while they're
// online, it takes the screen, rings, and counts down. Twenty seconds is
// long enough to read a route and decide, short enough that a pinned
// phone doesn't hold a job hostage.
//
// What changed, and why:
//
//  · It rings until it is answered. It used to chime once on the way in,
//    which with the radio on was easy to miss entirely; now the chime
//    repeats softly every four seconds (and the phone buzzes, where the
//    platform allows) until the driver accepts, passes, or it lapses —
//    five times at most in an offer's twenty seconds (lib/chime.ts).
//  · It is a sheet from the bottom edge, not a card in the middle: Accept
//    sits where a thumb already is on a phone in a mount. On a desk it
//    centres, as a dialog should.
//  · It is drawn in ink, the way the next-job ticket is — the two surfaces
//    in the portal that mean "this, now" — with the time left as a bar
//    draining across its top edge and as a number beside it. The ring it
//    had was a 52px dial a driver had to focus on to read.
//
// Letting it lapse is not a refusal: the ride stays in the pool for
// whoever wants it, and this driver gets a minute and a half more on the
// grace bar (useRideOffers).
import { useEffect, useRef, useState } from "react";
import { jobDateShort, jobFacts, jobTime, relativeWhen } from "./JobCard";
import { meetingPointFor } from "../data/meetingPoints";
import { startRinging } from "./lib/chime";
import type { OpenJob } from "./lib/driver";

/** Seconds an offer stands before it lapses back to the pool. */
export const OFFER_SECONDS = 20;

interface RideOfferProps {
  job: OpenJob;
  onAccept: () => void;
  onDismiss: () => void;
  busy?: boolean;
  /** the reason a claim just failed, shown in place of the countdown */
  refused?: string | null;
}

export default function RideOffer({ job, onAccept, onDismiss, busy, refused }: RideOfferProps) {
  const [left, setLeft] = useState(OFFER_SECONDS);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const sheet = useRef<HTMLDivElement>(null);

  // Rings from the moment it lands until the driver answers: a tap on
  // Accept (busy), a refusal on screen, or the offer going away. Silence
  // is never left to a timer that might not fire.
  const answered = Boolean(busy || refused);
  useEffect(() => {
    if (answered) return;
    return startRinging();
  }, [job.id, answered]);

  useEffect(() => {
    setLeft(OFFER_SECONDS);
    const started = Date.now();
    const t = setInterval(() => {
      const remaining = OFFER_SECONDS - Math.floor((Date.now() - started) / 1000);
      setLeft(remaining);
      if (remaining <= 0) {
        clearInterval(t);
        dismiss.current();
      }
    }, 250);
    return () => clearInterval(t);
  }, [job.id]);

  // Focus moves into the offer, so a screen reader announces it and a
  // keyboard's next Tab is Accept. Onto the sheet, not onto Accept itself:
  // a focused button wears its ring, and on a phone that drew a halo round
  // Accept before anyone had touched anything. Escape passes, as the
  // button does.
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, [job.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") dismiss.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const secs = Math.max(left, 0);
  const meta = jobFacts(job);
  // Where the car actually stops, decided before accepting rather than
  // discovered on arrival. Anything a driver would otherwise open a
  // second screen for has to be on the one read under a twenty-second
  // clock.
  const meet = meetingPointFor(job.pickup);

  return (
    <div className="drv-offer" role="dialog" aria-modal="true" aria-labelledby="drv-offer-h" aria-describedby="drv-offer-pay">
      <div ref={sheet} tabIndex={-1} className={`drv-offer-in${refused ? " refused" : ""}`}>
        {/* the time left, as a bar that drains across the top edge */}
        {!refused && (
          <span className="of-time" aria-hidden="true">
            <span style={{ transform: `scaleX(${secs / OFFER_SECONDS})` }} />
          </span>
        )}

        <div className="of-head">
          <h2 id="drv-offer-h" className="of-k">New ride</h2>
          {refused ? (
            <span className="drv-chip alert">Refused</span>
          ) : (
            <span className="of-secs" role="timer" aria-live="off" aria-label={`${secs} seconds left`}>
              <b className="num">{secs}</b>s
            </span>
          )}
        </div>

        {/* Named, the way the pool names it. A bare figure the size of
            this one, on a screen that has taken over the phone, is the
            easiest number in the app to read as the fare. */}
        <p className="of-pay" id="drv-offer-pay">
          <span className="of-pk">You earn</span>
          <span className="of-pv num">{job.payoutUsd != null ? `$${Math.round(job.payoutUsd)}` : "—"}</span>
        </p>
        {/* The day, not just the clock. "7:10 AM" with no date is how a
            driver accepts tomorrow's airport run believing it is this
            morning's. */}
        <p className="of-when">
          <span className="num">{jobTime(job.scheduledAt)}</span>
          {[jobDateShort(job.scheduledAt), relativeWhen(job.scheduledAt)].filter(Boolean).map((s) => (
            <span key={s}>{s}</span>
          ))}
        </p>

        <div className="of-route">
          <div className="of-stop a">
            <span className="of-pin" aria-hidden="true" />
            <div>
              <div className="of-place">{job.pickup || "—"}</div>
              {meet && <div className="of-sub">{meet.at}</div>}
            </div>
          </div>
          <div className="of-stop b">
            <span className="of-pin" aria-hidden="true" />
            <div><div className="of-place">{job.dropoff || "—"}</div></div>
          </div>
        </div>

        {meta.length > 0 && (
          <ul className="of-facts">
            {meta.map((f) => <li key={f} className={/child seat/.test(f) ? "seat" : undefined}>{f}</li>)}
          </ul>
        )}

        {refused && <p className="of-refused" role="alert">{refused}</p>}

        <div className="of-acts">
          {/* After a refusal there is no Accept: the reasons claim_ride
              gives (offline, wrong car, not approved) would refuse it again. */}
          {!refused && (
            <button type="button" className="of-accept" onClick={onAccept} disabled={busy}>
              {busy ? "Taking it…" : "Accept"}
            </button>
          )}
          <button type="button" className="of-pass" onClick={onDismiss} disabled={busy}>
            {refused ? "Close" : "Not this one"}
          </button>
        </div>
      </div>
    </div>
  );
}
