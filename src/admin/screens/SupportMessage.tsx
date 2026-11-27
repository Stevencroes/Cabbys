// One message from /support, and the two things an operator can do to it.
//
// Laid out like the ride screen (RideView.tsx): the thing on the left —
// what they wrote, who they are and how to answer them, the booking it is
// about — and on the right the only controls on the page. Those are
// exactly what admin_update_support_request accepts, a status and a note,
// and nothing that function would refuse is offered: there is no delete,
// because nobody deletes a message (docs/support-schema.sql), and no
// "reply" button that pretends to send — the replies are links that open
// the operator's own mail or WhatsApp, which is how they actually go.
//
// Saves carry the updated_at the screen was showing. If somebody else
// changed the message in the meantime the database refuses with
// 'moved_on', the screen reloads, and the operator reads what was done
// before doing anything — two people answering one guest is the failure an
// inbox exists to prevent.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useBoard } from "../BoardContext";
import {
  loadSupportRequest, receivedAgo, receivedAt, updateSupportRequest, type SupportRequest,
} from "../lib/supportInbox";
import { STATUS_LABEL, SUPPORT_STATUSES, topicLabel, type SupportStatus } from "../../lib/supportRequest";
import { normalizePhone } from "../../lib/contact";
import { Back, Banner, Chip, Fact, Head, Section, Skeleton, Unreadable, type Note } from "../ui";
import { STATUS_TONE } from "./Support";

/** What each status promises the next operator, said under the control. */
const STATUS_MEANS: Record<SupportStatus, string> = {
  new: "Nobody has picked this up yet.",
  in_progress: "Somebody is on it — check the note before you reply as well.",
  resolved: "Answered and done. It leaves the open list; nothing is deleted.",
};

/** The alert email's state, for an operator wondering why it never arrived. */
function alertWords(m: SupportRequest): string | null {
  switch (m.alertStatus) {
    case "sent": return "Emailed to the team.";
    case "pending": return "Not emailed yet — the alert sends within fifteen minutes once RESEND_API_KEY is set in Vercel.";
    case "sending": return "Being emailed now.";
    case "failed": return `The alert email failed${m.alertError ? `: ${m.alertError}` : "."} It's retried on the next run.`;
    default: return null;
  }
}

function Screenframe({ children }: { children: ReactNode }) {
  return <div className="adm-view"><div className="adm-pad">{children}</div></div>;
}

export default function SupportMessage() {
  const { id = "" } = useParams();
  const board = useBoard();
  const fromBoard = board.support.find((m) => m.id === id) ?? null;
  const [fetched, setFetched] = useState<SupportRequest | null | "missing">(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchMissingTable, setFetchMissingTable] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [busy, setBusy] = useState<null | "status" | "note">(null);

  const pull = useCallback(async () => {
    const r = await loadSupportRequest(id);
    setFetchError(r.error);
    setFetchMissingTable(r.missing);
    setFetched(r.error ? null : r.request ?? "missing");
  }, [id]);

  // Only when the board does not already hold it: one older than the
  // inbox's window, reached from a link in an alert email.
  useEffect(() => {
    if (fromBoard) { setFetched(null); setFetchError(null); return; }
    if (board.loading || board.supportError) return;
    void pull();
  }, [fromBoard, board.loading, board.supportError, pull]);

  const m = fromBoard ?? (fetched && fetched !== "missing" ? fetched : null);

  // The note box starts from what is saved, and follows it when somebody
  // else's save reloads the message — keyed on updatedAt, not on every
  // render, or typing would be wiped by the next board refresh.
  useEffect(() => { setDraftNote(m?.adminNote ?? ""); }, [m?.id, m?.updatedAt]);

  const refresh = useCallback(async () => {
    await board.refresh();
    if (!fromBoard) await pull();
  }, [board, fromBoard, pull]);

  // The booking, when the message named one: by the ride the database
  // matched on insert, else by reference among the rides the board holds.
  const ride = useMemo(() => {
    if (!m?.bookingRef && !m?.rideId) return null;
    return board.rides.find((r) => (m.rideId && r.id === m.rideId) || (m.bookingRef && r.bookingRef === m.bookingRef)) ?? null;
  }, [m, board.rides]);

  if (!m) {
    const error = board.supportError ?? fetchError;
    const missing = board.supportError ? board.supportMissing : fetchMissingTable;
    if (error) {
      return (
        <Screenframe>
          <Back to="/admin/support">All messages</Back>
          <Unreadable
            what="message"
            detail={error}
            reassure="The message itself is fine — this board just can't read it."
            cause={missing ? "The table it lives in doesn't exist yet: run docs/support-schema.sql in the Supabase SQL editor." : undefined}
            onRetry={() => void refresh()}
          />
        </Screenframe>
      );
    }
    if (fetched === "missing") {
      return (
        <Screenframe>
          <Back to="/admin/support">All messages</Back>
          <Head kick="Message" title={<>Nothing at <em>this link.</em></>}
            lead="There's no message with this address. The link may be mistyped — messages are never deleted, so it was never here." />
        </Screenframe>
      );
    }
    return <Screenframe><Skeleton rows={3} /></Screenframe>;
  }

  const msg = m;
  const phone = msg.phone ? normalizePhone(msg.phone) : null;
  // wa.me needs a country code, and only a number written with one has it.
  // Without it the link would open somebody else's chat.
  const wa = phone && phone.startsWith("+") ? `https://wa.me/${phone.slice(1)}` : null;
  const subject = `Re: your message to Cabby's (${msg.ref})`;
  const alert = alertWords(msg);
  const noteDirty = draftNote.trim() !== (msg.adminNote ?? "").trim();

  async function save(change: { status?: SupportStatus; note?: string }, what: "status" | "note") {
    setBusy(what);
    const res = await updateSupportRequest(msg.id, change, msg.updatedAt || null);
    setBusy(null);
    if (!res.ok) {
      setNote({ tone: "bad", title: res.movedOn ? "Changed by somebody else" : "That didn't save", body: res.detail });
      void refresh();
      return;
    }
    setNote(
      what === "status"
        ? { tone: "ok", title: `Marked ${STATUS_LABEL[res.status].toLowerCase()}`, body: STATUS_MEANS[res.status] }
        : { tone: "ok", title: res.adminNote ? "Note saved" : "Note cleared", body: "Anyone who opens this message now sees it. The guest never does." },
    );
    void refresh();
  }

  return (
    <Screenframe>
      <Back to="/admin/support">All messages</Back>
      <Head
        kick={`Message · ${msg.ref}`}
        title={topicLabel(msg.topic, msg.role)}
        lead={`From ${msg.name}, ${msg.role === "driver" ? "a driver" : "a guest"} · ${receivedAt(msg.createdAt)} · ${receivedAgo(msg.createdAt, Date.now())}`}
        action={<Chip tone={STATUS_TONE[msg.status]}>{STATUS_LABEL[msg.status]}</Chip>}
      />

      {note && <Banner note={note} onDismiss={() => setNote(null)} />}

      <div className="adm-detail">
        <div>
          <Section title="What they wrote">
            {/* Their words, as written: line breaks kept, nothing
                rendered as markup — it is text a stranger typed. */}
            <p className="adm-msg">{msg.message}</p>
          </Section>

          <Section title="Answer them">
            <Fact k="Name">{msg.name}</Fact>
            <Fact k="Reply to">
              {msg.email || phone ? (
                <span className="adm-reach">
                  {msg.email && <a href={`mailto:${msg.email}?subject=${encodeURIComponent(subject)}`}>{msg.email}</a>}
                  {phone && <a href={`tel:${phone}`}>{msg.phone}</a>}
                  {wa && <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
                </span>
              ) : (
                <span className="q">No address or number — they were signed in and gave neither.</span>
              )}
            </Fact>
            <Fact k="Wrote as">
              {msg.role === "driver" ? "A driver" : "A guest"}
              <span className="q"> · {msg.signedIn ? "signed in" : "not signed in"}</span>
            </Fact>
            {msg.userAgent && <Fact k="Their browser"><span className="mono">{msg.userAgent}</span></Fact>}
            {alert && <Fact k="Email alert"><span className={msg.alertStatus === "failed" ? "adm-warnword" : undefined}>{alert}</span></Fact>}
          </Section>

          {(msg.bookingRef || msg.rideId) && (
            <Section title="The booking">
              <Fact k="Reference">{msg.bookingRef ?? <span className="q">None given</span>}</Fact>
              <Fact k="On record">
                {msg.rideId || ride ? (
                  <Link className="adm-more" to={`/admin/rides/${ride?.id ?? msg.rideId}`}>
                    Open the ride{ride ? ` · ${ride.pickup} → ${ride.dropoff}` : ""} →
                  </Link>
                ) : (
                  // ride_id is matched once, on insert, against every ride;
                  // no match means no booking had this reference then.
                  <span className="q">No booking had this reference when they wrote — it may be mistyped. Ask them for the trip date.</span>
                )}
              </Fact>
            </Section>
          )}
        </div>

        <div className="adm-aside">
          <Section title="Status">
            <div className="adm-seg" role="group" aria-label="Set this message's status">
              {SUPPORT_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={msg.status === s ? "on" : ""}
                  aria-pressed={msg.status === s}
                  disabled={busy !== null}
                  onClick={() => msg.status !== s && void save({ status: s }, "status")}
                >
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
            <p className="adm-fine">
              {STATUS_MEANS[msg.status]}
              {msg.status === "resolved" && msg.resolvedAt ? ` Resolved ${receivedAt(msg.resolvedAt)}.` : ""}
            </p>
          </Section>

          <Section title="Note">
            <label className="adm-reason">
              <span>For whoever opens this next — what you did, what you promised. The guest never sees it.</span>
              <textarea
                rows={5}
                value={draftNote}
                maxLength={4000}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="Called the guest, driver found the bag, dropping it at the hotel tomorrow 10am"
              />
            </label>
            <div className="adm-acts start adm-sp-acts">
              <button
                type="button"
                className="adm-btn go"
                disabled={busy !== null || !noteDirty}
                onClick={() => void save({ note: draftNote }, "note")}
              >
                {busy === "note" ? "Saving…" : "Save note"}
              </button>
              {noteDirty && (
                <button type="button" className="adm-quiet" disabled={busy !== null} onClick={() => setDraftNote(msg.adminNote ?? "")}>
                  Undo changes
                </button>
              )}
            </div>
          </Section>
        </div>
      </div>
    </Screenframe>
  );
}
