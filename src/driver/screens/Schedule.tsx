// The roster — a week at a time, Monday to Sunday.
//
// Transfers are pre-booked days ahead, so a driver's work is a diary, not
// a feed. What this screen replaced was three soft buckets — Today,
// Tomorrow, Later — and "Later" is not a day of the week: a driver asked
// to take Saturday's airport run had no way to see what Saturday already
// looked like, and no way to see next week at all.
//
// So the unit here is the WEEK, the one a shift pattern actually has, and
// ‹ and › walk to any of them, backwards into what was driven and forwards
// into what is promised. Read top to bottom, the screen answers the
// questions a driver brings to it between two rides, in the order they
// bring them:
//
//   1. What's next? — the job in flight, else the one running late, else
//      the next one ahead, wherever it falls (Up next, Agenda.tsx). This
//      was a 16px "Today 2:30 PM" in the last of four stat tiles.
//   2. What does the week look like? — seven days in a strip, each with
//      its work as dots, and one line of what the week holds and pays.
//   3. What does each day hold? — an agenda: every day of the week with
//      its jobs as rows down its own clock, the gaps between pickups
//      named, a line where "now" is on today, and an empty day said
//      rather than skipped, because an empty Thursday is information.
//
// The agenda IS the day view, widened. Tapping a day in the strip narrows
// the list to that day (and its own heading, count and money); tapping it
// again, or "See the whole week", widens it back. It used to be two
// different drawings of the same jobs — full cards in the week, cards
// beside a clock rail in the day — and neither showed the shape of a day
// at the size a week needs.
//
// Completed work stays on the roster rather than disappearing from it. A
// day already driven is still part of the week being read — but in the
// CURRENT week those days are folded into one line above today, with
// their count and money on it. On a Saturday the roster used to open on
// Monday, and a driver scrolled past five days of finished work to reach
// the one they were standing in. The fold never hides a job still
// standing: an earlier day with anything not completed or cancelled on
// it (a job left Overdue) keeps the fold open.
//
// "Nothing assigned" is only ever said when the query actually came back
// empty. A failed read says so, with the database's own words — reporting
// both the same way is how this screen sat blank while work was sitting
// in it. That holds for the two supporting reads too: if the finished or
// the cancelled rides cannot be loaded, the screen says the past is
// incomplete instead of drawing those days as free and the week as $0.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { jobTime, minutesUntil, shortAirport, statusChip, type ChipTone } from "../JobCard";
import { AgendaRow, NextUp } from "../Agenda";
import PeriodBar from "../PeriodBar";
import DIcon from "../Icons";
import {
  loadAssigned, loadCancelled, loadCompleted, minutesUntilPickup,
  type AssignedJob, type DriverProfile,
} from "../lib/driver";
import {
  todayInAruba, addDays, arubaDayOf, dayOfMonth, monthShort, weekDays,
  weekStart, weekdayLong, weekdayShort, ARUBA_OFFSET_MINUTES, MONTHS_LONG,
} from "../../lib/datetime";

type View = "week" | "day";

function greeting(hourAruba: number): string {
  if (hourAruba < 12) return "Good morning";
  if (hourAruba < 18) return "Good afternoon";
  return "Good evening";
}

function arubaHourNow(now = Date.now()): number {
  return new Date(now + ARUBA_OFFSET_MINUTES * 60_000).getUTCHours();
}

/** "Today", "Tomorrow", "Yesterday", else "Saturday". */
function dayName(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  if (iso === addDays(today, -1)) return "Yesterday";
  return weekdayLong(iso);
}

/**
 * The date beside the day's name, saying whatever the name didn't. Beside
 * "Today" the weekday is the missing half, so it leads; beside "Thursday"
 * it is the half already said, so the month takes its place. Printing
 * "Thursday · THU 10" is a row using two lines to say one thing.
 */
function daySub(iso: string, today: string): string {
  const named = dayName(iso, today) === weekdayLong(iso);
  return named
    ? `${dayOfMonth(iso)} ${monthShort(iso)}`
    : `${weekdayShort(iso)} ${dayOfMonth(iso)} ${monthShort(iso)}`;
}

/** "3h 10m", "45m" — the distance between two pickups. */
function gapLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "$1,240" — money as every figure on this screen prints it. */
const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

/** A gap worth naming. Below this it is just the next job. */
const GAP_MINUTES = 45;

/** The roster's clock moves on its own: "Next · in 12 min" and the
    line marking now both go stale on a screen left open in a mount. */
const TICK_MS = 30_000;

interface DayListProps {
  list: AssignedJob[];
  /** set on today only: where the "now" line falls */
  now: number | null;
  chipFor: (job: AssignedJob) => { tone: ChipTone; label: string };
  onOpen: (id: string) => void;
}

/**
 * One day's jobs, down its own clock, with the gaps between them.
 *
 * Declared out here rather than inside Schedule. A component defined in a
 * render body is a NEW type on every render, so React throws the whole
 * subtree away and rebuilds it each time the week cursor moves — every
 * row remounted for a state change that touched none of them.
 */
function DayList({ list, now, chipFor, onOpen }: DayListProps) {
  const at = (j: AssignedJob) => (j.scheduledAt ? new Date(j.scheduledAt).getTime() : NaN);
  // the first job still ahead; the "now" line goes in front of it, or
  // after the last job once the whole day is behind the clock
  const ahead = now === null ? -1 : list.findIndex((j) => at(j) > now);
  const nowAt = now === null ? -1 : ahead === -1 ? list.length : ahead;
  const nowLine = (
    <li className="drv-now" key="now">
      <span className="nt">Now · {jobTime(new Date(now ?? 0).toISOString())}</span>
      <span className="nl" aria-hidden="true" />
    </li>
  );

  const items: ReactNode[] = [];
  list.forEach((job, i) => {
    if (i === nowAt) items.push(nowLine);
    const prev = i > 0 ? list[i - 1] : null;
    const gap = prev && !isNaN(at(prev)) && !isNaN(at(job)) ? Math.round((at(job) - at(prev)) / 60_000) : 0;
    // A gap the now line is already sitting in is said by the line —
    // naming both stacks two dividers between the same two rows.
    if (gap >= GAP_MINUTES && i !== nowAt) {
      items.push(
        <li key={`gap-${job.id}`} className="drv-gap">
          <span>{gapLabel(gap)} between pickups</span>
        </li>,
      );
    }
    items.push(
      <li key={job.id}>
        <AgendaRow job={job} chip={chipFor(job)} onOpen={() => onOpen(job.id)} />
      </li>,
    );
  });
  if (nowAt === list.length) items.push(nowLine);

  return <ul className="drv-agenda">{items}</ul>;
}

export default function Schedule({ driver }: { driver: DriverProfile }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [jobs, setJobs] = useState<AssignedJob[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // loadAssigned excludes completed rides, and that's where the money is —
  // a week's total has to come from the completed query or it reads $0
  const [done, setDone] = useState<AssignedJob[]>([]);
  // work that was taken away — on the roster, not silently absent from it
  const [gone, setGone] = useState<AssignedJob[]>([]);
  /**
   * The finished or the cancelled rides could not be read, though the
   * work ahead could. Both errors used to be dropped, so a failed
   * completed read drew every driven day as "Free" and the week as $0
   * earned — a falsehood about money, stated on the screen a driver
   * opens first. The roster ahead is still right, so it still shows.
   */
  const [doneFailed, setDoneFailed] = useState<string | null>(null);
  const [goneFailed, setGoneFailed] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** the current week's finished days, unfolded */
  const [earlierOpen, setEarlierOpen] = useState(false);

  const refresh = useCallback(async () => {
    const [assigned, completed, cancelled] = await Promise.all([
      loadAssigned(driver.id),
      // 120 covers roughly two months of a busy driver's completed work,
      // which is as far back as the ‹ arrow is worth walking
      loadCompleted(driver.id, 120),
      loadCancelled(driver.id),
    ]);
    setFailed(assigned.error);
    setJobs(assigned.jobs);
    setDone(completed.jobs);
    setDoneFailed(completed.error);
    setGone(cancelled.jobs);
    setGoneFailed(cancelled.error);
    setNow(Date.now());
  }, [driver.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  const today = todayInAruba(now);

  // One piece of state carries both questions the screen answers: WHICH
  // day is selected, and — through its Monday — which week is on show.
  // Two params would let them disagree, and a strip highlighting a day
  // that isn't in the week beneath it is worse than no highlight at all.
  const rawDay = params.get("day") ?? "";
  const cursor = /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? rawDay : today;
  const view: View = params.get("view") === "day" ? "day" : "week";
  const days = useMemo(() => weekDays(cursor), [cursor]);

  const go = (day: string, next: View = view) =>
    setParams(
      day === today && next === "week" ? {} : { day, ...(next === "day" ? { view: "day" } : {}) },
      { replace: true },
    );

  /**
   * Every job of the week, filed under the day it is DRIVEN on.
   *
   * Placed by scheduled_at, not completed_at: this is a roster, and a job
   * belongs to its appointment. The EARNED figure below is bucketed the
   * other way round — by completed_at, the way Earnings does it — because
   * a job booked Friday and driven Saturday is Saturday's pay, and the
   * two screens must never disagree about what a week earned. A day's own
   * money, on its heading, is what that day's appointments pay: the
   * figure a driver plans a day around. Same rides, two axes, and each is
   * right for the question being asked of it.
   */
  const byDay = useMemo(() => {
    const m = new Map<string, AssignedJob[]>();
    for (const j of [...(jobs ?? []), ...done, ...gone]) {
      const d = arubaDayOf(j.scheduledAt) || arubaDayOf(j.completedAt);
      if (!d) continue;
      const list = m.get(d);
      if (list) list.push(j); else m.set(d, [j]);
    }
    for (const list of m.values()) {
      list.sort((a, b) => String(a.scheduledAt ?? "").localeCompare(String(b.scheduledAt ?? "")));
    }
    return m;
  }, [jobs, done, gone]);

  /** what was actually earned on a day — completed work only */
  const paidOn = useCallback(
    (d: string) =>
      done
        .filter((j) => arubaDayOf(j.completedAt ?? j.scheduledAt) === d)
        .reduce((s, j) => s + (j.payoutUsd ?? 0), 0),
    [done],
  );

  const jobsOn = (d: string) => byDay.get(d) ?? [];
  /** what a day still ASKS of a driver — a cancelled ride is on the
      roster to be seen, not to be counted as work */
  const liveOn = (d: string) => jobsOn(d).filter((j) => j.status !== "cancelled");
  /** what a day's appointments pay, driven or still to drive */
  const worthOn = (d: string) => liveOn(d).reduce((s, j) => s + (j.payoutUsd ?? 0), 0);
  /** still standing: assigned or under way, not yet completed */
  const openOn = (d: string) => liveOn(d).filter((j) => j.status !== "completed");

  const weekJobs = days.reduce((n, d) => n + liveOn(d).length, 0);
  const weekAny = days.some((d) => jobsOn(d).length > 0);
  const weekPaid = days.reduce((s, d) => s + paidOn(d), 0);
  const weekBooked = days.reduce((s, d) => s + openOn(d).reduce((t, j) => t + (j.payoutUsd ?? 0), 0), 0);

  /**
   * The one job the top of the screen is about. In flight first — the
   * shell's live bar says so too, but this is the screen a driver lands
   * on — then one of today's still assigned and already past its time,
   * then the next one ahead. Anywhere ahead, not only inside the week
   * being browsed.
   */
  const byTime = useMemo(
    () => [...(jobs ?? [])].sort((a, b) => String(a.scheduledAt ?? "").localeCompare(String(b.scheduledAt ?? ""))),
    [jobs],
  );
  const running = byTime.find((j) => j.status !== "driver_assigned") ?? null;
  const next = byTime.find((j) => j.status === "driver_assigned" && (minutesUntil(j.scheduledAt, now) ?? 0) >= 0) ?? null;
  // Today's only. A job still "assigned" from Monday is not running late
  // on Saturday — it is a ride nobody closed, and leading the screen with
  // "5 days late" would bury the real next job under paperwork. It keeps
  // its Overdue chip on its own day, and holds that day's fold open.
  const overdue = byTime.find((j) => j.status === "driver_assigned"
    && arubaDayOf(j.scheduledAt) === today
    && (minutesUntil(j.scheduledAt, now) ?? 0) < 0) ?? null;
  const focus = running ?? overdue ?? next;

  /**
   * Cancellations a driver has not driven past yet.
   *
   * The ones behind them are history and sit quietly on the roster. The
   * ones ahead are the whole point: a 6am airport run called off last
   * night is the single most expensive thing this screen can fail to
   * mention.
   */
  const calledOff = useMemo(
    () => gone
      .filter((j) => (minutesUntilPickup(j, now) ?? -1) > 0)
      .sort((a, b) => String(a.scheduledAt ?? "").localeCompare(String(b.scheduledAt ?? ""))),
    [gone, now],
  );

  const firstName = (driver.fullName || "Driver").split(" ")[0];
  const thisWeek = weekStart(today);
  const onThisWeek = days[0] === thisWeek;

  const openRide = (id: string) => navigate(`/drive/ride/${id}`);

  function chipFor(job: AssignedJob): { tone: ChipTone; label: string } {
    // statusChip already knows "cancelled" is an alert — the roster's own
    // Next/Overdue reasoning only ever applied to work still standing.
    if (job.status !== "driver_assigned") return statusChip(job.status);
    const mins = minutesUntil(job.scheduledAt, now);
    if (mins != null && mins < 0) return { tone: "alert", label: "Overdue" };
    if (next && job.id === next.id && mins != null && mins <= 90) {
      return { tone: "next", label: mins < 60 ? `Next · in ${mins} min` : "Next" };
    }
    return { tone: "", label: "Booked" };
  }

  // The current week's days already behind today, folded into one line —
  // unless one of them still has work standing on it (see the header).
  const earlier = onThisWeek && view === "week" ? days.filter((d) => d < today) : [];
  const earlierStanding = earlier.some((d) => openOn(d).length > 0);
  const foldable = earlier.length > 0 && !earlierStanding;
  const listed = foldable && !earlierOpen ? days.filter((d) => d >= today) : days;
  const earlierJobs = earlier.reduce((n, d) => n + liveOn(d).length, 0);
  const earlierPaid = earlier.reduce((s, d) => s + paidOn(d), 0);

  /** A day's heading — its name, its date, and what it holds and pays. */
  const dayFigures = (d: string) => {
    const n = liveOn(d).length;
    const left = d === today ? openOn(d).length : 0;
    if (n === 0) {
      // a driven day the finished rides could not be read for is not free
      if (d < today && doneFailed) return "Not loaded";
      return "Free";
    }
    const count = d === today && left > 0 && left < n ? `${left} of ${n} left` : `${n} job${n === 1 ? "" : "s"}`;
    return `${count} · ${usd(worthOn(d))}`;
  };

  const partial = doneFailed ?? goneFailed;

  return (
    <div className="drv-view">
      <div className="drv-pad">
        <h1 className="big drv-hello">{greeting(arubaHourNow(now))}, {firstName}.</h1>
        <p className="sub drv-today">
          {weekdayLong(today)} {dayOfMonth(today)} {MONTHS_LONG[Number(today.slice(5, 7)) - 1]} · Aruba time
        </p>

        {/* What's next, and anything called off ahead — the aside: above
            the roster on a phone, beside it on a desk (THE COLUMNS in
            driver.css), so the list keeps a readable width. */}
        <div className="drv-cols">
          <aside className="drv-aside" aria-label="What's next">
            {calledOff.length > 0 && (
              <div className="drv-called" role="alert">
                <div className="ck">{calledOff.length === 1 ? "A ride was cancelled" : `${calledOff.length} rides were cancelled`}</div>
                <ul>
                  {calledOff.slice(0, 3).map((j) => (
                    <li key={j.id}>
                      {dayName(arubaDayOf(j.scheduledAt), today)} {jobTime(j.scheduledAt)} · {shortAirport(j.pickup)} → {shortAirport(j.dropoff)}
                    </li>
                  ))}
                </ul>
                <p>Don't drive to {calledOff.length === 1 ? "it" : "them"}. They stay on your roster, marked cancelled.</p>
              </div>
            )}

            {jobs === null ? (
              <div className="drv-up skel" aria-hidden="true">
                <span className="sk sk-band" />
                <span className="sk sk-fig" />
                <span className="sk sk-line" />
                <span className="sk sk-line short" />
              </div>
            ) : failed ? null : focus ? (
              <NextUp
                job={focus}
                dayName={dayName(arubaDayOf(focus.scheduledAt) || today, today)}
                minutes={minutesUntil(focus.scheduledAt, now) ?? 0}
                laterThatDay={
                  openOn(arubaDayOf(focus.scheduledAt)).filter((j) => j.id !== focus.id
                    && String(j.scheduledAt ?? "") > String(focus.scheduledAt ?? "")).length
                }
                onOpen={() => openRide(focus.id)}
              />
            ) : (
              <div className="drv-up none">
                <p className="un">Nothing booked ahead.</p>
                <p className="ut">
                  {driver.isOnline
                    ? "You're online — new rides come to you. Or take one from the pool now."
                    : "Go online to receive ride offers, or take one from the pool."}
                </p>
                <button type="button" className="drv-cta ghost" onClick={() => navigate("/drive/pool")}>
                  Open the pool
                </button>
              </div>
            )}
          </aside>

          <section className="drv-main" aria-label="Your roster">
            {/* ── the week: walk it, then pick a day out of it ── */}
            <PeriodBar cursor={cursor} onChange={(d) => go(d)} onBack={() => go(today, view)} />

            <div className="drv-week" role="group" aria-label="Days of the week">
              {days.map((d) => {
                // Unread is not empty: with the schedule unreadable, the
                // finished and cancelled rides alone would draw a count —
                // a smaller one than the truth, stated as the truth.
                const n = failed ? 0 : liveOn(d).length;
                const selected = view === "day" && d === cursor;
                const cls = [
                  "wday",
                  selected ? "on" : "",
                  d === today ? "now" : "",
                  d < today ? "past" : "",
                  n === 0 ? "idle" : "",
                ].filter(Boolean).join(" ");
                return (
                  <button
                    key={d}
                    type="button"
                    className={cls}
                    aria-pressed={selected}
                    aria-label={failed
                      ? `${weekdayLong(d)} ${dayOfMonth(d)}`
                      : `${weekdayLong(d)} ${dayOfMonth(d)} — ${n} job${n === 1 ? "" : "s"}`}
                    onClick={() => go(d, selected ? "week" : "day")}
                  >
                    <span className="wl">{weekdayShort(d)}</span>
                    <span className="wn">{dayOfMonth(d)}</span>
                    {/* the day's load as marks, up to three — the exact
                        count is in the label and on the day's heading */}
                    <span className="wc" aria-hidden="true">
                      {Array.from({ length: Math.min(n, 3) }, (_, i) => <span key={i} className="wd" />)}
                    </span>
                  </button>
                );
              })}
            </div>

            {jobs !== null && !failed && (
              <p className="drv-ledger">
                <span><b>{weekJobs}</b> job{weekJobs === 1 ? "" : "s"}</span>
                <span><b>{doneFailed ? "—" : usd(weekPaid)}</b> earned</span>
                {weekBooked > 0 && <span><b>{usd(weekBooked)}</b> still to drive</span>}
              </p>
            )}

            {partial && jobs !== null && !failed && (
              <div className="drv-refused drv-partial" role="alert">
                <div className="rk">Part of your roster didn't load</div>
                <p>
                  {doneFailed && goneFailed
                    ? "Your finished and cancelled rides couldn't be read, so earlier days and the earned figure may be short."
                    : doneFailed
                      ? "Your finished rides couldn't be read, so earlier days and the earned figure may be short."
                      : "Cancelled rides couldn't be read, so one called off may not show here."}
                  {" "}Everything still ahead of you is here.
                </p>
                <p className="why">{partial}</p>
                <button type="button" className="drv-cta ghost" onClick={() => void refresh()}>Try again</button>
              </div>
            )}

            {jobs === null ? (
              <div className="drv-agenda-load" aria-busy="true">
                <span className="sr-only">Loading your schedule.</span>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="sk-row" aria-hidden="true">
                    <span className="sk sk-time" /><span className="sk sk-body" />
                  </div>
                ))}
              </div>
            ) : failed ? (
              // Not "nothing assigned" — the schedule could not be read at all.
              <div className="drv-empty" role="alert">
                <div className="es">Can't read your schedule.</div>
                <p className="et">
                  Your jobs may still be assigned — this portal just can't load them. Check your
                  signal, then try again.
                </p>
                <p className="et mono">{failed} · if it persists, run the latest docs/driver-schema.sql</p>
                <button type="button" className="drv-cta ghost" onClick={() => void refresh()}>
                  Try again
                </button>
              </div>
            ) : view === "day" ? (
              <>
                <div className="drv-dayhead">
                  <div>
                    <div className="dn">{dayName(cursor, today)}</div>
                    <div className="dd">{daySub(cursor, today)}</div>
                  </div>
                  <div className="dp">
                    <span className="dk">{dayFigures(cursor).split(" · ")[0]}</span>
                    {liveOn(cursor).length > 0 && <span className="dv">{usd(worthOn(cursor))}</span>}
                  </div>
                </div>
                {jobsOn(cursor).length > 0 ? (
                  <DayList
                    list={jobsOn(cursor)}
                    now={cursor === today ? now : null}
                    chipFor={chipFor}
                    onOpen={openRide}
                  />
                ) : (
                  // an empty day is information, so it is drawn rather than left blank
                  <div className="drv-free">
                    <p className="fv">{cursor < today ? "Nothing was driven." : "The day is clear."}</p>
                    {cursor >= today && (
                      <button type="button" className="drv-inline go" onClick={() => navigate("/drive/pool")}>
                        Find a ride in the pool
                      </button>
                    )}
                  </div>
                )}
                <button type="button" className="drv-cta ghost drv-allweek" onClick={() => go(cursor, "week")}>
                  See the whole week
                </button>
              </>
            ) : !weekAny ? (
              // With nothing ahead at all, the card above already says so
              // and already holds the way to the pool; saying both twice,
              // 300px apart, is the screen repeating itself. The week's own
              // emptiness is then one line.
              <div className={`drv-empty${focus ? "" : " quiet"}`}>
                <div className="es">{onThisWeek ? "Nothing booked this week." : "That week is clear."}</div>
                {focus && (
                  <>
                    <p className="et">
                      {driver.isOnline
                        ? "You're online. New rides come to you, or claim one from the pool."
                        : "Go online to start receiving job requests."}
                    </p>
                    {cursor >= thisWeek && (
                      <button type="button" className="drv-cta ghost" onClick={() => navigate("/drive/pool")}>
                        Open the pool
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : (
              <>
                {foldable && (
                  <button
                    type="button"
                    className={`drv-earlier${earlierOpen ? " open" : ""}`}
                    aria-expanded={earlierOpen}
                    onClick={() => setEarlierOpen((o) => !o)}
                  >
                    <span className="ek">Earlier this week</span>
                    <span className="ev">
                      {earlierJobs === 0
                        ? (doneFailed ? "Not loaded" : "Nothing driven")
                        : `${earlierJobs} job${earlierJobs === 1 ? "" : "s"} · ${doneFailed ? "—" : usd(earlierPaid)} earned`}
                    </span>
                    <DIcon name="chevron-down" size={18} />
                  </button>
                )}
                {listed.map((d) => {
                  const list = jobsOn(d);
                  return (
                    <section
                      key={d}
                      className={`drv-daysec${d === today ? " now" : ""}${d < today ? " past" : ""}${list.length === 0 ? " idle" : ""}`}
                      aria-label={`${dayName(d, today)}, ${daySub(d, today)}`}
                    >
                      <button type="button" className="drv-dayrow" onClick={() => go(d, "day")}>
                        <span className="dl">
                          <span className="dw">{dayName(d, today)}</span>
                          <span className="dm">{daySub(d, today)}</span>
                        </span>
                        <span className="dr">{dayFigures(d)}</span>
                      </button>
                      {list.length > 0 && (
                        <DayList list={list} now={d === today ? now : null} chipFor={chipFor} onOpen={openRide} />
                      )}
                    </section>
                  );
                })}
                <p className="sub foot drv-hint">
                  Tap a day to see it on its own.
                </p>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
