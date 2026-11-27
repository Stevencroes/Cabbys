// Support — what needs a person: the people who wrote in, then the board.
//
// TWO LISTS, AND THEY ARE DIFFERENT KINDS OF THING.
//
// The first is an INBOX. Until the owner decided otherwise there was no
// tickets table in this project, and this header said so and said that
// adding one was the owner's call. It was made (docs/support-schema.sql):
// guests and drivers now write in through /support, every message is a row
// in support_requests, and this screen is where they are read. Messages
// are new, in progress or resolved, and an operator moves them — so,
// unlike the second list, these DO get closed, by a person, on purpose.
// Each one opens on its own screen (SupportMessage.tsx), the board's rule
// that nothing on a list expands in place.
//
// The second is the attention list, unchanged: state that already says
// something is wrong — an unassigned 6am airport run, a driver who never
// tapped "on my way", one driver on two jobs at the same hour, a cancelled
// booking with a hold still on the card — derived at read time by
// src/admin/lib/attention.ts. NOTHING THERE CAN BE DISMISSED. An item goes
// when the thing it is about is fixed, and not before: an alert you can
// wave away is one you will wave away at 5am. Having an inbox beside it
// does not change that, and the two are kept visibly apart so nobody
// looks for a "resolve" button on a ride that has no driver.
//
// Messages come first. A derived item is about a booking; a message is a
// person, who has already been told a human will answer.
//
// The grades and statuses are words before they are colours — each row
// says its own in a pill, and the tint is the second signal, never the
// only one.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useBoard } from "../BoardContext";
import { SEVERITY_LABEL, type Severity } from "../lib/attention";
import { INBOX_LIMIT, receivedAgo, type SupportRequest } from "../lib/supportInbox";
import { STATUS_LABEL, topicLabel, type SupportStatus } from "../../lib/supportRequest";
import AttentionList from "../AttentionList";
import { Chip, Empty, Head, Section, Skeleton, Unreadable, type Tone } from "../ui";

type Filter = Severity | "all";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "now", label: SEVERITY_LABEL.now },
  { key: "soon", label: SEVERITY_LABEL.soon },
  { key: "watch", label: SEVERITY_LABEL.watch },
];

type Box = "open" | SupportStatus;

const BOXES: { key: Box; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "new", label: STATUS_LABEL.new },
  { key: "in_progress", label: STATUS_LABEL.in_progress },
  { key: "resolved", label: STATUS_LABEL.resolved },
];

/** The pill's tone, keyed to the board's existing tones: a message nobody
    has picked up is the pink "has a deadline" one, the same as a ride
    nobody is driving. */
export const STATUS_TONE: Record<SupportStatus, Tone> = { new: "warn", in_progress: "", resolved: "done" };

const isUrgent = (m: SupportRequest) => m.topic === "no_show" && m.status !== "resolved";

const inBox = (m: SupportRequest, b: Box) => (b === "open" ? m.status !== "resolved" : m.status === b);

/** One line of the message, for the list. The whole of it is one click away. */
function excerpt(s: string): string {
  const line = s.replace(/\s+/g, " ").trim();
  return line.length > 140 ? `${line.slice(0, 139)}…` : line;
}

export function SupportRow({ m, now }: { m: SupportRequest; now: number }) {
  const urgent = isUrgent(m);
  const tone = STATUS_TONE[m.status];
  return (
    <Link className={`adm-row adm-sprow tone-${tone || "plain"}`} to={`/admin/support/${m.id}`}>
      <span className="adm-rtime">
        {receivedAgo(m.createdAt, now)}
        <small>{m.ref}</small>
      </span>
      <span className="adm-rmain">
        <span className="a">
          {urgent && <b className="adm-warnword">Urgent · </b>}
          {topicLabel(m.topic, m.role)}
        </span>
        <span className="b">
          {m.name} · {m.role === "driver" ? "Driver" : "Guest"}{m.bookingRef ? ` · ${m.bookingRef}` : ""}
        </span>
      </span>
      <span className="adm-rmain">
        <span className="a">{excerpt(m.message)}</span>
        <span className="b">{m.adminNote ? `Note: ${excerpt(m.adminNote)}` : m.email ?? m.phone ?? "Signed in, no address given"}</span>
      </span>
      <span className="adm-rend"><Chip tone={tone}>{STATUS_LABEL[m.status]}</Chip></span>
    </Link>
  );
}

export default function Support() {
  const { attention, ridesError, loading, refresh, support, supportError, supportMissing } = useBoard();
  const [filter, setFilter] = useState<Filter>("all");
  const [box, setBox] = useState<Box>("open");
  const now = Date.now();

  const counts = useMemo(
    () => FILTERS.reduce<Record<Filter, number>>((acc, f) => {
      acc[f.key] = f.key === "all" ? attention.length : attention.filter((a) => a.severity === f.key).length;
      return acc;
    }, { all: 0, now: 0, soon: 0, watch: 0 }),
    [attention],
  );

  const boxCounts = useMemo(
    () => BOXES.reduce<Record<Box, number>>((acc, b) => {
      acc[b.key] = support.filter((m) => inBox(m, b.key)).length;
      return acc;
    }, { open: 0, new: 0, in_progress: 0, resolved: 0 }),
    [support],
  );

  const shown = filter === "all" ? attention : attention.filter((a) => a.severity === filter);
  const urgent = counts.now;
  // A guest with no driver first, whatever its age — they are standing
  // somewhere now. Then new before in progress, and within each the one
  // who has waited longest, who is the next one to answer.
  const rank = (m: SupportRequest) => (isUrgent(m) ? 0 : m.status === "new" ? 1 : 2);
  const messages = support
    .filter((m) => inBox(m, box))
    .sort((a, b) =>
      box === "resolved"
        ? Date.parse(b.resolvedAt ?? b.createdAt) - Date.parse(a.resolvedAt ?? a.createdAt)
        : rank(a) - rank(b) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const unread = boxCounts.new;

  return (
    <div className="adm-view">
      <div className="adm-pad">
        <Head
          kick="Support"
          title={<>What needs <em>you.</em></>}
          lead="Messages from guests and drivers first — each of them has been told a person will answer. Then everything the board itself says is wrong, which goes away only when the thing it is about is fixed."
        />

        {/* ── the inbox ── */}
        <Section
          title={unread > 0 ? `${unread} new ${unread === 1 ? "message" : "messages"}` : "Messages"}
          aside={!supportError && !loading ? (
            <span>{support.length >= INBOX_LIMIT ? `The latest ${INBOX_LIMIT}` : `${support.length} in total`}</span>
          ) : undefined}
        >
          {supportError ? (
            <Unreadable
              what="support inbox"
              detail={supportError}
              reassure={supportMissing
                ? "Nobody's message is being lost in silence — while this is missing, the Report a problem page tells people the form isn't switched on and hands them WhatsApp and email instead."
                : "Messages sent through Report a problem may still be arriving — this board just can't read them. An empty inbox here would mean 'we couldn't look', not 'nobody wrote'."}
              cause={supportMissing
                ? "The table it reads doesn't exist yet: run docs/support-schema.sql in the Supabase SQL editor (after docs/admin-schema.sql)."
                : "The most likely reason is that docs/support-schema.sql hasn't been run on this project, or was run before docs/admin-schema.sql, so there's no policy admitting an admin to it."}
              onRetry={() => void refresh()}
            />
          ) : loading ? (
            <Skeleton rows={3} />
          ) : support.length === 0 ? (
            <Empty
              line="Nobody has written in."
              hint="When a guest or a driver uses the Report a problem page, their message lands here — with the booking linked if they gave one — and is emailed to the team."
            />
          ) : (
            <>
              <div className="adm-seg" role="group" aria-label="Filter messages by status">
                {BOXES.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    className={box === b.key ? "on" : ""}
                    aria-pressed={box === b.key}
                    onClick={() => setBox(b.key)}
                  >
                    {b.label}<b>{boxCounts[b.key]}</b>
                  </button>
                ))}
              </div>
              {messages.length === 0 ? (
                <Empty
                  line={box === "open" ? "Every message has been dealt with." : `Nothing under "${BOXES.find((b) => b.key === box)!.label}".`}
                  hint={box === "open" ? "Resolved messages are under Resolved." : "Try another status — the inbox itself isn't empty."}
                />
              ) : (
                <div className="adm-list">
                  {messages.map((m) => <SupportRow key={m.id} m={m} now={now} />)}
                </div>
              )}
            </>
          )}
        </Section>

        {/* ── the board's own state ── */}
        <Section
          title={ridesError || loading ? "What the board says" : urgent > 0 ? `${urgent} happening now` : "Nothing urgent on the board"}
          aside={!ridesError && !loading && attention.length > 0 ? <span>{attention.length} in total</span> : undefined}
        >
          {ridesError ? (
            <Unreadable
              what="rides"
              detail={ridesError}
              reassure="Nothing is on fire that wasn't already — this list is worked out from the rides table, and the board can't read it. An empty list here would mean 'we couldn't look', not 'all clear'."
              onRetry={() => void refresh()}
            />
          ) : loading ? (
            <Skeleton rows={4} />
          ) : attention.length === 0 ? (
            // The best answer in the portal, and it should look like it —
            // not like a feature that failed to load. It speaks for the
            // board only: "Nothing needs you." sat directly under unread
            // messages from guests and contradicted them.
            <Empty
              line="The board is clear."
              hint="Every ride on the board has a driver, nobody is late off the mark, no driver is double-booked, and no cancelled booking is holding money. This list fills itself back in the moment that stops being true."
            />
          ) : (
            <>
              <div className="adm-seg" role="group" aria-label="Filter by urgency">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={filter === f.key ? "on" : ""}
                    aria-pressed={filter === f.key}
                    onClick={() => setFilter(f.key)}
                  >
                    {f.label}<b>{counts[f.key]}</b>
                  </button>
                ))}
              </div>
              {shown.length === 0 ? (
                <Empty
                  line={`Nothing under "${FILTERS.find((f) => f.key === filter)!.label}".`}
                  hint="Try another grade — the list itself isn't empty."
                />
              ) : (
                <AttentionList items={shown} />
              )}
              {/* Said once, under the list it is about, so nobody goes
                  looking for a close button that was never there. */}
              <p className="adm-fine">
                These have nothing to archive. Each is the board's own state read back as a job, and it
                goes when the ride, driver or payment it is about is put right. Messages above are
                different: a person wrote them, and a person marks them resolved.
              </p>
            </>
          )}
        </Section>
      </div>
    </div>
  );
}
