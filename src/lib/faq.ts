// ── The FAQ answers, in one place ──────────────────────────────────────
//
// These lived as a private array inside Faq.tsx. /support now answers the
// same questions inline, and a second copy typed out on the support page
// is exactly how one of them would come to say "60 minutes" while the
// other says 45 — the guest reading both would have been promised two
// different things by the same company. So both read this array, and
// every number in it still reads its constant.
//
// Short on purpose. The owner's word, 2 Oct 2026: "keep it minimal — a
// lot of typing". This had grown to ten answers of three to five
// sentences, each saying everything that was true. Now it is the six
// questions a guest actually asks, one or two sentences each — six at the
// owner's word, 5 Oct 2026. "Do I need an account?" was the one cut: the
// cancel answer already names My trips, and the booking flow never asks
// for one, so no guest meets the worry it answered. The detail still
// lives where it is used: waiting at an address, short notice, the ride
// home and changes are all handled in the booking flow, in the emails and
// on WhatsApp.
//
// Nothing here may promise what the product does not do. Landing.test and
// Support.test pin both pages to it.
import { MAX_SEAT_AGE } from "./childSeats";
import { FREE_CANCEL_HOURS, AIRPORT_FREE_WAIT_MINUTES } from "./policy";
import { CHILD_SEAT_USD, usd } from "./quote";
import { MIN_NOTICE_HOURS, durationLabel } from "./derivedTime";

export type FaqId = "delay" | "find_driver" | "pay" | "cancel" | "child_seats" | "notice";

export interface FaqItem {
  id: FaqId;
  q: string;
  a: string;
}

/** In the landing page's order: the questions a guest has before booking. */
export const FAQ_ITEMS: FaqItem[] = [
  {
    id: "delay",
    q: "What if my flight is delayed?",
    a: `Your driver goes by when you actually land and waits up to ${AIRPORT_FREE_WAIT_MINUTES} minutes, free. A late flight never costs extra.`,
  },
  {
    id: "find_driver",
    q: "How do I find my driver?",
    a: "They wait in the arrivals hall with a sign with your name. We email you their name, car and plate once they're assigned.",
  },
  {
    id: "pay",
    q: "How do I pay?",
    a: "In cash to your driver, in US dollars or florins. Tips are up to you.",
  },
  {
    id: "cancel",
    q: "Can I cancel?",
    a: `Yes, for free, in My trips or by messaging us. Please let us know at least ${FREE_CANCEL_HOURS} hours ahead.`,
  },
  {
    id: "child_seats",
    q: "Are child seats available?",
    a: `Yes, for children up to ${MAX_SEAT_AGE}: ${usd(CHILD_SEAT_USD)} per seat each way. Add them when you book.`,
  },
  {
    id: "notice",
    q: "How far ahead should I book?",
    a: `At least ${durationLabel(MIN_NOTICE_HOURS * 60)} before pickup.`,
  },
];

/**
 * The same answers in the order somebody opening /support needs them.
 *
 * The landing page asks "what if my flight is delayed?" first because it
 * is selling a booking. Somebody on the support page most often already
 * has one and is standing at arrivals, so "where is my driver" leads, and
 * "how far ahead should I book" — a question asked before there is
 * anything to need help with — goes last.
 */
const SUPPORT_ORDER: FaqId[] = ["find_driver", "delay", "cancel", "pay", "child_seats", "notice"];

export const SUPPORT_ANSWERS: FaqItem[] = SUPPORT_ORDER.map(
  (id) => FAQ_ITEMS.find((i) => i.id === id)!,
);
