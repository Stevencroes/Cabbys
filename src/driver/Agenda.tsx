// The roster's two pieces: a job as one line of a day, and the job that
// matters most right now, said large.
//
// WHY A ROW AND NOT THE CARD. The roster used to draw every job as the
// full JobCard — chip, clock, two legs, party, fare, each in its own
// shadowed box 170px tall — and a week of fourteen jobs was 2,400px of
// cards that all looked the same, so the shape of a day (two airport runs
// in the morning, nothing until six) had to be worked out by reading
// times off fourteen boxes. A row in a day's list is a third shorter, and
// the list is ONE surface with the time down its left edge, so a day
// reads as a column of times with gaps in it, which is what a driver is
// planning around. The card is still what the pool chooses from; the
// roster has already chosen.
//
// The legs are the card's own (JobLegs), so the pin, the ring and the
// flight line under the airport read exactly as they do everywhere else.
import { Fragment } from "react";
import FlightLine from "./FlightLine";
import DIcon from "./Icons";
import { JobLegs, jobFacts, jobTime, statusChip, type ChipTone } from "./JobCard";
import type { AssignedJob } from "./lib/driver";

/**
 * The party, as a run of facts that only ever breaks BETWEEN them.
 *
 * Joined into one string, a narrow row broke wherever the width ran out,
 * and on a phone that was "6 bags" / "· 1 child seat" — the separator
 * leading the second line and the one fact a driver has to act on before
 * leaving the house set adrift at the start of it. Each fact is
 * unbreakable, the dot ends the fact before it, and a child seat is set
 * in ink rather than grey because it is the only fact here that is a
 * thing to remember to bring.
 */
function Facts({ job }: { job: AssignedJob }) {
  const facts = jobFacts(job);
  if (facts.length === 0) return null;
  return (
    <>
      {facts.map((f, i) => (
        // the space sits OUTSIDE the unbreakable span: a space inside a
        // nowrap element is not a place the line is allowed to turn
        <Fragment key={f}>
          {i > 0 && " "}
          <span className={`fx${/child seat/.test(f) ? " seat" : ""}`}>
            {f}{i < facts.length - 1 ? " ·" : ""}
          </span>
        </Fragment>
      ))}
    </>
  );
}

/** "$38", or a dash for a ride with no payout on record. */
export function payout(job: AssignedJob): string {
  return job.payoutUsd != null ? `$${Math.round(job.payoutUsd)}` : "—";
}

interface AgendaRowProps {
  job: AssignedJob;
  chip: { tone: ChipTone; label: string };
  onOpen: () => void;
}

/**
 * One job, as a line of its day.
 *
 * The chip is left off for the ordinary case — a job booked and not yet
 * near. Fourteen blue "Booked" pills down a week said one thing fourteen
 * times and drowned the two that mattered (Next, Overdue). The row's
 * absence of a chip IS "booked"; every other state still says its word.
 */
export function AgendaRow({ job, chip, onOpen }: AgendaRowProps) {
  const plain = chip.tone === "" && chip.label === "Booked";
  const facts = jobFacts(job).length > 0;
  const cls = [
    "drv-ritem",
    // Keyed on the ride's status, never on the chip's colour — "Overdue"
    // wears the same red as "Cancelled", and a late job is the most
    // urgent thing on the roster, not a dead one (see JobCard).
    job.status === "cancelled" ? "off" : "",
    job.status === "completed" ? "done" : "",
    chip.tone ? `t-${chip.tone}` : "",
  ].filter(Boolean).join(" ");

  return (
    <button type="button" className={cls} onClick={onOpen}>
      <span className="ri-time">{jobTime(job.scheduledAt)}</span>
      <span className="ri-legs"><JobLegs job={job} /></span>
      <span className="ri-pay">{payout(job)}</span>
      {(facts || !plain) && (
        <span className="ri-foot">
          {facts && <span className="ri-meta"><Facts job={job} /></span>}
          {!plain && <span className={`drv-chip ${chip.tone}`}>{chip.label}</span>}
        </span>
      )}
    </button>
  );
}

/** "in 45 min", "in 2h 15m", "tomorrow" — exact while it is close enough
    to set off for, rounder once it is not. relativeWhen rounds to the
    hour at two hours out, which is right for a pool card being compared
    and wrong for the one job a driver is timing their morning against. */
export function countdown(mins: number): string {
  if (mins < 0) {
    const late = -mins;
    return late < 60 ? `${late} min late` : `${Math.floor(late / 60)}h ${late % 60}m late`;
  }
  if (mins < 60) return `in ${mins} min`;
  if (mins < 60 * 18) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `in ${h}h ${m}m` : `in ${h}h`;
  }
  const days = Math.round(mins / 60 / 24);
  return days <= 1 ? "tomorrow" : `in ${days} days`;
}

interface NextUpProps {
  job: AssignedJob;
  /** "Today", "Tomorrow", "Friday" — the day it is driven on */
  dayName: string;
  /** minutes until the pickup, negative once it has passed */
  minutes: number;
  /** jobs still to come on the same day, after this one */
  laterThatDay: number;
  onOpen: () => void;
}

/**
 * The job that matters most right now: the one in flight, else the one
 * running late, else the next one ahead — anywhere ahead, not just inside
 * the week being browsed. A driver reading next Tuesday still needs to
 * know what is coming this afternoon, and before this card the answer was
 * a 16px "Today 2:30 PM" in the fourth of four stat tiles, with no route,
 * no flight and nothing to tap.
 *
 * Its tone is the job's, from THE FOUR STATUS COLOURS: blue in the diary,
 * green under way, red late. The word in the band says the same thing.
 */
export function NextUp({ job, dayName, minutes, laterThatDay, onOpen }: NextUpProps) {
  const running = job.status !== "driver_assigned";
  const late = !running && minutes < 0;
  const tone = running ? "live" : late ? "late" : "next";
  const label = running ? statusChip(job.status).label : late ? "Running late" : "Up next";
  const when = running ? "Under way" : countdown(minutes);
  // The time set as a figure: the hour large, the meridiem small. Split
  // into two runs on purpose — the agenda row below prints the same time
  // as one, and a screen reader hears "2:30 PM" from both.
  const time = jobTime(job.scheduledAt);
  const [clock, meridiem] = time.includes(" ") ? time.split(" ") : [time, ""];
  return (
    <section className={`drv-up ${tone}`} aria-label={label}>
      <button type="button" className="up-hit" onClick={onOpen}>
        <span className="up-band">
          <span className="up-k">{label}</span>
          <span className="up-when">{when}</span>
        </span>
        <span className="up-main">
          <span className="up-time">
            <span className="up-clock">{clock}</span>
            {meridiem && <span className="up-mer">{meridiem}</span>}
            <span className="up-day">{dayName}</span>
          </span>
          <span className="up-legs"><JobLegs job={job} /></span>
          <span className="up-foot">
            <span className="up-meta">
              {jobFacts(job).length > 0 ? <Facts job={job} /> : "—"}
              {laterThatDay > 0 && (
                <span className="up-more">
                  {laterThatDay} more {dayName === "Today" ? "today" : "that day"} after this
                </span>
              )}
            </span>
            <span className="up-pay">
              <span className="up-pk">You earn</span>
              <span className="up-pv">{payout(job)}</span>
            </span>
          </span>
          <span className="up-go">
            Open the job
            <DIcon name="chevron-right" size={18} />
          </span>
        </span>
      </button>
      {/* What the airline says, when anybody knows. Outside the button:
          it is a statement to read, not part of the thing to tap, and it
          draws nothing at all on the ordinary morning nobody has asked. */}
      {job.flightNumber && (
        <div className="up-flight">
          <FlightLine flightNumber={job.flightNumber} scheduledAt={job.scheduledAt} />
        </div>
      )}
    </section>
  );
}
