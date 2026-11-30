// Ride alerts, as the driver can check and change them.
//
// An offer that nobody hears is an offer lost, and until now a driver had
// no way to find out before it happened: no way to hear the chime, no way
// to tell whether notifications were on, and nothing saying what they can
// and cannot do. This says all three, in the order a driver needs them,
// and never claims more than the portal does — notifications reach a
// driver while the portal is open or recently in the background, and NOT
// when it has been closed (that needs server push; lib/notify.ts).
import { useState } from "react";
import { buzz, chime, primeAudio } from "./lib/chime";
import { alertPermission, askForAlerts, isInstalled, type AlertPermission } from "./lib/notify";

const STATE: Record<AlertPermission, { tone: string; word: string }> = {
  granted: { tone: "on", word: "On" },
  default: { tone: "ask", word: "Off" },
  denied: { tone: "off", word: "Blocked" },
  unsupported: { tone: "na", word: "Not available here" },
};

export default function RideAlerts() {
  const [perm, setPerm] = useState<AlertPermission>(() => alertPermission());
  const [played, setPlayed] = useState(false);
  const installed = isInstalled();

  function test() {
    // the tap itself is what unlocks sound on iOS, so prime first
    primeAudio();
    void chime();
    buzz();
    setPlayed(true);
  }

  async function turnOn() {
    setPerm(await askForAlerts());
  }

  const st = STATE[perm];

  return (
    <section className="drv-alerts" aria-labelledby="drv-alerts-h">
      <h2 className="drv-h2" id="drv-alerts-h">Ride alerts</h2>

      <div className="al-row">
        <div className="al-main">
          <p className="al-t">Sound</p>
          <p className="al-x">
            A chime when a ride is offered, repeating softly until you answer. On an iPhone the
            silent switch mutes it.
          </p>
        </div>
        <button type="button" className="drv-cta ghost al-go" onClick={test}>
          {played ? "Play again" : "Play the chime"}
        </button>
      </div>

      <div className="al-row">
        <div className="al-main">
          <p className="al-t">
            Notifications <span className={`al-st ${st.tone}`}>{st.word}</span>
          </p>
          <p className="al-x">
            {perm === "granted"
              ? "An offer that arrives while you're in another app shows on your lock screen. It reaches you while this portal is open, or in the background for a few minutes — not once it's been closed, so keep it open on shift."
              : perm === "default"
                ? "Get offers on your lock screen while you're in Maps or WhatsApp. You'll also be asked when you go online."
                : perm === "denied"
                  ? "Notifications are blocked for this site. Allow them in your browser's or phone's settings for Cabby's, then come back."
                  : installed
                    ? "This phone doesn't let web apps show notifications. Offers still ring while the portal is open."
                    : "On an iPhone, add the portal to your Home Screen first — Share, then Add to Home Screen — and open it from there. Offers still ring while this page is open."}
          </p>
        </div>
        {perm === "default" && (
          <button type="button" className="drv-cta green al-go" onClick={() => void turnOn()}>Turn on</button>
        )}
      </div>
    </section>
  );
}
