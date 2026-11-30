// The job that matters most right now, as a dispatch ticket.
//
// It used to be a white card with a tinted band, the same weight as every
// other card under it, and its only action was "Open the job" — so the
// three things a driver does with the next job between two rides (get
// directions, ring or message the guest, look at the details) were each
// two screens away. Now:
//
//  · It is the one dark surface in the portal. Ink, with white figures:
//    in a car at noon the brightest screen is still competing with the
//    sun, and a white card on a white page is the first thing to wash
//    out. Nothing else is drawn dark, so the eye lands here first.
//  · The time is the figure, the size of a departure board's, with the
//    countdown beside it.
//  · The actions are on it, at thumb height and 56px tall: Navigate, Call,
//    WhatsApp, and the ride itself. Call and WhatsApp exist only when the
//    ride carries a guest number (an assigned ride does; the pool never
//    does), so nothing is drawn that would do nothing.
//
// The tone is the job's, from THE FOUR STATUS COLOURS: blue in the diary,
// green under way, red late — the word in the band always says it too.
import { Fragment } from "react";
import FlightLine from "./FlightLine";
import DIcon from "./Icons";
import { jobFacts, jobTime, statusChip } from "./JobCard";
import { countdown, payout } from "./Agenda";
import { meetingPointFor } from "../data/meetingPoints";
import { pinPolicyFor } from "../lib/pickupPin";
import { callHref, guestPhone, isAboard, navigateHref, whatsappHref } from "./lib/links";
import type { AssignedJob } from "./lib/driver";

interface NextJobProps {
  job: AssignedJob;
  /** "Today", "Tomorrow", "Friday" — the day it is driven on */
  dayName: string;
  /** minutes until the pickup, negative once it has passed */
  minutes: number;
  onOpen: () => void;
}

export default function NextJob({ job, dayName, minutes, onOpen }: NextJobProps) {
  const running = job.status !== "driver_assigned";
  const late = !running && minutes < 0;
  const tone = running ? "live" : late ? "late" : "next";
  const label = running ? statusChip(job.status).label : late ? "Running late" : "Up next";
  // the band's word already says it is under way; a countdown to a pickup
  // already reached would be noise, so a running job has none
  const when = running ? "" : countdown(minutes);
  const time = jobTime(job.scheduledAt);
  const [clock, meridiem] = time.includes(" ") ? time.split(" ") : [time, ""];
  const aboard = isAboard(job);
  const phone = guestPhone(job);
  const meet = meetingPointFor(aboard ? job.dropoff : job.pickup);
  const facts = jobFacts(job);
  const first = (job.contactName ?? "").trim().split(" ")[0];

  return (
    <section className={`drv-ticket ${tone}`} aria-label={label}>
      <div className="tk-band">
        <span className="tk-state">{label}</span>
        {when && <span className="tk-when">{when}</span>}
      </div>

      <button type="button" className="tk-body" onClick={onOpen}>
        <span className="tk-time">
          <span className="tk-clock">{clock}</span>
          {meridiem && <span className="tk-mer">{meridiem}</span>}
          <span className="tk-day">{dayName}</span>
        </span>

        {/* the route as a line with two stops: where from, where to */}
        <span className="tk-route">
          <span className={`tk-stop a${aboard ? " past" : ""}`}>
            <span className="tk-pin" aria-hidden="true" />
            <span className="tk-place">{job.pickup || "—"}</span>
            {!aboard && meet && <span className="tk-sub">{meet.at}</span>}
          </span>
          <span className={`tk-stop b${aboard ? " now" : ""}`}>
            <span className="tk-pin" aria-hidden="true" />
            <span className="tk-place">{job.dropoff || "—"}</span>
            {aboard && meet && <span className="tk-sub">{meet.at}</span>}
          </span>
        </span>

        {/* the perforation, and below it the stub: the party, and the pay */}
        <span className="tk-stub">
          <span className="tk-party">
            {first && <span className="tk-guest">{first}</span>}
            <span className="tk-facts">
              {/* each fact unbreakable, the space between them outside it —
                  the only place a narrow stub may turn the line (Agenda's
                  Facts does the same) */}
              {facts.map((f, i) => (
                <Fragment key={f}>
                  {i > 0 && " "}
                  <span className={`fx${/child seat/.test(f) ? " seat" : ""}`}>
                    {f}{i < facts.length - 1 ? " ·" : ""}
                  </span>
                </Fragment>
              ))}
            </span>
          </span>
          <span className="tk-pay">
            <span className="tk-pk">You earn</span>
            <span className="tk-pv">{payout(job)}</span>
          </span>
        </span>
      </button>

      {/* What the airline says, when anybody knows — airport pickups only,
          the same rule as the ride screen (pinPolicyFor). */}
      {!aboard && job.flightNumber && pinPolicyFor(job.pickup) === "airport" && (
        <div className="tk-flight">
          <FlightLine flightNumber={job.flightNumber} scheduledAt={job.scheduledAt} />
        </div>
      )}

      {/* Buttons inside the card, not a strip welded to its bottom edge.
          The old row was four cells of one grid with hairline gutters,
          the first filled blue to the card's corner — one rounded corner,
          three square ones, and three label-under-icon cells that read as
          a tab bar. Now: the one thing to do next as a full-width button,
          and the rest as an even row of quieter ones beneath it. */}
      <div className="tk-acts">
        <a className="tk-act go" href={navigateHref(job)} target="_blank" rel="noreferrer">
          <DIcon name="navigate" size={20} />
          <span>Navigate</span>
        </a>
        <div className="tk-more">
          {phone && (
            <a className="tk-act" href={callHref(phone)} aria-label={`Call ${job.contactName || "the guest"}`}>
              <DIcon name="phone" size={18} />
              <span>Call</span>
            </a>
          )}
          {phone && (
            <a
              className="tk-act"
              href={whatsappHref(phone)}
              target="_blank"
              rel="noreferrer"
              aria-label={`WhatsApp ${job.contactName || "the guest"}`}
            >
              <DIcon name="chat" size={18} />
              {/* "Chat" on a 320px phone, where "WhatsApp" fills its third
                  of the row edge to edge; the link's name stays WhatsApp */}
              <span className="tk-long">WhatsApp</span>
              <span className="tk-short" aria-hidden="true">Chat</span>
            </a>
          )}
          <button type="button" className="tk-act" onClick={onOpen}>
            <span>{running ? "Ride" : "Details"}</span>
            <DIcon name="arrow-right" size={18} />
          </button>
        </div>
      </div>
    </section>
  );
}
