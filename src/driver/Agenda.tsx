// The roster's pieces: a job as one line of a day, and the two small
// formatters the next-job ticket (NextJob.tsx) shares with it.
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
import { JobLegs, jobFacts, jobTime, type ChipTone } from "./JobCard";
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
