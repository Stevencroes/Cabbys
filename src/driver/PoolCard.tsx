// A claimable job, laid out for choosing rather than for executing.
//
// The roster's card (JobCard) is read by someone who has already agreed
// to the work: it can be terse, because the decision is behind them. A
// pool card is read by someone deciding, in a car, in daylight, against
// four other cards — and the old one asked them to make that decision out
// of 8.5px uppercase labels and 10px grey sublines. Everything here is a
// step up the type scale and a step up the contrast ladder, and each fact
// gets its own line instead of being joined into one grey run-on.
//
// Three bands, in the order the decision is actually made:
//   when → where → what it pays.
//
// The money band shows one figure: what the driver earns. It used to sit
// over the guest's fare and Cabby's 25%, and the owner asked for both to
// go — a driver deciding on a job is deciding on their pay. The payout is
// the only number, labelled "You earn", so it can't be taken for anything
// else.
import { JobLegs, jobDateShort, jobFacts, jobTime, relativeWhen } from "./JobCard";
import { meetingPointFor } from "../data/meetingPoints";
import type { OpenJob } from "./lib/driver";

interface PoolCardProps {
  job: OpenJob;
  onAccept: () => void;
  busy?: boolean;
  /** another driver got there first — the card leaves rather than blinks */
  leaving?: boolean;
  disabled?: boolean;
  /** offline: no Accept at all — claim_ride would answer 'offline', and
      the pool says how to go online above the list */
  offline?: boolean;
}

export default function PoolCard({ job, onAccept, busy, leaving, disabled, offline }: PoolCardProps) {
  const soon = (job.scheduledAt ? relativeWhen(job.scheduledAt) : "") || "Unscheduled";

  // A departure board, not a form: the time is the column the eye runs
  // down when comparing four cards, so it stands at the left edge at the
  // size of a figure, with the day and "in 2h" under it; the route and the
  // party take the rest; and the money sits on a stub torn off below,
  // beside the one button. (The old card put the time in a grey band
  // across the top, the route in the middle and the pay in a second grey
  // band — three stripes, and nothing to scan down.)
  const time = jobTime(job.scheduledAt);
  const [clock, meridiem] = time.includes(" ") ? time.split(" ") : [time, ""];
  return (
    <article className={`drv-pool${leaving ? " going" : ""}`}>
      <div className="pc-top">
        <div className="pc-when">
          <span className="pw-time num">{clock}{meridiem && <small> {meridiem}</small>}</span>
          <span className="pw-day">{jobDateShort(job.scheduledAt) || "No date"}</span>
          <span className="pw-rel">{soon}</span>
        </div>
        <div className="pc-body">
          <JobLegs job={job} meet={meetingPointFor(job.pickup)?.at} />
          <ul className="pc-facts">
            {jobFacts(job).map((f) => <li key={f} className={/child seat/.test(f) ? "seat" : undefined}>{f}</li>)}
          </ul>
        </div>
      </div>

      <div className="pc-money">
        <div className="pm-fig">
          <span className="pm-k">You earn</span>
          <span className="pm-v">{job.payoutUsd != null ? `$${Math.round(job.payoutUsd)}` : "—"}</span>
        </div>
        {!offline && (
          <button
            type="button"
            className="drv-cta green pc-accept"
            onClick={onAccept}
            disabled={disabled || busy}
          >
            {busy ? "Claiming…" : "Accept"}
          </button>
        )}
      </div>
    </article>
  );
}
