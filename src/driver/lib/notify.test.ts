import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * A browser with notifications, as far as notify.ts can tell: a
 * Notification with a permission and a requestPermission, and a service
 * worker container whose registration records what it was asked to show.
 * jsdom has neither, which is also the "unsupported" case below.
 */
const shown: { title: string; opts: Record<string, unknown> }[] = [];
const closed: string[] = [];
let permission = "default";
let answer = "granted";
let requests = 0;
const listeners: ((e: MessageEvent) => void)[] = [];

function installBrowser() {
  const reg = {
    showNotification: (title: string, opts: Record<string, unknown>) => { shown.push({ title, opts }); return Promise.resolve(); },
    getNotifications: () => Promise.resolve(shown.map((n) => ({ close: () => closed.push(n.title) }))),
  };
  const N = { get permission() { return permission; }, requestPermission: () => { requests++; permission = answer; return Promise.resolve(answer); } };
  Object.defineProperty(window, "Notification", { value: N, configurable: true });
  Object.defineProperty(navigator, "serviceWorker", {
    value: {
      register: vi.fn(() => Promise.resolve(reg)),
      addEventListener: (_t: string, fn: (e: MessageEvent) => void) => listeners.push(fn),
      removeEventListener: (_t: string, fn: (e: MessageEvent) => void) => { listeners.splice(listeners.indexOf(fn), 1); },
    },
    configurable: true,
  });
}
function removeBrowser() {
  delete (window as unknown as Record<string, unknown>).Notification;
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
}
function setVisibility(value: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value, configurable: true });
}

const job = {
  id: "o1", status: "confirmed", scheduledAt: "2026-09-01T14:18:00.000Z",
  pickup: "Queen Beatrix International Airport", dropoff: "Bucuti & Tara Beach Resort",
  vehicle: "The Scout", vehicleClass: "sedan", passengers: 2, luggage: 1, childSeats: 0,
  fareAwg: 100, payoutUsd: 41.6, bookingRef: "CB-1",
};

beforeEach(async () => {
  shown.length = 0; closed.length = 0; listeners.length = 0;
  permission = "default"; answer = "granted"; requests = 0;
  vi.resetModules(); // the module keeps its registration; start clean
  installBrowser();
  setVisibility("hidden");
});
afterEach(() => { removeBrowser(); setVisibility("visible"); });

const load = () => import("./notify");

describe("Ride offer notifications", () => {
  it("says a browser without them is unsupported, and asks it nothing", async () => {
    removeBrowser();
    const n = await load();
    expect(n.alertPermission()).toBe("unsupported");
    expect(await n.askForAlerts()).toBe("unsupported");
    expect(await n.notifyOffer(job)).toBe(false);
  });

  // Asked at one moment — going online — and never again once answered:
  // a "no" is the driver's, and re-asking is nagging (and the browser
  // would not show the prompt anyway).
  it("asks while the answer is open, and never re-asks once it is given", async () => {
    const n = await load();
    expect(await n.askForAlerts()).toBe("granted");
    expect(requests).toBe(1);
    permission = "denied";
    expect(await n.askForAlerts()).toBe("denied");
    expect(requests).toBe(1);
  });

  // iOS home-screen apps and Android Chrome only show a notification that
  // comes from a service worker registration — `new Notification` is
  // refused in both.
  it("posts an offer through the worker registration, with the driver's pay and the route", async () => {
    permission = "granted";
    const n = await load();
    expect(await n.notifyOffer(job)).toBe(true);
    expect(navigator.serviceWorker.register).toHaveBeenCalledWith("/drive-sw.js", { scope: "/drive" });
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe("New ride · You earn $42");
    // the exact property, not its area — the owner asked for it by name
    expect(shown[0].opts.body).toMatch(/Airport → Bucuti & Tara Beach Resort$/);
    expect(shown[0].opts.tag).toBe(n.OFFER_TAG);
    expect(shown[0].opts.data).toEqual({ rideId: "o1", url: "/drive?offer=o1" });
  });

  // The modal is already on screen; the same offer twice is noise, and a
  // heads-up banner would sit over the Accept button it announces.
  it("stays quiet while the portal is the thing on screen", async () => {
    permission = "granted";
    setVisibility("visible");
    const n = await load();
    expect(await n.notifyOffer(job)).toBe(false);
    expect(shown).toHaveLength(0);
  });

  it("posts nothing without permission", async () => {
    permission = "denied";
    const n = await load();
    expect(await n.notifyOffer(job)).toBe(false);
    expect(shown).toHaveLength(0);
  });

  it("takes the offer's notification down once it is answered or gone", async () => {
    permission = "granted";
    const n = await load();
    await n.notifyOffer(job);
    await n.clearOfferNotice();
    expect(closed).toEqual(["New ride · You earn $42"]);
  });

  it("hears which ride a tapped notification was for", async () => {
    const n = await load();
    const got: string[] = [];
    const off = n.onOfferTapped((id) => got.push(id));
    listeners.forEach((fn) => fn(new MessageEvent("message", { data: { type: n.TAP_MESSAGE, rideId: "o1" } })));
    listeners.forEach((fn) => fn(new MessageEvent("message", { data: { type: "something-else", rideId: "x" } })));
    expect(got).toEqual(["o1"]);
    off();
    expect(listeners).toHaveLength(0);
  });
});
