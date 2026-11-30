// Open pool — first to accept gets the job.
//
// Reads the open_rides VIEW, never the rides table, so route, time, class
// and fare are visible but the guest's name, number and pin are not. Those
// unlock only once the job is theirs.
//
// Accepting calls claim_ride(), which is atomic. Two drivers tapping in the
// same second cannot both win: the loser gets 'already_taken' and their
// card simply leaves. That is a normal outcome, not a failure, so it never
// raises a dialog.
//
// Two orders, because there are two ways a driver picks work and the screen
// used to allow only one. Soonest is the diary question — what can I fit
// before the school run. Best paid is the earnings question — what is the
// best hour I can buy today. Neither is the "right" default; soonest is
// simply the one that matches how the jobs are grouped.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import PoolCard from "../PoolCard";
import { jobDate, jobDateShort, jobTime } from "../JobCard";
import { carFits, claimRide, isImminent, loadOpen, type OpenJob } from "../lib/driver";
import { claimRefusal, useShift } from "../shift";
import { todayInAruba, addDays, arubaDayOf } from "../../lib/datetime";

type Order = "soonest" | "paid";

/** "Today", "Tomorrow", else "Fri 12 Sep". Unscheduled work says so. */
function groupLabel(iso: string | null): string {
  const day = arubaDayOf(iso);
  if (!day) return "No date set";
  const today = todayInAruba();
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  return jobDateShort(iso) || jobDate(iso);
}

export default function Pool() {
  const navigate = useNavigate();
  const { online, toggle, vehicleClass } = useShift();
  const [jobs, setJobs] = useState<OpenJob[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [booked, setBooked] = useState<OpenJob | null>(null);
  const [order, setOrder] = useState<Order>("soonest");
  /**
   * When the list on screen was read, and whether a re-read is running.
   * The pool is a snapshot — it does not move while it is open — and a
   * driver comparing cards for five minutes had no way to know the list
   * was five minutes old, or to ask for a fresh one short of leaving the
   * tab and coming back. The claim already survives a stale card (a taken
   * job leaves quietly); this is for the job that arrived meanwhile.
   */
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [rechecking, setRechecking] = useState(false);

  // A ride just handed back arrives here with its id, because RideDetail
  // navigates the instant release_ride() returns and this query can beat
  // the write home. Claiming already survives that race the same way. The
  // wait is spent only on a load that is owed a specific ride — an ordinary
  // pool load, and every refresh after the first, reads once as before.
  const handback = (useLocation().state as { released?: string } | null)?.released ?? null;
  const owed = useRef<string | null>(handback);

  const refresh = useCallback(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { jobs: rows, error } = await loadOpen();
      const waitingFor = owed.current;
      const there = waitingFor !== null && rows.some((j) => j.id === waitingFor);
      // Last attempt shows whatever the pool really holds. A ride that
      // never comes back is a fact the driver should see, not one to hide
      // behind a spinner — an admin may have reassigned it in that second.
      if (error !== null || waitingFor === null || there || attempt === 2) {
        owed.current = null;
        setFailed(error);
        // Only what this driver's car can serve. The view filters by class
        // once docs/driver-matching-schema.sql has run; this is the same
        // rule here, so a Sprinter booking never sits in a sedan's pool.
        setJobs(rows.filter((j) => carFits(vehicleClass, j)));
        if (error === null) setCheckedAt(Date.now());
        return;
      }
      await new Promise((done) => setTimeout(done, 500));
    }
  }, [vehicleClass]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function recheck() {
    setRechecking(true);
    await refresh();
    setRechecking(false);
  }

  async function accept(job: OpenJob) {
    setBusy(job.id);
    setRefused(null);
    setBooked(null);
    const res = await claimRide(job.id);
    setBusy(null);

    if (res.ok) {
      // A job days out is scheduling, not dispatch: it belongs in the
      // roster, not on the "I'm on my way" screen.
      if (isImminent(job)) navigate(`/drive/ride/${res.rideId}`);
      else { setBooked(job); void refresh(); }
      return;
    }
    if (res.error === "already_taken") {
      // someone was faster — retire the card quietly and resync
      setLeaving((l) => [...l, job.id]);
      setTimeout(() => {
        setJobs((prev) => prev?.filter((j) => j.id !== job.id) ?? null);
        setLeaving((l) => l.filter((id) => id !== job.id));
        void refresh();
      }, 500);
      return;
    }
    // Everything else is a real refusal and must be visible. Silently
    // refreshing here made a failing Accept look like a dead button —
    // the driver taps, nothing moves, and there is nothing to report.
    setRefused(claimRefusal(res.error, res.detail));
    void refresh();
  }

  /**
   * Soonest keeps the day grouping, because the days are the point.
   * Best paid throws the grouping away on purpose: a list sorted by money
   * and then chopped into date headings is sorted by neither.
   */
  const groups = useMemo(() => {
    const list = jobs ?? [];
    if (order === "paid") {
      const sorted = [...list].sort((a, b) => (b.payoutUsd ?? 0) - (a.payoutUsd ?? 0));
      return [["Best paid first", sorted] as const];
    }
    const m = new Map<string, OpenJob[]>();
    for (const j of list) {
      const key = groupLabel(j.scheduledAt);
      const bucket = m.get(key);
      if (bucket) bucket.push(j); else m.set(key, [j]);
    }
    return [...m.entries()].map(([k, v]) => [k, v] as const);
  }, [jobs, order]);

  const count = jobs?.length ?? 0;
  const best = Math.max(0, ...(jobs ?? []).map((j) => j.payoutUsd ?? 0));

  return (
    <div className="drv-view">
      <div className="drv-pad">
        {/* No eyebrow over the title any more ("Open pool · unassigned"):
            the heading says what the screen is, and the one rule a driver
            needs — first to accept gets it — is the line under it. */}
        <header className="drv-pagehead">
          <h1 className="drv-hi">Open rides</h1>
          <p className="drv-date">First to accept gets the job. Only rides your car can take are listed.</p>
        </header>

        {/* No car type on the account: nothing can be matched, so the pool
            stays empty on purpose — said, so it isn't read as no work. */}
        {vehicleClass === null && (
          <div className="drv-refused" role="status">
            <div className="rk">Your car type isn't set yet</div>
            <p>Cabby's sets it when your car is checked. Until then, open rides won't show here.</p>
          </div>
        )}

        {/* Offline: the list stays readable, but nothing can be taken from
            it — claim_ride refuses an offline driver. One way back on. */}
        {!online && vehicleClass !== null && (
          <div className="drv-offbar" role="status">
            <div>
              <p className="ob-k">You're offline</p>
              <p className="ob-v">You can look, but not take. Go online to accept rides.</p>
            </div>
            <button type="button" className="drv-cta green ob-go" onClick={toggle}>Go online</button>
          </div>
        )}

        {booked && (
          <div className="drv-refused ok" role="status">
            <div className="rk">Booked in</div>
            <p>
              {jobDate(booked.scheduledAt)} · {jobTime(booked.scheduledAt)} — it's in your schedule.
            </p>
            <button type="button" className="drv-cta ghost" style={{ marginTop: 12 }}
              onClick={() => navigate("/drive/week")}>
              See it in the week
            </button>
          </div>
        )}

        {refused && (
          <div className="drv-refused" role="alert">
            <div className="rk">Couldn't take that job</div>
            <p>{refused}</p>
          </div>
        )}

        {count > 0 && (
          <div className="drv-poolbar">
            {/* The pool in one line: how many, the best of them, and how
                old the list is — with the way to a fresher one. It was a
                two-tile stat block, a timestamp and a toggle, stacked. */}
            <p className="pb-sum" aria-live="polite">
              <span className="pb-n num">{count}</span>
              <span className="pb-t">
                <span>open for your car</span>
                <span className="pb-s">
                  {best > 0 && <span>Best pays ${Math.round(best)}</span>}
                  {checkedAt !== null && <span>Checked at {jobTime(new Date(checkedAt).toISOString())}</span>}
                </span>
              </span>
              <button type="button" className="drv-inline go pb-re" onClick={() => void recheck()} disabled={rechecking}>
                {rechecking ? "Checking…" : "Refresh"}
              </button>
            </p>

            <div className="drv-views drv-order" role="group" aria-label="Order the pool">
              <button
                type="button" className={order === "soonest" ? "on" : ""}
                aria-pressed={order === "soonest"} onClick={() => setOrder("soonest")}
              >Soonest</button>
              <button
                type="button" className={order === "paid" ? "on" : ""}
                aria-pressed={order === "paid"} onClick={() => setOrder("paid")}
              >Best paid</button>
            </div>
          </div>
        )}

        {jobs === null ? (
          <div className="drv-empty" style={{ paddingTop: 40 }}><p className="et">Checking the pool.</p></div>
        ) : failed ? (
          // Not "empty" — the pool could not be read at all. Said plainly,
          // with the database's own words, because the fix is in Supabase
          // and not on this screen.
          <div className="drv-empty" role="alert">
            <div className="es">Can't reach the pool.</div>
            <p className="et">
              Bookings aren't being blocked — this portal just can't read them. Check your
              signal, then try again.
            </p>
            {/* the fix, for whoever makes it — not a sentence for a driver */}
            <p className="et mono">{failed} · if it persists, run the latest docs/driver-schema.sql</p>
            <button type="button" className="drv-cta ghost" onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        ) : jobs.length === 0 ? (
          <div className="drv-empty">
            <div className="es">Pool's empty.</div>
            <p className="et">Every booked ride already has a driver. New ones land here first.</p>
            <button type="button" className="drv-cta ghost" onClick={() => void recheck()} disabled={rechecking}>
              {rechecking ? "Checking…" : "Check again"}
            </button>
          </div>
        ) : (
          <>
            {groups.map(([day, list]) => (
              <section key={day} aria-label={day}>
                <h2 className="drv-poolday">
                  <span className="pd-k">{day}</span>
                  <span className="pd-n num">{list.length}</span>
                </h2>
                {/* side by side wherever two fit at the width the card
                    was drawn for, rather than one card stretched */}
                <div className="drv-poolgrid">
                  {list.map((j) => (
                    <PoolCard
                      key={j.id}
                      job={j}
                      busy={busy === j.id}
                      disabled={busy !== null}
                      leaving={leaving.includes(j.id)}
                      offline={!online}
                      onAccept={() => void accept(j)}
                    />
                  ))}
                </div>
              </section>
            ))}
            <p className="sub foot" style={{ marginTop: 18 }}>
              No guest names or numbers shown until a job is yours.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
