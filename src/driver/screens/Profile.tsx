// Profile — who you are to us, what you can change, and the way out.
//
// Status is shown but never editable: the database refuses a driver
// changing their own status, so offering the control would be a lie.
//
// The phone number is the opposite case, and the screen used to lie in
// that direction instead. One line — "Vehicle and plate are set by
// Cabby's. Message us to change them." — sat under all three rows, so a
// driver with a new number was told to open a WhatsApp thread and wait,
// for a field the database has permitted them to write all along (the
// "drivers: update own" policy in docs/driver-schema.sql). It is the
// number guests and dispatch reach them on; a stale one is a missed
// pickup. It is editable here now, and the sentence about Cabby's has
// moved down to the two rows it was ever about.
//
// Signing out asks first. It is one tap from the tab bar a driver uses
// all shift, and the way back in is an email and a password they may not
// have on them at the airport at 6am.
//
// THE CAR IS THE OTHER HALF OF A PICKUP. rides.driver_name,
// driver_phone, driver_vehicle and driver_plate have been on the rides
// table since docs/schema.sql and were never written by anything, so My
// Trips drew an empty space where the driver should be and a guest
// standing outside arrivals had nothing to look for. claim_ride() stamps
// them now, which only helps if the car is actually on record — so it is
// editable here, colour first, because somebody scanning a kerb sees a
// colour before they see a badge.
//
// Vehicle and plate used to say "set by Cabby's", which was true of the
// intent and false of the software: there is no admin screen in this
// codebase, so "set by Cabby's" meant somebody typing into Supabase by
// hand, and in practice meant nothing was set at all. A driver knows
// their own plate. Cabby's can lock this down with an RLS change the day
// there is a console to do it from.
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../booking/useAuth";
import {
  saveDriverName, saveDriverPhone, saveVehicle, uploadDriverPhoto, vehicleLabel,
  type DriverProfile,
} from "../lib/driver";
import { isValidPhone, normalizePhone } from "../../lib/contact";
import { whatsappLink } from "../../lib/whatsapp";
import { supportHref } from "../../lib/supportRequest";
import Documents from "../Documents";
import RideAlerts from "../RideAlerts";

interface ProfileProps {
  driver: DriverProfile;
  /** re-read the drivers row, so the shell stops nagging about a car
      that has just been put on record */
  onSaved?: () => void;
}

export default function Profile({ driver, onSaved }: ProfileProps) {
  const { signOut } = useAuth();
  const [phone, setPhone] = useState(driver.phone ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  // v8. The name was printed as a heading and nowhere else — read-only by
  // omission rather than by decision, and identifiable() has required one
  // all along. A driver with a blank full_name was told their guests
  // couldn't spot them and given no field to fix it with.
  const [name, setName] = useState(driver.fullName ?? "");
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // the car, held as strings while it is being typed
  const [car, setCar] = useState({
    make: driver.make ?? "", model: driver.model ?? "", colour: driver.colour ?? "",
    year: driver.year != null ? String(driver.year) : "",
    plate: driver.plate ?? "",
    seats: driver.seats != null ? String(driver.seats) : "",
    bags: driver.bags != null ? String(driver.bags) : "",
  });
  const [photo, setPhoto] = useState(driver.photoUrl);
  const [editingCar, setEditingCar] = useState(false);
  const [carBusy, setCarBusy] = useState(false);
  const [carSaved, setCarSaved] = useState(false);
  const [carProblem, setCarProblem] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);

  const shown = vehicleLabel({ ...driver, ...car, colour: car.colour || driver.colour });

  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    setCarBusy(true);
    setCarProblem(null);
    const res = await uploadDriverPhoto(file);
    setCarBusy(false);
    if (!res.ok) { setCarProblem(res.detail); return; }
    setPhoto(res.url);
    setCarSaved(false);
  }

  async function saveName() {
    setNameBusy(true);
    setNameProblem(null);
    const res = await saveDriverName(nameDraft ?? "");
    setNameBusy(false);
    if (!res.ok) { setNameProblem(res.detail); return; }
    setName((nameDraft ?? "").trim());
    setNameDraft(null);
    // the shell is holding the row from before this save, and it is the
    // thing counting what a guest still cannot see
    onSaved?.();
  }

  const num = (v: string) => {
    const n = Number(v.trim());
    return v.trim() === "" || !Number.isFinite(n) ? null : Math.round(n);
  };

  async function saveCar() {
    // Both, and named separately, because "fill in the car" is not an
    // instruction anybody can act on. The plate identifies the CAR; the
    // photo is how a guest decides whether to get in with the person
    // holding the door. One without the other still leaves them guessing.
    if (!car.plate.trim()) {
      setCarProblem("Add your plate — it's the one thing a guest can check from across a car park.");
      return;
    }
    if (!photo) {
      setCarProblem("Add a photo of yourself. Your guests are looking for a person as well as a car.");
      return;
    }
    setCarBusy(true);
    setCarProblem(null);
    const res = await saveVehicle({
      make: car.make, model: car.model, colour: car.colour,
      year: num(car.year), plate: car.plate,
      seats: num(car.seats), bags: num(car.bags),
      photoUrl: photo,
    });
    setCarBusy(false);
    if (!res.ok) { setCarProblem(res.detail); return; }
    setEditingCar(false);
    setCarSaved(true);
    // the shell is holding a copy of the drivers row from before this
    // save, and it is the thing showing "your guests can't spot you"
    onSaved?.();
  }

  const help = whatsappLink(
    `Hello Cabby's, this is ${driver.fullName || "one of your drivers"} — I need a hand with my driver account.`,
  );

  async function save() {
    const next = normalizePhone(draft ?? "");
    if (!isValidPhone(next)) {
      setProblem("That doesn't look like a number we could dial.");
      return;
    }
    setBusy(true);
    setProblem(null);
    const res = await saveDriverPhone(next);
    setBusy(false);
    if (!res.ok) { setProblem(res.detail); return; }
    setPhone(next);
    setDraft(null);
    setSaved(true);
  }

  return (
    <div className="drv-view">
      <div className="drv-pad">
        {/* Who they are, as a guest will see them: the face, the name,
            the record and where they stand — one block, not a label, a
            title, a line and a badge stacked down the screen. */}
        <header className="drv-me">
          {driver.photoUrl
            ? <img className="me-face" src={driver.photoUrl} alt="" />
            : <span className="me-face ph" aria-hidden="true">{(name || "D").trim().charAt(0).toUpperCase()}</span>}
          <div className="me-id">
            <h1 className="drv-hi">{name || "Driver"}</h1>
            <p className="me-rec">
              {driver.rating != null && <span><b className="num">{driver.rating.toFixed(1)}</b> rating</span>}
              <span><b className="num">{driver.tripsCount}</b> trip{driver.tripsCount === 1 ? "" : "s"} completed</span>
            </p>
          </div>
          <span className={`drv-badge ${driver.status}`}>{driver.status}</span>
        </header>

        {/* Who they are and the car, then the paperwork and the way out:
            one column on a phone, side by side on a desk (THE COLUMNS). */}
        <div className="drv-cols" style={{ marginTop: 22 }}>
          <div className="drv-main">
            <div className="drv-rowset">
              {nameDraft === null ? (
                <div className="drv-r">
                  <span className="rl">Name</span>
                  <span className="rv">
                    {name || "—"}
                    <button
                      type="button"
                      className="drv-inline"
                      onClick={() => { setNameDraft(name); setNameProblem(null); }}
                    >
                      {name ? "Change" : "Add"}
                    </button>
                  </span>
                </div>
              ) : (
                <div className="drv-r edit">
                  <label className="rl" htmlFor="drv-name">Name</label>
                  <input
                    id="drv-name"
                    type="text"
                    value={nameDraft}
                    autoFocus
                    autoComplete="name"
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="The name your guests should ask for"
                  />
                  <span className="acts">
                    <button type="button" className="drv-inline" onClick={() => setNameDraft(null)} disabled={nameBusy}>
                      Cancel
                    </button>
                    <button type="button" className="drv-inline go" onClick={() => void saveName()} disabled={nameBusy}>
                      {nameBusy ? "…" : "Save"}
                    </button>
                  </span>
                </div>
              )}
              {nameProblem && (
                <div className="drv-refused" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
                  <div className="rk">Couldn't save your name</div>
                  <p>{nameProblem}</p>
                </div>
              )}
              {draft === null ? (
                <div className="drv-r">
                  <span className="rl">Phone</span>
                  <span className="rv">
                    {phone || "—"}
                    <button
                      type="button"
                      className="drv-inline"
                      onClick={() => { setDraft(phone); setProblem(null); setSaved(false); }}
                    >
                      {phone ? "Change" : "Add"}
                    </button>
                  </span>
                </div>
              ) : (
                <div className="drv-r edit">
                  <label className="rl" htmlFor="drv-phone">Phone</label>
                  <input
                    id="drv-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="+297 560 7336"
                  />
                  <span className="acts">
                    <button type="button" className="drv-inline" onClick={() => setDraft(null)} disabled={busy}>
                      Cancel
                    </button>
                    <button type="button" className="drv-inline go" onClick={() => void save()} disabled={busy}>
                      {busy ? "…" : "Save"}
                    </button>
                  </span>
                </div>
              )}
              {/* Said under the row that was saved, as the name's is. It used
                  to land below the whole paperwork checklist — on a phone,
                  four screens under the Save that caused it, so a refused
                  number looked like a Save that did nothing. */}
              {problem && (
                <div className="drv-refused" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
                  <div className="rk">Couldn't save that</div>
                  <p>{problem}</p>
                </div>
              )}
              {saved && (
                <div className="drv-refused ok" role="status" style={{ marginTop: 12, marginBottom: 0 }}>
                  <div className="rk">Saved</div>
                  <p>Guests and dispatch will reach you on {phone}.</p>
                </div>
              )}
              {/* Read-only, and not for want of a form: the address is the
                  account itself, so changing it is an auth operation with a
                  confirmation mail attached, not a profile edit. It is here
                  because a driver asking support which account they are on
                  should not have to go and find out. */}
              <div className="drv-r"><span className="rl">Email</span><span className="rv">{driver.email || "—"}</span></div>
          </div>
          {/* Said under the row it is about. It sat at the foot of the
              paperwork column, run on from the documents' own small print,
              where it read as the last line of a note about PDFs. */}
          <p className="sub foot drv-rownote">To sign in with a different email, message us and we'll move your account.</p>

          {/* ── the car a guest will be looking for ── */}
          <div className="drv-car">
            <div className="car-h">
              <span className="ck">Your car</span>
              {!editingCar && (
                <button type="button" className="drv-inline" onClick={() => { setEditingCar(true); setCarSaved(false); setCarProblem(null); }}>
                  {shown ? "Change" : "Add"}
                </button>
              )}
            </div>

            {/* What the guest sees, shown the way they will see it — a face,
                a colour and a plate, not a form. */}
            <div className="car-face">
              {photo
                ? <img src={photo} alt="" />
                : <span className="ph" aria-hidden="true">{(driver.fullName || "?").trim().charAt(0).toUpperCase()}</span>}
              <span className="car-id">
                <span className="cn">{shown || "No car on record"}</span>
                <span className="cp">{car.plate || "No plate"}</span>
                {!photo && <span className="cw">No photo yet</span>}
              </span>
            </div>

            {editingCar ? (
              <>
                <div className="car-grid">
                  <label htmlFor="v-colour">Colour</label>
                  <input id="v-colour" value={car.colour} placeholder="Black"
                    onChange={(e) => setCar({ ...car, colour: e.target.value })} />
                  <label htmlFor="v-make">Make</label>
                  <input id="v-make" value={car.make} placeholder="Mercedes"
                    onChange={(e) => setCar({ ...car, make: e.target.value })} />
                  <label htmlFor="v-model">Model</label>
                  <input id="v-model" value={car.model} placeholder="V-Class"
                    onChange={(e) => setCar({ ...car, model: e.target.value })} />
                  <label htmlFor="v-plate">Plate</label>
                  <input id="v-plate" value={car.plate} placeholder="A-42871"
                    onChange={(e) => setCar({ ...car, plate: e.target.value })} />
                  <label htmlFor="v-year">Year</label>
                  <input id="v-year" value={car.year} inputMode="numeric" placeholder="2023"
                    onChange={(e) => setCar({ ...car, year: e.target.value })} />
                  <label htmlFor="v-seats">Seats</label>
                  <input id="v-seats" value={car.seats} inputMode="numeric" placeholder="7"
                    onChange={(e) => setCar({ ...car, seats: e.target.value })} />
                  <label htmlFor="v-bags">Bags</label>
                  <input id="v-bags" value={car.bags} inputMode="numeric" placeholder="6"
                    onChange={(e) => setCar({ ...car, bags: e.target.value })} />
                </div>

                <input
                  ref={pick}
                  id="v-photo"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void choosePhoto(e.target.files?.[0])}
                />
                <button
                  type="button"
                  className={`drv-cta ${photo ? "ghost" : "green"} car-photo`}
                  onClick={() => pick.current?.click()}
                  disabled={carBusy}
                >
                  {carBusy ? "…" : photo ? "Change your photo" : "Add your photo"}
                </button>

                <div className="car-acts">
                  <button type="button" className="drv-cta ghost" onClick={() => setEditingCar(false)} disabled={carBusy}>
                    Cancel
                  </button>
                  <button type="button" className="drv-cta green" onClick={() => void saveCar()} disabled={carBusy}>
                    {carBusy ? "…" : "Save"}
                  </button>
                </div>
              </>
            ) : (
              <dl className="car-spec">
                <div><dt>Year</dt><dd>{driver.year ?? "—"}</dd></div>
                <div><dt>Seats</dt><dd>{driver.seats ?? "—"}</dd></div>
                <div><dt>Bags</dt><dd>{driver.bags ?? "—"}</dd></div>
              </dl>
            )}

            {carProblem && (
              <div className="drv-refused" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
                <div className="rk">Couldn't save the car</div>
                <p>{carProblem}</p>
              </div>
            )}
            {carSaved && (
              <div className="drv-refused ok" role="status" style={{ marginTop: 12, marginBottom: 0 }}>
                <div className="rk">Saved</div>
                <p>Guests will be looking for {shown || "your car"}{car.plate ? `, plate ${car.plate}` : ""}.</p>
              </div>
            )}

            <p className="car-note">
              Your photo and your plate are both needed: the plate identifies the car, and the
              photo identifies you. This is what your guests see in their booking and what they
              look for at the kerb — it's stamped onto every ride you take, so changing it here
              changes your upcoming rides too.
            </p>
          </div>

          </div>

          <aside className="drv-aside scrolls" aria-label="Paperwork and account">
            {/* ── the paperwork ──
                Here as well as on the gate, because approval is not the end
                of it: insurance lapses, licences expire, and the answer to
                "we need their cover note again" cannot be suspending a
                working driver so the gate comes back. A driver who has been
                sent a document back reads why here, and replaces it. */}
            <Documents uid={driver.id} />

            {/* how an offer reaches them, and a way to hear it before one does */}
            <RideAlerts />

            <div className="drv-help-acts">
              {help && (
                <a className="drv-cta ghost" href={help} target="_blank" rel="noreferrer">
                  Message Cabby's ↗
                </a>
              )}
              {/* The one route to us that does not depend on WhatsApp being
                  configured — before it, an unset number left this screen
                  with no way to reach Cabby's at all. */}
              <Link className="drv-cta ghost" to={supportHref({ role: "driver" })}>
                Report a problem
              </Link>
            </div>

            {/* One tap from a tab bar used all shift, and the way back in is a
                password nobody has at the airport at 6am. Set apart from the
                two ways to reach us above it: it was the third outlined
                button in an identical stack, the same size and weight as
                "Report a problem", one thumb-slip away from it. */}
            <div className="drv-signout">
              {confirming ? (
                <div className="drv-confirm" role="group" aria-label="Confirm sign out">
                  <p>Sign out of the driver portal? You'll need your email and password to get back in.</p>
                  <div className="row">
                    <button type="button" className="drv-cta ghost" onClick={() => setConfirming(false)}>Stay signed in</button>
                    <button type="button" className="drv-cta red" onClick={() => signOut()}>Sign out</button>
                  </div>
                </div>
              ) : (
                <button type="button" className="drv-cta ghost" onClick={() => setConfirming(true)}>Sign out</button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
