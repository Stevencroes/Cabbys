// Ride offers as system notifications — for the driver who is in Maps or
// WhatsApp when the offer lands.
//
// The offer modal and its chime only reach someone looking at the portal.
// A driver checking a route in Maps for the twenty seconds an offer
// stands missed it entirely. This puts the offer on the lock screen and in
// the notification shade instead.
//
// Two things decide the shape of it:
//
//  · registration.showNotification, never `new Notification`. The
//    constructor does not exist in an iOS home-screen app — the only place
//    iOS lets a web page notify at all (iOS 16.4+, and only once it has
//    been added to the Home Screen) — and Android Chrome refuses it in a
//    page too. Both deliver a notification that comes from a service
//    worker registration. So there is one, public/drive-sw.js, and it does
//    nothing else: no fetch handler and no cache, because a caching worker
//    serves the last build after a deploy and a driver would be running
//    yesterday's portal without knowing.
//  · This is NOT push. The page decides to notify, so the page has to be
//    alive: open, or recently put in the background (useRideOffers keeps
//    watching for a while after the portal is hidden). An offer for a
//    driver whose portal is closed, or whom iOS has suspended, needs server
//    push — Web Push with VAPID keys, a push subscription stored per
//    driver, and a server that sends when a ride enters the pool — which
//    this does not do. The copy on Profile says so.
//
// The permission is asked for at one moment only: the tap that turns a
// driver Online (DriverShell). That is a user gesture, which iOS requires,
// and it is the moment the question makes sense — "you'll be sent rides;
// may we tell you when one comes in?" — rather than on first visit, when
// it is a pop-up from a page that has not yet said what it is.
import type { OpenJob } from "./driver";
import { jobDateShort, jobTime, shortAirport } from "../JobCard";

export type AlertPermission = "unsupported" | "default" | "granted" | "denied";

/** The one notification an offer posts; a newer offer replaces it. */
export const OFFER_TAG = "cabbys-offer";
/** What the worker posts to the portal when a driver taps one. */
export const TAP_MESSAGE = "cabbys-offer-tap";
const WORKER_URL = "/drive-sw.js";
/** Not "/drive/": the portal's own home is "/drive", with no slash. */
const WORKER_SCOPE = "/drive";

function hasNotifications(): boolean {
  return typeof window !== "undefined" && "Notification" in window
    && typeof navigator !== "undefined" && "serviceWorker" in navigator;
}

/** Where alerts stand on this device, in the four states the UI words. */
export function alertPermission(): AlertPermission {
  if (!hasNotifications()) return "unsupported";
  return Notification.permission as AlertPermission;
}

/**
 * Running as an installed app rather than a browser tab. On iOS this is
 * the difference between notifications existing and not: Safari in a tab
 * has no Notification at all.
 */
export function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true
    || (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);
}

let registering: Promise<ServiceWorkerRegistration | null> | null = null;

/**
 * Register the notification worker, once. Called by the portal only — the
 * passenger site never registers anything. A failure is null, not a throw:
 * a portal without notifications still has the modal and the chime.
 */
export function registerAlertWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(null);
  registering = registering ?? navigator.serviceWorker
    .register(WORKER_URL, { scope: WORKER_SCOPE })
    .catch(() => null);
  return registering;
}

/**
 * Ask, if the answer is still open. Must be called from inside a tap —
 * iOS ignores a request that isn't. Never re-asks a driver who said no:
 * the browser would not show the prompt anyway, and the Profile screen
 * explains how to change it in settings instead.
 */
export async function askForAlerts(): Promise<AlertPermission> {
  if (!hasNotifications()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission as AlertPermission;
  try {
    const answer = await Notification.requestPermission();
    if (answer === "granted") void registerAlertWorker();
    return answer as AlertPermission;
  } catch {
    return alertPermission();
  }
}

/** "You earn $42" — the one figure, named, as everywhere in the portal. */
function offerTitle(job: OpenJob): string {
  return job.payoutUsd != null ? `New ride · You earn $${Math.round(job.payoutUsd)}` : "New ride";
}

/** "Mon 30 Nov · 10:18 AM · Airport → Eagle Beach" */
export function offerBody(job: OpenJob): string {
  const when = [jobDateShort(job.scheduledAt), jobTime(job.scheduledAt)].filter(Boolean).join(" · ");
  return `${when} · ${shortAirport(job.pickup)} → ${shortAirport(job.dropoff)}`;
}

/**
 * Put an offer in the notification shade — only when the portal is not
 * the thing on screen. A driver looking at the modal does not need the
 * same offer twice, and on Android a heads-up notification would sit over
 * the very Accept button it is announcing.
 */
export async function notifyOffer(job: OpenJob): Promise<boolean> {
  if (alertPermission() !== "granted") return false;
  if (document.visibilityState === "visible") return false;
  const reg = await registerAlertWorker();
  if (!reg) return false;
  try {
    await reg.showNotification(offerTitle(job), {
      body: offerBody(job),
      tag: OFFER_TAG,
      // renotify and vibrate are real (Android Chrome) but missing from
      // TypeScript's NotificationOptions
      ...({ renotify: true, vibrate: [200, 100, 200] } as object),
      requireInteraction: true,
      icon: "/apple-touch-icon.png",
      badge: "/apple-touch-icon.png",
      data: { rideId: job.id, url: `/drive?offer=${encodeURIComponent(job.id)}` },
    });
    return true;
  } catch {
    return false;
  }
}

/** Take the offer's notification down — it was answered, or it is gone. */
export async function clearOfferNotice(): Promise<void> {
  if (!hasNotifications() || alertPermission() !== "granted") return;
  const reg = await registerAlertWorker();
  if (!reg || typeof reg.getNotifications !== "function") return;
  try {
    for (const n of await reg.getNotifications({ tag: OFFER_TAG })) n.close();
  } catch { /* nothing to close is fine */ }
}

/**
 * A tap on an offer notification, while the portal is still alive: the
 * worker focuses this window and says which ride. Returns the unsubscribe.
 * (With the portal closed, the worker opens /drive?offer=<id> instead and
 * useRideOffers picks the id up from there.)
 */
export function onOfferTapped(cb: (rideId: string) => void): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => {};
  const handler = (e: MessageEvent) => {
    const d = e.data as { type?: string; rideId?: string } | null;
    if (d && d.type === TAP_MESSAGE && typeof d.rideId === "string") cb(d.rideId);
  };
  navigator.serviceWorker.addEventListener("message", handler);
  return () => navigator.serviceWorker.removeEventListener("message", handler);
}
