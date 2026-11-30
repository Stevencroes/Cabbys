// Cabby's driver portal — notification worker.
//
// Registered by the driver portal only (src/driver/lib/notify.ts), scoped
// to /drive. It exists because a web page can only post a notification
// that iOS (home-screen apps) and Android Chrome will show through a
// service worker registration — `new Notification()` is refused in both.
//
// It deliberately has NO fetch handler and caches NOTHING. A caching
// worker answers from the last build it saw, so after a deploy a driver
// would keep running yesterday's portal with no way to tell; without a
// fetch handler every request goes to the network exactly as if this file
// did not exist. Do not add offline caching here without solving that.

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });

/** "/drive" and "/drive/…", never "/drive-with-us". */
function isPortal(href) {
  const path = new URL(href).pathname;
  return path === "/drive" || path.startsWith("/drive/");
}

// A tap on a ride offer: bring the portal forward and tell it which ride,
// or — if the portal was closed — open it on that offer.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = typeof data.url === "string" ? data.url : "/drive";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const portal = windows.find((w) => isPortal(w.url));
    if (portal) {
      await portal.focus();
      portal.postMessage({ type: "cabbys-offer-tap", rideId: data.rideId });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
