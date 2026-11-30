// The three ways out of the portal a driver uses mid-shift — directions,
// a call, a WhatsApp — built in one place, because two screens now offer
// them (the ride screen, and the next job on home) and two copies of a
// deep link is how one of them ends up on Google's pre-2017 URL again.
import { normalizePhone } from "../../lib/contact";
import type { AssignedJob } from "./driver";

/** In the car with the guest: the drop-off is the only place that matters. */
export function isAboard(job: Pick<AssignedJob, "status">): boolean {
  return job.status === "in_progress" || job.status === "completed";
}

/**
 * Directions to the end of the journey the driver is on now.
 *
 * `google.com/maps/dir/?api=1` is the documented cross-platform form —
 * Android and iOS hand it to the installed Maps app (see RideDetail for
 * the history of the one it replaced). It prefers a coordinate the GUEST
 * dropped, and otherwise the place's NAME, which Google resolves to the
 * door; an area centre would send a driver to the middle of the beach.
 */
export function navigateHref(job: AssignedJob): string {
  const aboard = isAboard(job);
  const pinned = !aboard && job.pickupLat != null && job.pickupLng != null;
  const target = aboard ? job.dropoff : job.pickup;
  return `https://www.google.com/maps/dir/?api=1&destination=${
    encodeURIComponent(pinned ? `${job.pickupLat},${job.pickupLng}` : target)
  }`;
}

/** The guest's number as a dialler wants it, or null — a ride assigned to
    this driver carries one; the pool never does. */
export function guestPhone(job: Pick<AssignedJob, "contactPhone">): string | null {
  return job.contactPhone ? normalizePhone(job.contactPhone) : null;
}

export function callHref(phone: string): string {
  return `tel:${phone}`;
}

export function whatsappHref(phone: string, text?: string): string {
  const base = `https://wa.me/${phone.replace(/[^\d]/g, "")}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
