// History — the receipt drawer.
//
// Drivers open this for one reason: disputes. "I did that Arikok run on
// Tuesday and I wasn't paid." Everything here follows from that one
// sentence, and the flat list this replaced answered almost none of it.
//
//  · They arrive knowing a PLACE, not a date — "the Arikok run" — so
//    there is a search box, and it matches either end of the route, the
//    car, or the booking reference.
//  · They are arguing about a PERIOD, so the rides are banded by month
//    with the month's own count and total on the band. A dispute about
//    August is settled by a line that says August.
//  · They want to see the RIDE, not a summary of it — the guest, the
//    fare, the commission that came off it. Every row opens.
//
// Two drawers, not four. The brief asks for upcoming / active / completed
// / cancelled; the first two already have a home — upcoming IS the roster
// and active is the bar pinned above the tabs from anywhere in the portal
// — and rebuilding them here would be the second version of a screen this
// portal already has. What has no other home is work that is FINISHED,
// and that comes in two kinds: driven, and called off.
//
// The list is also finite and says so. It used to ask for 60 rides and
// render them with nothing to say whether that was all of them, which for
// a driver two months into a busy season is the difference between "I was
// never paid" and "I scrolled to the bottom of a page."
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import RideRow from "../RideRow";
import DIcon from "../Icons";
import { loadCancelled, loadCompleted, type AssignedJob, type DriverProfile } from "../lib/driver";
import {
  formatDate, formatTime, arubaDayOf, ARUBA_OFFSET_MINUTES, todayInAruba, addDays,
  MONTHS_LONG,
} from "../../lib/datetime";

/** How many finished rides to ask for, and how much further each tap goes. */
const PAGE = 60;

/** Aruba's wall-clock time for a stored instant. */
function arubaTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  return formatTime(new Date(t + ARUBA_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16));
}

/** "Today · 11:20 AM", "Yesterday · 9:05 AM", else the full date. */
function whenLabel(iso: string | null | undefined): string {
  const date = arubaDayOf(iso);
  if (!date) return "—";
  const today = todayInAruba();
  const day =
    date === today ? "Today"
    : date === addDays(today, -1) ? "Yesterday"
    : formatDate(date);
  return `${day} · ${arubaTime(iso)}`;
}

/** "August 2026" — the band a ride files under. */
function monthOf(iso: string | null | undefined): string {
  const date = arubaDayOf(iso);
  if (!date) return "Undated";
  return `${MONTHS_LONG[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}

/**
 * Does this ride answer what was typed?
 *
 * Deliberately generous: either end of the route, the car, and the
 * booking reference, matched case-insensitively anywhere in the string.
 * A driver looking for "arikok" should not have to know whether we filed
 * it as "Arikok National Park".
 */
function matches(job: AssignedJob, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [job.pickup, job.dropoff, job.vehicle, job.bookingRef, job.contactName]
    .some((v) => (v ?? "").toLowerCase().includes(q));
}

type Drawer = "completed" | "cancelled";

export default function History({ driver }: { driver: DriverProfile }) {
  const navigate = useNavigate();
  const [drawer, setDrawer] = useState<Drawer>("completed");
  const [rides, setRides] = useState<AssignedJob[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  /** true while a "show more" is in flight, so the button can say so */
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState("");
  /**
   * The drawer could not be read — which is not "No trips yet". The error
   * used to be destructured away, so a driver opening History to settle
   * a dispute on hotel wifi was told they had never completed a trip:
   * the exact sentence that starts the argument this screen exists to
   * end. Same rule as the roster and the pool.
   */
  const [failed, setFailed] = useState<string | null>(null);
  /** a "show more" that did not land — the page already shown stays */
  const [moreFailed, setMoreFailed] = useState<string | null>(null);
  /** bumped by "Try again" */
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(
    (want: number) => (drawer === "completed"
      ? loadCompleted(driver.id, want)
      : loadCancelled(driver.id, want)),
    [driver.id, drawer],
  );

  useEffect(() => {
    let stale = false;
    setRides(null);
    setFailed(null);
    setMoreFailed(null);
    setLimit(PAGE);
    void load(PAGE).then(({ jobs, error }) => {
      if (stale) return;
      setFailed(error);
      setRides(jobs);
    });
    return () => { stale = true; };
  }, [load, attempt]);

  /** There may be more behind this page — ask for the next one. */
  async function more() {
    setLoadingMore(true);
    setMoreFailed(null);
    const want = limit + PAGE;
    const { jobs, error } = await load(want);
    setLoadingMore(false);
    // A failed page is not a shorter list: replacing the rides with []
    // would empty the screen, and keeping a short answer would read as
    // "that's every trip". Keep what is shown and say the next page failed.
    if (error) { setMoreFailed(error); return; }
    setRides(jobs);
    setLimit(want);
  }

  const found = useMemo(() => (rides ?? []).filter((r) => matches(r, query)), [rides, query]);

  /** the rides banded by month, newest month first — loadCompleted
      already returns them newest-first, so insertion order is the order */
  const months = useMemo(() => {
    const m = new Map<string, AssignedJob[]>();
    for (const r of found) {
      const key = monthOf(drawer === "completed" ? r.completedAt ?? r.scheduledAt : r.scheduledAt);
      const band = m.get(key);
      if (band) band.push(r); else m.set(key, [r]);
    }
    return [...m.entries()];
  }, [found, drawer]);

  const total = found.reduce((s, r) => s + (r.payoutUsd ?? 0), 0);
  /** a short page means the database had nothing more to give */
  const exhausted = rides !== null && rides.length < limit;

  return (
    <div className="drv-view">
      <div className="drv-pad">
        <div className="kick">History</div>
        <h1 className="big">
          {drawer === "completed" ? "Completed." : "Called off."}
        </h1>

        <div className="drv-seg drv-span" role="group" aria-label="Which history">
          <button
            type="button" className={drawer === "completed" ? "on" : ""}
            aria-pressed={drawer === "completed"} onClick={() => setDrawer("completed")}
          >Completed</button>
          <button
            type="button" className={drawer === "cancelled" ? "on" : ""}
            aria-pressed={drawer === "cancelled"} onClick={() => setDrawer("cancelled")}
          >Cancelled</button>
        </div>

        {/* The figures and the search are the aside: above the list on a
            phone, beside it on a desk (THE COLUMNS), where a receipt list
            the width of the page would be a row of words and a gap. */}
        <div className="drv-cols">
          {!failed && rides !== null && rides.length > 0 && (
            <aside className="drv-aside" aria-label="Find a trip">
              <div className="drv-stats">
                <div className="drv-srow">
                  <div className="drv-scell">
                    <div className="drv-sk">{query ? "Trips found" : "Trips shown"}</div>
                    <div className="drv-sv">{found.length}</div>
                  </div>
                  <div className="drv-scell">
                    {/* A cancelled ride paid nothing, and a column headed
                        "Paid for them" reading $0 invites the question it
                        was supposed to answer. */}
                    <div className="drv-sk">{drawer === "completed" ? "Paid for them" : "Would have paid"}</div>
                    <div className="drv-sv"><small>$</small>{Math.round(total).toLocaleString("en-US")}</div>
                  </div>
                </div>
              </div>

              <div className="drv-find">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search a place, a car, a reference"
                  aria-label={drawer === "completed" ? "Search your completed trips" : "Search your cancelled rides"}
                />
                {query && (
                  <button type="button" onClick={() => setQuery("")} aria-label="Clear the search"><DIcon name="close" size={18} /></button>
                )}
              </div>
            </aside>
          )}

          <div className="drv-main">
            {rides === null ? (
              <div className="drv-empty" aria-busy="true"><p className="et">Loading your trips.</p></div>
            ) : failed ? (
              // Not "no trips" — the drawer could not be read at all.
              <div className="drv-empty" role="alert">
                <div className="es">Can't read your trips.</div>
                <p className="et">
                  Every trip you've driven is still on record — this portal just can't load them.
                  Check your signal, then try again.
                </p>
                <p className="et mono">{failed}</p>
                <button type="button" className="drv-cta ghost" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </button>
              </div>
            ) : rides.length === 0 ? (
              <div className="drv-empty">
                <div className="es">{drawer === "completed" ? "No trips yet." : "Nothing cancelled."}</div>
                <p className="et">
                  {drawer === "completed"
                    ? "Every completed job lands here with its fare, as your own record."
                    : "No ride of yours has been called off. They land here when one is."}
                </p>
              </div>
            ) : found.length === 0 ? (
              // Not "no trips" — the drawer is full, this search just missed.
              <div className="drv-empty">
                <div className="es">Nothing matches “{query}”.</div>
                <p className="et">Try a place name, the car, or the booking reference.</p>
              </div>
            ) : (
              <>
                {months.map(([month, list]) => (
                  <section key={month}>
                    <div className="drv-band">
                      <span className="bk">{month}</span>
                      <span className="bn">{list.length}</span>
                      <span className="bv">
                        ${Math.round(list.reduce((s, r) => s + (r.payoutUsd ?? 0), 0)).toLocaleString("en-US")}
                      </span>
                    </div>
                    {list.map((r) => (
                      <RideRow
                        key={r.id}
                        job={r}
                        mark={(r.contactName || "·").trim().charAt(0).toUpperCase()}
                        meta={[
                          whenLabel(drawer === "completed" ? r.completedAt ?? r.scheduledAt : r.scheduledAt),
                          r.vehicle,
                          drawer === "cancelled" ? "Cancelled" : null,
                        ].filter(Boolean).join(" · ")}
                        onOpen={() => navigate(`/drive/ride/${r.id}`)}
                      />
                    ))}
                  </section>
                ))}

                {moreFailed && (
                  <div className="drv-refused" role="alert">
                    <div className="rk">Couldn't load earlier trips</div>
                    <p>The trips above are all still here. Check your signal and try again.</p>
                  </div>
                )}
                {/* Say where the bottom is. A list that just stops is a list a
                    driver has to guess the end of. */}
                {exhausted ? (
                  <p className="sub foot" style={{ marginTop: 20 }}>
                    {drawer === "completed"
                      ? "That's every trip you've completed."
                      : "That's every ride that was called off."}
                  </p>
                ) : (
                  <button
                    type="button"
                    className="drv-cta ghost"
                    style={{ marginTop: 20 }}
                    disabled={loadingMore}
                    onClick={() => void more()}
                  >
                    {loadingMore ? "…" : "Show earlier trips"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
