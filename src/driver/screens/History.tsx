// History — the receipt drawer, a month at a time.
//
// Drivers open this for one reason: disputes. "I did that Arikok run on
// Tuesday the 17th and I wasn't paid." It used to answer that with one
// list that grew sixty rides at a time — "Show earlier trips", again and
// again, each tap re-reading everything already on screen — so a dispute
// about September meant scrolling through October and November to reach
// it, and the bottom of the list was wherever a driver gave up.
//
// It is built around the MONTH now, because that is the unit a payout is
// argued in:
//
//  · ‹ and › walk the months (PeriodBar, the same control the roster and
//    Earnings use), opening on this one. Each month is one range read
//    (loadCompletedRange / loadCancelledRange) — what that month holds,
//    nothing more, and the month is in the address (?month=2026-09), so
//    opening a ride and coming back lands on the same month.
//  · The month is summed at the top — rides, what they paid the driver,
//    and the average — and drawn as a calendar, each day that had work
//    marked with its count. Tapping a day jumps to it. "Tuesday the 17th"
//    is one tap, not a scroll.
//  · Search finds a place, a car, a guest or a booking reference inside
//    the month. A search that misses offers the month before, keeping the
//    words, because "the Arikok run" is often a month further back than
//    the driver thinks.
//  · Rides are grouped by the day they were booked for, newest first.
//    Cancelled ones stay on their day — the record of what was called off
//    is part of the argument — but drawn quietly, and never counted in a
//    total: a ride that was called off paid nothing.
//
// Money is the driver's pay only, as everywhere in the portal: never the
// guest's fare, never Cabby's share.
//
// Two failures, said as failures. The finished rides could not be read:
// the month is not shown at all, rather than shown empty — "no trips in
// August" over a read that failed is the sentence that starts the
// argument this screen exists to end. Only the cancelled ones failed: the
// month shows, with a line saying the called-off rides are missing.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import RideRow from "../RideRow";
import PeriodBar from "../PeriodBar";
import DIcon from "../Icons";
import { jobTime } from "../JobCard";
import {
  loadCancelledRange, loadCompletedRange, monthBounds,
  type AssignedJob, type DriverProfile,
} from "../lib/driver";
import {
  todayInAruba, arubaDayOf, addMonths, monthDays, dayOfMonth, weekdayShort, weekdayLong, monthShort,
  MONTHS_LONG,
} from "../../lib/datetime";

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

/** "November" — the month's own name, for sentences about it. */
function monthName(iso: string): string {
  return MONTHS_LONG[Number(iso.slice(5, 7)) - 1];
}

/**
 * Does this ride answer what was typed? Deliberately generous: either end
 * of the route, the car, the guest and the booking reference, anywhere in
 * the string. A driver looking for "arikok" should not have to know we
 * filed it as "Arikok National Park".
 */
function matches(job: AssignedJob, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [job.pickup, job.dropoff, job.vehicle, job.bookingRef, job.contactName]
    .some((v) => (v ?? "").toLowerCase().includes(q));
}

/** The day a ride is filed under — the day it was booked for, which is
    the axis the month was read on (see loadCompletedRange). */
const dayOf = (j: AssignedJob) => arubaDayOf(j.scheduledAt) || arubaDayOf(j.completedAt);

interface Month {
  done: AssignedJob[];
  gone: AssignedJob[];
  /** the cancelled rides could not be read — the month is still shown */
  goneFailed: string | null;
}

export default function History({ driver }: { driver: DriverProfile }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = todayInAruba();
  const thisMonth = today.slice(0, 7);
  const raw = params.get("month") ?? "";
  // never ahead of this month: nothing has been driven there yet
  const month = /^\d{4}-\d{2}$/.test(raw) && raw <= thisMonth ? raw : thisMonth;
  const cursor = `${month}-01`;

  const [data, setData] = useState<Month | null>(null);
  /** the finished rides could not be read — not "no trips" */
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stale = false;
    setData(null);
    setFailed(null);
    const { from, to } = monthBounds(cursor);
    void Promise.all([
      loadCompletedRange(driver.id, from, to),
      loadCancelledRange(driver.id, from, to),
    ]).then(([done, gone]) => {
      if (stale) return;
      if (done.error) { setFailed(done.error); return; }
      // A ride called off for a date still AHEAD is not history yet: it is
      // on the roster, marked cancelled, and home says "don't drive to it".
      // Listing it here put tomorrow at the top of a record of the past.
      const now = Date.now();
      const behind = gone.jobs.filter((j) => !j.scheduledAt || new Date(j.scheduledAt).getTime() <= now);
      setData({ done: done.jobs, gone: behind, goneFailed: gone.error });
    });
    return () => { stale = true; };
  }, [driver.id, cursor, attempt]);

  const goMonth = useCallback((iso: string) => {
    const m = iso.slice(0, 7);
    setParams(m === thisMonth ? {} : { month: m }, { replace: true });
  }, [setParams, thisMonth]);

  const found = useMemo(() => {
    const done = (data?.done ?? []).filter((r) => matches(r, query));
    const gone = (data?.gone ?? []).filter((r) => matches(r, query));
    return { done, gone };
  }, [data, query]);

  /** the month's days, newest first, each with its rides newest first */
  const days = useMemo(() => {
    const m = new Map<string, AssignedJob[]>();
    for (const r of [...found.done, ...found.gone]) {
      const d = dayOf(r);
      if (!d) continue;
      const bucket = m.get(d);
      if (bucket) bucket.push(r); else m.set(d, [r]);
    }
    for (const rides of m.values()) {
      rides.sort((a, b) => String(b.scheduledAt ?? "").localeCompare(String(a.scheduledAt ?? "")));
    }
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [found]);

  // the month as a whole, for the summary and the calendar — the search
  // narrows the list, not what the month was
  const allDone = data?.done ?? [];
  const earned = allDone.reduce((s, r) => s + (r.payoutUsd ?? 0), 0);
  const perDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of allDone) {
      const d = dayOf(r);
      if (d) m.set(d, (m.get(d) ?? 0) + 1);
    }
    return m;
    // allDone is data.done; the month's read is what changes it
  }, [data]);
  const busiest = Math.max(0, ...perDay.values());

  /** jump to a day in the list, and put focus on its heading */
  function jump(d: string) {
    setQuery("");
    // after the search clears and the list re-renders with every day
    requestAnimationFrame(() => {
      const el = list.current?.querySelector<HTMLElement>(`[data-day="${d}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      el.focus({ preventScroll: true });
    });
  }

  const name = monthName(cursor);
  const loading = data === null && failed === null;

  return (
    <div className="drv-view">
      <div className="drv-pad">
        <header className="drv-pagehead">
          <h1 className="drv-hi">History</h1>
          <p className="drv-date">Every ride you've driven, a month at a time.</p>
        </header>

        <div className="drv-cols">
          <aside className="drv-aside drv-hside" aria-label={`${name} at a glance`}>
            <PeriodBar cursor={cursor} period="month" onChange={goMonth} onBack={() => goMonth(today)} latest={today} />

            {failed ? null : (
              <>
                <dl className="drv-msum" aria-busy={loading}>
                  <div>
                    <dt>Rides</dt>
                    <dd>{loading ? "—" : allDone.length}</dd>
                  </div>
                  <div>
                    <dt>You earned</dt>
                    <dd>{loading ? "—" : usd(earned)}</dd>
                  </div>
                  <div>
                    <dt>Per ride</dt>
                    <dd>{loading || allDone.length === 0 ? "—" : usd(earned / allDone.length)}</dd>
                  </div>
                </dl>

                <MonthGrid
                  cursor={cursor}
                  today={today}
                  perDay={loading ? null : perDay}
                  busiest={busiest}
                  onPick={jump}
                />

                <div className="drv-find">
                  <DIcon name="search" size={18} />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${name}`}
                    aria-label={`Search your rides in ${name}`}
                    enterKeyHint="search"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery("")} aria-label="Clear the search"><DIcon name="close" size={18} /></button>
                  )}
                </div>
              </>
            )}
          </aside>

          <div className="drv-main" ref={list}>
            {failed ? (
              // Not "no trips" — the month could not be read at all.
              <div className="drv-empty" role="alert">
                <div className="es">Can't read your rides for {name}.</div>
                <p className="et">
                  Every ride you've driven is still on record — this portal just can't load them.
                  Check your signal, then try again.
                </p>
                <p className="et mono">{failed}</p>
                <button type="button" className="drv-cta ghost" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </button>
              </div>
            ) : loading ? (
              <div className="drv-agenda-load" aria-busy="true">
                <span className="sr-only">Loading {name}.</span>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="sk-row" aria-hidden="true">
                    <span className="sk sk-time" /><span className="sk sk-body" />
                  </div>
                ))}
              </div>
            ) : (
              <>
                {data?.goneFailed && (
                  <div className="drv-refused" role="alert">
                    <div className="rk">Cancelled rides didn't load</div>
                    <p>Everything you drove in {name} is here; a ride that was called off may be missing.</p>
                  </div>
                )}

                {allDone.length === 0 && (data?.gone.length ?? 0) === 0 ? (
                  <div className="drv-empty quiet">
                    <div className="es">No rides in {name}.</div>
                    <button type="button" className="drv-inline go" onClick={() => goMonth(addMonths(cursor, -1))}>
                      Look in {monthName(addMonths(cursor, -1))}
                    </button>
                  </div>
                ) : days.length === 0 ? (
                  // the month is full, this search just missed
                  <div className="drv-empty quiet">
                    <div className="es">Nothing in {name} matches “{query}”.</div>
                    <button type="button" className="drv-inline go" onClick={() => goMonth(addMonths(cursor, -1))}>
                      Look in {monthName(addMonths(cursor, -1))}
                    </button>
                  </div>
                ) : (
                  days.map(([d, rides]) => {
                    const paid = rides.filter((r) => r.status === "completed");
                    return (
                      <section key={d} className="drv-hday" aria-label={`${weekdayShort(d)} ${dayOfMonth(d)} ${monthShort(d)}`}>
                        <h2 className="hd-head" data-day={d} tabIndex={-1}>
                          <span className="hd-d">
                            <span className="hd-n num">{dayOfMonth(d)}</span>
                            <span className="hd-w">{d === today ? "Today" : weekdayLong(d)}</span>
                          </span>
                          <span className="hd-f">
                            {paid.length} ride{paid.length === 1 ? "" : "s"} · {usd(paid.reduce((s, r) => s + (r.payoutUsd ?? 0), 0))}
                          </span>
                        </h2>
                        {rides.map((r) => (
                          <RideRow
                            key={r.id}
                            job={r}
                            mark={jobTime(r.scheduledAt)}
                            off={r.status === "cancelled"}
                            // who and which booking — the two things a payout
                            // dispute is settled with (the car is on the ride)
                            meta={[
                              r.status === "cancelled" ? "Called off" : null,
                              r.contactName,
                              r.bookingRef,
                            ].filter(Boolean).join(" · ")}
                            onOpen={() => navigate(`/drive/ride/${r.id}`)}
                          />
                        ))}
                      </section>
                    );
                  })
                )}

                {days.length > 0 && (
                  <p className="sub foot drv-hend">
                    {query ? `Rides in ${name} that match “${query}”.` : `That's every ride booked for ${name}.`}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface GridProps {
  cursor: string;
  today: string;
  /** rides per day, or null while the month is still loading */
  perDay: Map<string, number> | null;
  busiest: number;
  onPick: (day: string) => void;
}

/**
 * The month as a calendar: one cell a day, Monday first. A day that had
 * work is a button (its count in its label), its ground one of three steps of
 * the blue by how full it was (one hue, light to dark — the dataviz
 * sequential rule); a day without is a plain date, not a control, because
 * a tap there would jump to nothing.
 */
function MonthGrid({ cursor, today, perDay, busiest, onPick }: GridProps) {
  const days = monthDays(cursor);
  const lead = (new Date(`${days[0]}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const step = (n: number) => (busiest <= 1 ? 1 : n / busiest > 0.66 ? 3 : n / busiest > 0.33 ? 2 : 1);
  return (
    <div className="drv-mgrid" role="group" aria-label="Jump to a day">
      {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((w) => <span key={w} className="mg-w" aria-hidden="true">{w}</span>)}
      {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} className="mg-pad" aria-hidden="true" />)}
      {days.map((d) => {
        const n = perDay?.get(d) ?? 0;
        const cls = `mg-d${d === today ? " now" : ""}${d > today ? " ahead" : ""}`;
        return n > 0 ? (
          <button
            key={d}
            type="button"
            className={`${cls} has s${step(n)}`}
            onClick={() => onPick(d)}
            aria-label={`${weekdayShort(d)} ${dayOfMonth(d)}: ${n} ride${n === 1 ? "" : "s"}`}
          >
            <span className="mg-n">{dayOfMonth(d)}</span>
          </button>
        ) : (
          <span key={d} className={cls} aria-hidden="true"><span className="mg-n">{dayOfMonth(d)}</span></span>
        );
      })}
      <p className="mg-key">
        <span className="mg-sw s1" aria-hidden="true" /><span className="mg-sw s2" aria-hidden="true" /><span className="mg-sw s3" aria-hidden="true" />
        Days you drove — the darker, the busier. Tap one to jump to it.
      </p>
    </div>
  );
}
