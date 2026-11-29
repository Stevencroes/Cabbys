// ── The FAQ answers, in one place ──────────────────────────────────────
//
// These lived as a private array inside Faq.tsx, and moved here when
// /support repeated them inline. It no longer does — it links to the
// home page's FAQ (/#faq) instead of keeping a second copy — but one
// module is still the right home: every number in an answer reads its
// constant, and Landing.test pins the section to this list.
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
// Nothing here may promise what the product does not do.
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

