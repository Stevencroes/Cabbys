// Watches the pool for work worth interrupting a driver over.
//
// Only while online — an offline driver is not asked. Only rides seen
// arriving *after* the watch starts: the pool's existing backlog is
// browsing material, not an interruption, so opening the app never
// chimes at a queue of old jobs.
//
// Polls rather than subscribing to Realtime, because Realtime needs the
// rides table added to a publication and this must work on a database
// nobody has configured for it. It stands down while the portal is
// behind another app — see BACKGROUND_GRACE_MS.
import { useCallback, useEffect, useRef, useState } from "react";
import { carFits, claimRide, loadOpen, type OpenJob, type VehicleClass } from "./lib/driver";
import { claimRefusal } from "./shift";
import { alertPermission } from "./lib/notify";

const POLL_MS = 12_000;
/**
 * How long a backgrounded portal keeps polling before it stops.
 *
 * This ran every twelve seconds for as long as a driver was online — a
 * phone in a mount for a ten-hour shift, asking three thousand times, most
 * of them while the screen was off or WhatsApp was in front. An offer is
 * an interruption, and there is nobody to interrupt behind another app.
 *
 * Not stopped the instant the tab hides, because switching to Maps for
 * twenty seconds mid-job is the most normal thing a driver does and
 * dropping the watch for it would be worse than the battery. Two minutes
 * is long enough to cover that and short enough to stop a pocket.
 */
const BACKGROUND_GRACE_MS = 120_000;
/**
 * The same watch, for a driver who has allowed notifications.
 *
 * The two minutes above were set when an offer could only reach somebody
 * looking at the portal, so behind another app there was nobody to
 * interrupt. With notifications on there is: the offer goes to the lock
 * screen and the shade (lib/notify.ts). Ten minutes covers a long Maps
 * session or a coffee; past that the browser has usually suspended the
 * page anyway (iOS does it within seconds), and only server push could
 * reach the driver — which this is not.
 */
const NOTIFYING_GRACE_MS = 600_000;
/**
 * After the 20-second offer lapses, the job stays reachable in a slim bar
 * for another minute and a half. Twenty seconds is the right length for a
 * modal that covers the screen, and the wrong length for a driver in
 * traffic — this is the grace period, not a second chance to be nagged.
 * The ride is still in the pool the whole time; the bar just saves the
 * trip to go find it.
 */
export const GRACE_MS = 90_000;

export interface OfferState {
  offer: OpenJob | null;
  /** the offer that just lapsed, still claimable from the grace bar */
  missed: OpenJob | null;
  busy: boolean;
  refused: string | null;
  /** resolves to the claimed job, or null when it didn't go through */
  accept: (job?: OpenJob) => Promise<OpenJob | null>;
  dismiss: () => void;
  clearMissed: () => void;
  /** a ride the driver came back for — from a notification — put back up */
  reopen: (rideId: string) => void;
  /**
   * How many open rides fit this driver's car, as of the last look. Null
   * when that is not known — offline (nobody is looking), before the first
   * look, or when the pool could not be read — never a 0 that only means
   * "didn't ask".
   */
  openCount: number | null;
}

/**
 * `vehicleClass` — only rides this driver's car can serve are offered. The
 * pool view already filters by class once docs/driver-matching-schema.sql
 * has run; this keeps an offer for a Sprinter off a sedan's screen even
 * before it has, and a driver with no class set is offered nothing.
 */
export function useRideOffers(
  online: boolean,
  vehicleClass: VehicleClass | null = null,
  /** a ride id the portal was opened for (a tapped notification, /drive?offer=) */
  wanted: string | null = null,
): OfferState {
  const [offer, setOffer] = useState<OpenJob | null>(null);
  const [openCount, setOpenCount] = useState<number | null>(null);
  /** the last pool read, so a tapped notification can find its ride */
  const last = useRef<OpenJob[]>([]);
  const want = useRef(wanted);
  /** the offer on screen, readable from a callback without re-creating it */
  const showing = useRef<OpenJob | null>(null);
  showing.current = offer;
  const [missed, setMissed] = useState<OpenJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  /** every ride id already seen, offered, or passed on */
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!online) { setOffer(null); setMissed(null); setOpenCount(null); known.current = null; return; }

    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    /** when the portal last had someone in front of it */
    let seenAt = Date.now();

    const wake = () => {
      if (document.visibilityState !== "visible") return;
      seenAt = Date.now();
      // back in front, and possibly after a long sleep — catch up now
      // rather than at the end of whatever timer is still pending
      clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", wake);

    async function tick() {
      if (stopped) return;
      if (document.visibilityState === "visible") seenAt = Date.now();
      // asleep in a pocket: stand down until something looks at us again
      const grace = alertPermission() === "granted" ? NOTIFYING_GRACE_MS : BACKGROUND_GRACE_MS;
      if (Date.now() - seenAt > grace) return;

      const { jobs: all, error } = await loadOpen();
      if (stopped) return;
      const jobs = all.filter((j) => carFits(vehicleClass, j));
      last.current = jobs;
      // unread is not empty: a failed read leaves the count unknown
      setOpenCount(error ? null : jobs.length);

      if (known.current === null) {
        // first sweep: adopt the backlog silently, offer nothing — except
        // the one ride the driver opened the portal FOR, from a tapped
        // notification. If it has gone (taken, or cancelled) there is
        // nothing to put up, and the pool says what is left.
        known.current = new Set(jobs.map((j) => j.id));
        const asked = want.current ? jobs.find((j) => j.id === want.current) : undefined;
        want.current = null;
        if (asked) setOffer(asked);
      } else {
        const fresh = jobs.find((j) => !known.current!.has(j.id));
        for (const j of jobs) known.current.add(j.id);
        // one at a time — two offers on screen is two decisions at once
        if (fresh) setOffer((cur) => cur ?? fresh);
      }
      timer = setTimeout(() => void tick(), POLL_MS);
    }

    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [online, vehicleClass]);

  // Dismissing hands the job to the grace bar rather than dropping it.
  const dismiss = useCallback(() => {
    setOffer((cur) => { if (cur) setMissed(cur); return null; });
    setRefused(null);
  }, []);

  const clearMissed = useCallback(() => setMissed(null), []);

  /**
   * The driver tapped the notification for this ride. It may still be the
   * offer on screen, it may have lapsed into the grace bar, or the bar may
   * have retired it while they were away — in which case the last pool
   * read still knows it. A ride in none of those is gone, and nothing is
   * put up for it.
   */
  const reopen = useCallback((rideId: string) => {
    if (showing.current) return; // an offer is already up; one decision at a time
    const back = last.current.find((j) => j.id === rideId);
    if (!back) return;
    setOffer(back);
    setMissed((m) => (m?.id === rideId ? null : m));
  }, []);

  // the grace bar retires itself
  useEffect(() => {
    if (!missed) return;
    const t = setTimeout(() => setMissed(null), GRACE_MS);
    return () => clearTimeout(t);
  }, [missed]);

  /** Claim the live offer, or a specific job from the grace bar. */
  const accept = useCallback(async (job?: OpenJob): Promise<OpenJob | null> => {
    const target = job ?? offer;
    if (!target) return null;
    setBusy(true);
    setRefused(null);
    const res = await claimRide(target.id);
    setBusy(false);

    if (res.ok) { setOffer(null); setMissed(null); return target; }
    if (res.error === "already_taken") { setOffer(null); setMissed(null); return null; }
    setRefused(claimRefusal(res.error, res.detail));
    return null;
  }, [offer]);

  return { offer, missed, busy, refused, accept, dismiss, clearMissed, reopen, openCount };
}
