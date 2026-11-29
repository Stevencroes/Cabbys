// ── The signed-in guest's rides, read once ───────────────────────────────
//
// My trips and the profile's payment history read the same rows through
// this one call, so the two can never disagree about which trips are the
// guest's — the profile listing a ride My trips does not, or the reverse.
//
// Claim first, read second, so a guest booking made under this address
// arrives in the same pass instead of on the next refresh.
import { supabase } from "./supabase";
import { claimGuestRides } from "./claimRides";
import type { Ride } from "../components/trips/TripCard";

export type MyRides =
  | { ok: true; rides: Ride[]; claimed: number }
  | { ok: false; error: string; claimed: number };

export async function loadMyRides(accountId: string): Promise<MyRides> {
  let claimed = 0;
  try {
    claimed = (await claimGuestRides()).claimed;
  } catch {
    /* claiming is a bonus; the read below still runs */
  }
  try {
    const res = await supabase
      .from("rides")
      .select("*")
      .eq("passenger_id", accountId)
      .order("created_at", { ascending: false });
    // A failed read is a failure — never "no trips", which is the house
    // fault this codebase keeps naming. The caller decides what to keep on
    // screen; it is never told the list is empty when it is unknown.
    if (res.error) return { ok: false, error: res.error.message || "The request failed.", claimed };
    return { ok: true, rides: (res.data as Ride[]) ?? [], claimed };
  } catch {
    return { ok: false, error: "The request failed.", claimed };
  }
}
