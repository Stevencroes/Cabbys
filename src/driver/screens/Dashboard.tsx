// Home — the shift, not the calendar.
//
// The owner asked whether a booking system's home should be a calendar or
// a full dashboard. For a driver it is the dashboard: the portal is opened
// between two rides, with the engine running, to answer four questions —
// what's next, what's left of today, is there work going, and is anything
// wrong. The roster used to open on a week-wide calendar, so the answer
// to "what's next" was a card above a seven-day strip and a list of every
// day, and the rest of the four had no answer on this screen at all. The
// week is still one tap away (ViewSwitch → /drive/week), whole, with
// every rule it had.
//
// Top to bottom, in the order those questions are asked:
//
//   1. Needs you — a ride called off ahead, a car a guest can't spot,
//      paperwork outstanding, a read that failed. Said first, because
//      each one changes what the driver does next. Empty, it isn't drawn.
//   2. The next job, as a ticket with the actions on it (NextJob).
//   3. Today — what it pays, what's left, and its pickups along a line
//      from the first to the last with now marked on it, then as rows
//      with the gaps between them named.
//   4. The pool — how many open rides fit this car, and the way in,
//      which for an offline driver is the way online.
//   5. The next days, one line each, into the week.
//
// The honesty rules are the roster's: a failed read is said as a failure
// with the database's words, never drawn as an empty day or a $0; an
// empty day is said, not left blank.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import NextJob from "../NextJob";
import ViewSwitch from "../ViewSwitch";
import DIcon from "../Icons";
import { payout } from "../Agenda";
import { jobFacts, jobTime, minutesUntil, shortAirport, shortPlace, statusChip } from "../JobCard";
import {
  carFits, loadAssigned, loadCancelled, loadCompleted, loadOpen, minutesUntilPickup,
  type AssignedJob, type DriverProfile,
} from "../lib/driver";
import { useShift } from "../shift";
import {
  todayInAruba, addDays, arubaDayOf, dayOfMonth, monthShort, weekdayLong, weekdayShort,
  ARUBA_OFFSET_MINUTES, MONTHS_LONG,
} from "../../lib/datetime";

/** The roster's clock moves on its own: "in 12 min" and the now marker
    go stale on a screen left open in a mount. */
const TICK_MS = 30_000;
/** A re-read now and then, for a screen that stays open all shift. */
const REFRESH_MS = 120_000;
/** A gap worth naming. Below this it is just the next job. */
const GAP_MINUTES = 45;

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

function greeting(hourAruba: number): string {
  if (hourAruba < 12) return "Good morning";
  if (hourAruba < 18) return "Good afternoon";
  return "Good evening";
}

/** Minutes past Aruba midnight for an instant. */
function arubaMinutes(ms: number): number {
  const d = new Date(ms + ARUBA_OFFSET_MINUTES * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** "Today", "Tomorrow", else "Wednesday". */
function dayName(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  if (iso === addDays(today, -1)) return "Yesterday";
  return weekdayLong(iso);
}

/** "3h 10m", "45m" — the distance between two pickups. */
function gapLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const at = (j: AssignedJob) => (j.scheduledAt ? new Date(j.scheduledAt).getTime() : NaN);
const byTime = (a: AssignedJob, b: AssignedJob) => String(a.scheduledAt ?? "").localeCompare(String(b.scheduledAt ?? ""));

interface PoolGlance { count: number; best: number; soonest: string | null }

export default function Dashboard({ driver }: { driver: DriverProfile }) {
  const navigate = useNavigate();
  const { online, toggle, vehicleClass, attention } = useShift();
  const [jobs, setJobs] = useState<AssignedJob[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [done, setDone] = useState<AssignedJob[]>([]);
  const [doneFailed, setDoneFailed] = useState<string | null>(null);
  const [gone, setGone] = useState<AssignedJob[]>([]);
  const [goneFailed, setGoneFailed] = useState<string | null>(null);
  const [pool, setPool] = useState<PoolGlance | null>(null);
  const [poolFailed, setPoolFailed] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    const [assigned, completed, cancelled, open] = await Promise.all([
      loadAssigned(driver.id),
      // more than any one day holds; today's earned figure is read from it
      loadCompleted(driver.id, 40),
      loadCancelled(driver.id, 20),
      loadOpen(),
    ]);
    setJobs(assigned.jobs);
    setFailed(assigned.error);
    setDone(completed.jobs);
    setDoneFailed(completed.error);
    setGone(cancelled.jobs);
    setGoneFailed(cancelled.error);
    setPoolFailed(open.error);
    if (!open.error) {
      // only what this car can serve — the pool screen's own rule
      const fits = open.jobs.filter((j) => carFits(vehicleClass, j));
      const ahead = fits.map((j) => j.scheduledAt).filter((s): s is string => Boolean(s)).sort();
      setPool({
        count: fits.length,
        best: Math.max(0, ...fits.map((j) => j.payoutUsd ?? 0)),
        soonest: ahead[0] ?? null,
      });
    }
    setNow(Date.now());
  }, [driver.id, vehicleClass]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    const again = setInterval(() => void refresh(), REFRESH_MS);
    // back from Maps or WhatsApp: read again rather than show what was
    const wake = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(tick); clearInterval(again); document.removeEventListener("visibilitychange", wake); };
  }, [refresh]);

  const today = todayInAruba(now);
  const sorted = useMemo(() => [...(jobs ?? [])].sort(byTime), [jobs]);

  // The one job the ticket is about: in flight, else today's running
  // late, else the next ahead — anywhere ahead, not only today. (The
  // roster's rule, kept: a job still "assigned" from Monday is a ride
  // nobody closed, not one running five days late.)
  const running = sorted.find((j) => j.status !== "driver_assigned") ?? null;
  const overdue = sorted.find((j) => j.status === "driver_assigned"
    && arubaDayOf(j.scheduledAt) === today && (minutesUntil(j.scheduledAt, now) ?? 0) < 0) ?? null;
  const next = sorted.find((j) => j.status === "driver_assigned" && (minutesUntil(j.scheduledAt, now) ?? 0) >= 0) ?? null;
  const focus = running ?? overdue ?? next;

  /** today's work, driven and to drive, with what was called off */
  const todayAll = useMemo(() => {
    const seen = new Set<string>();
    const list: AssignedJob[] = [];
    for (const j of [...(jobs ?? []), ...done, ...gone]) {
      if (seen.has(j.id)) continue;
      if ((arubaDayOf(j.scheduledAt) || arubaDayOf(j.completedAt)) !== today) continue;
      seen.add(j.id);
      list.push(j);
    }
    return list.sort(byTime);
  }, [jobs, done, gone, today]);

  const toGo = todayAll.filter((j) => j.status !== "completed" && j.status !== "cancelled");
  // earned is filed by when it was COMPLETED, as Earnings files it, so the
  // two screens never disagree about what today made
  const earned = done.filter((j) => arubaDayOf(j.completedAt ?? j.scheduledAt) === today)
    .reduce((s, j) => s + (j.payoutUsd ?? 0), 0);
  const stillToDrive = toGo.reduce((s, j) => s + (j.payoutUsd ?? 0), 0);

  /** the next few days that have work, for the line into the week */
  const ahead = useMemo(() => {
    const m = new Map<string, AssignedJob[]>();
    for (const j of jobs ?? []) {
      const d = arubaDayOf(j.scheduledAt);
      if (!d || d <= today) continue;
      const list = m.get(d);
      if (list) list.push(j); else m.set(d, [j]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 3);
  }, [jobs, today]);

  // Cancellations a driver has not driven past yet — the most expensive
  // thing this screen can fail to mention (a 6am airport run called off
  // last night).
  const calledOff = gone
    .filter((j) => (minutesUntilPickup(j, now) ?? -1) > 0)
    .sort(byTime);

  const firstName = (driver.fullName || "Driver").split(" ")[0];
  const openRide = (id: string) => navigate(`/drive/ride/${id}`);

  /* ── needs you ── */
  const needs: { key: string; tone: "alert" | "warn" | "info"; title: string; text: string; go?: () => void; act?: string }[] = [];
  if (calledOff.length > 0) {
    needs.push({
      key: "called",
      tone: "alert",
      title: calledOff.length === 1 ? "A ride was cancelled" : `${calledOff.length} rides were cancelled`,
      text: `${calledOff.slice(0, 2).map((j) => `${dayName(arubaDayOf(j.scheduledAt), today)} ${jobTime(j.scheduledAt)} · ${shortAirport(j.pickup)} → ${shortAirport(j.dropoff)}`).join("; ")}. Don't drive to ${calledOff.length === 1 ? "it" : "them"}.`,
    });
  }
  if (attention.car.length > 0) {
    needs.push({
      key: "car", tone: "warn", title: "Your guests can't spot you",
      text: `Your bookings are missing ${listGaps(attention.car)}. It takes a minute on your profile.`,
      go: () => navigate("/drive/profile"), act: "Fix it",
    });
  } else if (attention.docs.length > 0) {
    needs.push({
      key: "docs", tone: "info", title: "Cabby's is still waiting on your paperwork",
      text: `We don't have ${listGaps(attention.docs)}. Send ${attention.docs.length === 1 ? "it" : "them"} from your profile.`,
      go: () => navigate("/drive/profile"), act: "Send",
    });
  }
  const partial = jobs !== null && !failed ? (doneFailed ?? goneFailed) : null;
  if (partial) {
    needs.push({
      key: "partial", tone: "alert", title: "Part of today didn't load",
      text: doneFailed
        ? "Your finished rides couldn't be read, so today's earned figure may be short. Everything ahead of you is here."
        : "Cancelled rides couldn't be read, so one called off may not show here.",
      go: () => void refresh(), act: "Try again",
    });
  }

  return (
    <div className="drv-view">
      <div className="drv-pad drv-home">
        <header className="drv-homehead">
          <div>
            <h1 className="drv-hi">{greeting(Math.floor(arubaMinutes(now) / 60))}, {firstName}</h1>
            <p className="drv-date">
              {weekdayLong(today)} {dayOfMonth(today)} {MONTHS_LONG[Number(today.slice(5, 7)) - 1]}
              <span className="dt-sep" aria-hidden="true" />
              <span className="num">{jobTime(new Date(now).toISOString())}</span> Aruba
            </p>
          </div>
          <ViewSwitch />
        </header>

        {/* Offline is said where the work is, with the one way back on.
            The pill in the bar says it too; this says what it costs. */}
        {!online && (
          <div className="drv-offbar" role="status">
            <div>
              <p className="ob-k">You're offline</p>
              <p className="ob-v">New rides won't be offered to you, and the pool is read-only.</p>
            </div>
            <button type="button" className="drv-cta green ob-go" onClick={toggle}>Go online</button>
          </div>
        )}

        {needs.length > 0 && (
          <section className="drv-needs" aria-label="Needs you">
            <h2 className="drv-h2">Needs you</h2>
            <ul>
              {needs.map((n) => (
                <li key={n.key} className={`nd ${n.tone}`}>
                  <span className="nd-ic" aria-hidden="true"><DIcon name="alert" size={18} /></span>
                  <span className="nd-body" role={n.tone === "alert" ? "alert" : undefined}>
                    <span className="nd-t">{n.title}</span>
                    <span className="nd-x">{n.text}</span>
                  </span>
                  {n.go && (
                    <button type="button" className="nd-go" onClick={n.go}>
                      {n.act}<DIcon name="chevron-right" size={16} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="drv-cols">
          <div className="drv-main">
            {jobs === null ? (
              <div className="drv-ticket skel" aria-hidden="true">
                <span className="sk sk-band" /><span className="sk sk-fig" />
                <span className="sk sk-line" /><span className="sk sk-line short" />
              </div>
            ) : failed ? (
              // not "nothing booked" — the schedule could not be read at all
              <div className="drv-empty drv-fail" role="alert">
                <div className="es">Can't read your schedule.</div>
                <p className="et">
                  Your jobs may still be assigned — this portal just can't load them. Check your
                  signal, then try again.
                </p>
                <p className="et mono">{failed}</p>
                <button type="button" className="drv-cta ghost" onClick={() => void refresh()}>Try again</button>
              </div>
            ) : focus ? (
              <NextJob
                job={focus}
                dayName={dayName(arubaDayOf(focus.scheduledAt) || today, today)}
                minutes={minutesUntil(focus.scheduledAt, now) ?? 0}
                onOpen={() => openRide(focus.id)}
              />
            ) : (
              // The slot the ticket would fill. Its way forward is the open
              // rides panel beside it — a second "Open the pool" here put
              // the same button on the screen twice.
              <section className="drv-ticket none" aria-label="Nothing booked ahead">
                <p className="tn-t">Nothing booked ahead.</p>
                <p className="tn-x">
                  {online
                    ? "You're online — new rides are offered to you as they come in, or take one from the open rides."
                    : "Go online to be offered rides, or look through the open rides."}
                </p>
              </section>
            )}

            {jobs !== null && !failed && (
              <TodayPanel
                list={todayAll}
                now={now}
                focusId={focus?.id ?? null}
                earned={doneFailed ? null : earned}
                stillToDrive={stillToDrive}
                left={toGo.length}
                onOpen={openRide}
              />
            )}
          </div>

          <aside className="drv-aside" aria-label="Work going, and the days ahead">
            <PoolGlanceCard
              glance={pool}
              failed={poolFailed}
              online={online}
              carSet={vehicleClass !== null}
              today={today}
              onOpen={() => navigate("/drive/pool")}
              onGoOnline={toggle}
            />

            {jobs !== null && !failed && (
              <section className="drv-ahead" aria-label="Coming up">
                <h2 className="drv-h2">Coming up</h2>
                {ahead.length === 0 ? (
                  <p className="ah-none">Nothing booked after today.</p>
                ) : (
                  <ul>
                    {ahead.map(([d, list]) => (
                      <li key={d}>
                        <button type="button" onClick={() => navigate(`/drive/week?day=${d}&view=day`)}>
                          <span className="ah-day">
                            <span className="ah-n">{dayName(d, today)}</span>
                            <span className="ah-d">{weekdayShort(d)} {dayOfMonth(d)} {monthShort(d)}</span>
                          </span>
                          <span className="ah-fig">
                            {list.length} job{list.length === 1 ? "" : "s"} · {usd(list.reduce((s, j) => s + (j.payoutUsd ?? 0), 0))}
                          </span>
                          <DIcon name="chevron-right" size={18} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className="drv-inline go ah-week" onClick={() => navigate("/drive/week")}>
                  See the whole week
                </button>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

/** "your name and your plate", not "your name, your plate". */
function listGaps(gaps: string[]): string {
  if (gaps.length <= 1) return gaps[0] ?? "";
  return `${gaps.slice(0, -1).join(", ")} and ${gaps[gaps.length - 1]}`;
}

interface TodayProps {
  list: AssignedJob[];
  now: number;
  focusId: string | null;
  /** null when finished rides could not be read — not a $0 */
  earned: number | null;
  stillToDrive: number;
  left: number;
  onOpen: (id: string) => void;
}

/**
 * Today, at a glance: what it pays, then its pickups on a line from the
 * first to the last with now marked, then each one as a row.
 *
 * The line plots PICKUP TIMES only. A ride's length is not on record, so
 * drawing jobs as blocks would be inventing where each one ends; a dot at
 * each pickup and the distance between them is what is actually known.
 */
function TodayPanel({ list, now, focusId, earned, stillToDrive, left, onOpen }: TodayProps) {
  const work = list.filter((j) => j.status !== "cancelled" && !isNaN(at(j)));
  const nowMin = arubaMinutes(now);
  const mins = work.map((j) => arubaMinutes(at(j)));
  // the window: an hour either side of the work and of now, whole hours,
  // never narrower than six so a two-job morning isn't stretched edge to edge
  let start = Math.max(0, Math.floor((Math.min(nowMin, ...mins) - 60) / 60) * 60);
  let end = Math.min(1440, Math.ceil((Math.max(nowMin, ...mins) + 60) / 60) * 60);
  if (end - start < 360) {
    end = Math.min(1440, start + 360);
    start = Math.max(0, end - 360);
  }
  const pos = (m: number) => `${((m - start) / (end - start)) * 100}%`;
  const ticks: number[] = [];
  const step = end - start > 720 ? 240 : end - start > 480 ? 180 : 120;
  for (let t = Math.ceil(start / step) * step; t <= end; t += step) ticks.push(t);
  const tickLabel = (t: number) => {
    const h = Math.floor(t / 60) % 24;
    return h === 0 ? "12a" : h === 12 ? "12p" : h < 12 ? `${h}a` : `${h - 12}p`;
  };

  const items: ReactNode[] = [];
  list.forEach((job, i) => {
    const prev = i > 0 ? list[i - 1] : null;
    const gap = prev && !isNaN(at(prev)) && !isNaN(at(job)) && prev.status !== "cancelled"
      ? Math.round((at(job) - at(prev)) / 60_000) : 0;
    if (gap >= GAP_MINUTES) {
      items.push(<li key={`gap-${job.id}`} className="tdy-gap"><span>{gapLabel(gap)} free</span></li>);
    }
    const chip = statusChip(job.status);
    const past = job.status === "completed";
    const off = job.status === "cancelled";
    const isFocus = job.id === focusId;
    items.push(
      <li key={job.id}>
        <button
          type="button"
          className={`tdy-row${past ? " done" : ""}${off ? " off" : ""}${isFocus ? " focus" : ""}`}
          onClick={() => onOpen(job.id)}
        >
          <span className="tr-time">{jobTime(job.scheduledAt)}</span>
          <span className="tr-main">
            <span className="tr-route">{shortPlace(job.pickup)} <span aria-hidden="true">→</span><span className="sr-only">to</span> {shortPlace(job.dropoff)}</span>
            <span className="tr-meta">
              {off ? "Cancelled — don't drive to it" : past ? "Done" : isFocus ? "Next" : jobFacts(job).slice(1).join(" · ") || chip.label}
            </span>
          </span>
          <span className="tr-pay">{payout(job)}</span>
        </button>
      </li>,
    );
  });

  return (
    <section className="drv-todaypanel" aria-label="Today">
      <div className="tdy-head">
        <h2 className="drv-h2">Today</h2>
        <p className="tdy-left">{left === 0 ? "Nothing left to drive" : `${left} left to drive`}</p>
      </div>

      {/* What today pays, split the way a driver counts it: what is
          already earned and what is still on the road. Earned is a dash,
          not $0, when the finished rides could not be read. A day with
          nothing on it and nothing earned says so in one line instead of
          three zeros. */}
      {(list.length > 0 || earned !== 0) && <dl className="tdy-figs">
        <div>
          <dt>Today pays</dt>
          <dd className="big">{earned === null ? "—" : usd(earned + stillToDrive)}</dd>
        </div>
        <div>
          <dt>Earned</dt>
          <dd>{earned === null ? "—" : usd(earned)}</dd>
        </div>
        <div>
          <dt>To drive</dt>
          <dd>{usd(stillToDrive)}</dd>
        </div>
      </dl>}

      {work.length > 0 && (
        <div className="tdy-line" aria-hidden="true">
          <div className="tl-track">
            {work.map((j) => (
              <span
                key={j.id}
                className={`tl-dot${j.status === "completed" ? " done" : ""}${j.id === focusId ? " focus" : ""}${j.status !== "driver_assigned" && j.status !== "completed" ? " live" : ""}`}
                style={{ left: pos(arubaMinutes(at(j))) }}
              />
            ))}
            <span className="tl-now" style={{ left: pos(nowMin) }}><span>Now</span></span>
          </div>
          <div className="tl-ticks">
            {ticks.map((t) => <span key={t} style={{ left: pos(t) }}>{tickLabel(t)}</span>)}
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <p className="tdy-none">Nothing on today.</p>
      ) : (
        <ul className="tdy-list">{items}</ul>
      )}
    </section>
  );
}

interface PoolGlanceProps {
  glance: PoolGlance | null;
  failed: string | null;
  online: boolean;
  carSet: boolean;
  today: string;
  onOpen: () => void;
  onGoOnline: () => void;
}

/**
 * Work going: how many open rides this car can take, the best of them and
 * the soonest — and the way in. Offline, the way in is the way online,
 * because the pool will not let an offline driver accept (claim_ride
 * answers 'offline'). A car type not yet set matches nothing, and that is
 * said rather than shown as an empty pool.
 */
function PoolGlanceCard({ glance, failed, online, carSet, today, onOpen, onGoOnline }: PoolGlanceProps) {
  let body: ReactNode;
  if (!carSet) {
    body = <p className="pg-x">Your car type isn't set yet. Cabby's sets it when your car is checked — until then, open rides won't show.</p>;
  } else if (failed) {
    body = <p className="pg-x">Couldn't check the pool just now. It may still have rides in it.</p>;
  } else if (!glance) {
    body = <p className="pg-x">Checking the pool…</p>;
  } else if (glance.count === 0) {
    body = <p className="pg-x">No open rides for your car right now. New ones are offered to you{online ? "" : " once you're online"}.</p>;
  } else {
    const soon = glance.soonest
      ? `${arubaDayOf(glance.soonest) === today ? "" : `${weekdayShort(arubaDayOf(glance.soonest))} `}${jobTime(glance.soonest)}`
      : null;
    body = (
      <p className="pg-fig">
        <span className="pg-n num">{glance.count}</span>
        <span className="pg-what">
          open ride{glance.count === 1 ? "" : "s"} for your car
          <span className="pg-sub">
            {[glance.best > 0 ? `best pays ${usd(glance.best)}` : null, soon ? `soonest ${soon}` : null].filter(Boolean).join(" · ")}
          </span>
        </span>
      </p>
    );
  }
  return (
    <section className="drv-poolglance" aria-label="Open rides">
      <h2 className="drv-h2">Open rides</h2>
      {body}
      {online || !carSet ? (
        <button type="button" className="drv-cta ghost pg-go" onClick={onOpen}>Open the pool</button>
      ) : (
        <div className="pg-two">
          <button type="button" className="drv-cta green" onClick={onGoOnline}>Go online to take one</button>
          <button type="button" className="drv-inline go" onClick={onOpen}>Look without taking</button>
        </div>
      )}
    </section>
  );
}
