// The car's portrait on a fleet card. Cut-out WebPs on a transparent ground,
// so they sit on the dark card without a plate of their own.
//
// The photos are the one part of a car row we don't control at build time —
// a file can be missing or renamed. If one fails to load the slot collapses
// and the row falls back to the text-only layout it had before, rather than
// leaving a broken-image box inside a radio button.
//
// The thumbnail is at most 88 CSS px wide (.vopt .vthumb), and it was
// fetching the 1100px photo the landing cards draw at 350 — four of them,
// ~110KB each, on the first screen of the booking flow, mostly opened on
// roaming data. The same srcset the fleet cards use, with this slot's real
// width in `sizes`, lets the browser take the 720px cut (52-63KB) even on
// a 3x phone (88 × 3 = 264px), and the 1100 stays the fallback `src`.
import { useState } from "react";
import type { Vehicle } from "../../data/vehicles";

/** The widest .vopt .vthumb in globals.css — change both. */
const THUMB_SIZES = "88px";

export default function VehiclePhoto({ vehicle }: { vehicle: Vehicle }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <span className="vthumb" aria-hidden="true">
      <img src={vehicle.photo} srcSet={vehicle.photoSrcSet} sizes={THUMB_SIZES} alt=""
        loading="lazy" decoding="async" onError={() => setBroken(true)} />
    </span>
  );
}
