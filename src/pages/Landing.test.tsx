import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import Landing from "./Landing";
import { BookingProvider } from "../booking/BookingContext";
import { FREE_CANCEL_HOURS, AIRPORT_FREE_WAIT_MINUTES } from "../lib/policy";
import { CHILD_SEAT_USD, MAX_CHILD_SEATS, usd } from "../lib/quote";
import { MAX_SEAT_AGE } from "../lib/childSeats";
import { MIN_NOTICE_HOURS, durationLabel } from "../lib/derivedTime";
import indexHtml from "../../index.html?raw";

// The quote card + fleet read pricing from Supabase; stub it for the render.
vi.mock("../lib/supabase", () => {
  const builder = () => {
    const b: {
      select: () => unknown; eq: () => unknown; order: () => unknown;
      then: (res: (v: unknown) => unknown) => Promise<unknown>;
    } = {
      select() { return b; }, eq() { return b; }, order() { return b; },
      then(res) { return Promise.resolve({ data: [], error: null }).then(res); },
    };
    return b;
  };
  return {
    supabase: {
      from: builder,
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    },
  };
});

describe("Landing", () => {
  it("renders the v3 hero and trust copy with no exclamation points", () => {
    const { container } = render(
      <MemoryRouter>
        <BookingProvider>
          <Landing />
        </BookingProvider>
      </MemoryRouter>,
    );
    // The headline is two lines by design now, so it carries a <br>. What
    // must survive that is the SENTENCE: a screen reader, a copy-paste and a
    // crawler all still get one clean line with the space intact — which is
    // what this asserts, and why the old "no <br>" rule is no longer the
    // way to guarantee it.
    expect(container.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim())
      .toBe("Your ride is ready when you are.");
    // the three marks under the headline (§07)
    expect(screen.getAllByText(/Private, never shared/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Fixed price/i).length).toBeGreaterThanOrEqual(1);
    // the card is symmetric: from and to are the same control, and neither
    // is chosen for the traveller — the airport is no longer pre-filled
    const pickup = screen.getByRole("combobox", { name: "Pickup location" });
    expect(pickup).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Drop-off location" })).toBeInTheDocument();
    // Reverse is not on the hero card in the mockup; it lives on step 1 of
    // the flow, which is the only place it was ever used twice.
    expect(screen.queryByRole("button", { name: /reverse pickup and drop-off/i })).toBeNull();
    // certainty needs no exclamation mark
    expect(container.textContent).not.toContain("!");
  });
});

// The section heads. Each band opened with an uppercase eyebrow over its
// serif heading, in two different styles, and every heading assembled a
// word at a time on scroll; the closer put a spaced-capitals tagline
// between its line and its button. The hero keeps its eyebrow — the one
// that says what the business is — and the two bookend headlines, the
// hero's and the closer's, keep their staged entrance.
describe("Landing — one heading per section, nothing stacked over it", () => {
  const page = () => render(
    <MemoryRouter>
      <BookingProvider>
        <Landing />
      </BookingProvider>
    </MemoryRouter>,
  );

  it("labels the hero alone, and lets each section's heading open it", () => {
    const { container } = page();
    const eyebrows = [...container.querySelectorAll(".eyebrow")];
    expect(eyebrows).toHaveLength(1);
    expect(eyebrows[0].closest("#top")).not.toBeNull();
    for (const id of ["how-it-works", "fleet", "faq"]) {
      const h2s = container.querySelectorAll(`#${id} h2`);
      expect(h2s, id).toHaveLength(1);
      // read at once, not assembled word by word under the reader
      expect(h2s[0].classList.contains("wsplit"), id).toBe(false);
    }
    expect(container.querySelector("#fleet h2")?.textContent).toBe("Pick the one that fits your group.");
    expect(container.querySelector("#faq h2")?.textContent).toBe("A few things, already taken care of.");
  });

  it("asks for the booking in one name, and closes on the line and the button", () => {
    const { container } = page();
    const closer = container.querySelector(".closer")!;
    expect(closer.querySelector(".ctag")).toBeNull();
    expect(closer.textContent).not.toMatch(/sent for you/i);
    // the route's button and the closer's say the same thing
    const routeBtn = container.querySelector("#how-it-works .jbook")!;
    const closerBtn = closer.querySelector("button")!;
    expect(routeBtn.textContent?.trim()).toBe("Book your transfer");
    expect(closerBtn.textContent?.trim()).toBe("Book your transfer");
  });

  it("does not stagger the FAQ's questions in, one after another", () => {
    const { container } = page();
    expect(container.querySelector("#faq .flist")?.classList.contains("stagger")).toBe(false);
    // the band itself still arrives, once
    expect(container.querySelector("#faq .faq")?.classList.contains("flow")).toBe(true);
  });
});

// The pillars and the FAQ were written before the guest emails and the
// booking rules, and promised a driver photo sent "the morning you
// travel", a driver "at the gate" with a sign, sixty minutes of waiting,
// "three hours late and your driver is still there", half the fare for a
// late cancel, free changes and free child seats "because the law
// requires them". None of it was built or decided. These pin the page to
// what the product does (api/booking-alerts.ts, src/lib/policy.ts), so
// the old promises cannot drift back in with a copy edit.
describe("Landing — only promises what is true", () => {
  function copyOf(selector: string): string {
    const { container } = render(
      <MemoryRouter>
        <BookingProvider>
          <Landing />
        </BookingProvider>
      </MemoryRouter>,
    );
    const el = container.querySelector(selector);
    expect(el, selector).not.toBeNull();
    return el!.textContent!.replace(/\s+/g, " ");
  }

  // Each of these was on the page, and each is untrue or was never the
  // owner's word. The sign, the waiting times and the seat price came off
  // this list when the owner decided them; they are pinned below instead.
  const NEVER: [string, RegExp][] = [
    ["a driver photo", /photo/i],
    ["a message the morning you travel", /\bthe morning\b/i],
    ["being met at the gate", /\bat the gate\b/i],
    ["a late-cancel fee", /a fee may apply/i],
    ["a late-cancel fee of half", /charge half|\bhalf\b/i],
    ["a waiting time nobody set", /three hours|sixty minutes/i],
    ["free child seats", /no extra charge/i],
    ["a legal claim", /\blaw\b/i],
    ["free changes", /changes[^.]*\bfree\b/i],
    ["the fare settled in advance", /settled in advance/i],
  ];

  it.each([["the route", "#how-it-works"], ["the FAQ", "#faq"]])(
    "nothing in %s promises what the product does not do",
    (_, selector) => {
      const text = copyOf(selector);
      for (const [what, pattern] of NEVER) expect(text, what).not.toMatch(pattern);
      // A driver is "your driver", or "they" — never "he".
      expect(text).not.toMatch(/\b(he|him|his)\b/i);
    },
  );

  // The route is the page's account of what happens after booking, so it
  // carries the promises most likely to drift: what you pay with, and the
  // sign. Card payment is off; nothing is taken online.
  it("walks through the steps without promising a card charge or a late fee", () => {
    const steps = copyOf("#how-it-works");
    expect(steps).not.toMatch(/\bcard\b/i);
    expect(steps).not.toMatch(/\bfee\b|late charge/i);
    expect(steps).toMatch(/pay nothing now/i);
    expect(steps).toMatch(/cash at the end, in US dollars or florins/i);
    // the sign is an airport thing — a hotel pickup gets no sign
    expect(steps).toMatch(/At the airport, in arrivals with your name on a sign/);
  });

  // Six short answers at most (the owner: "keep it minimal", then "max
  // 6"), each from the constant that decides it.
  it("states the owner's decisions, from the constants that hold them", () => {
    const faq = copyOf("#faq");
    expect(document.querySelectorAll("#faq .fitem").length).toBeLessThanOrEqual(6);
    expect(faq).toMatch(/arrivals hall with a sign with your name/);
    expect(faq).toMatch(/name, car and plate/);
    expect(faq).toContain(`${usd(CHILD_SEAT_USD)} per seat each way`);
    expect(faq).toContain(`children up to ${MAX_SEAT_AGE}`);
    expect(MAX_CHILD_SEATS).toBe(2);
    expect(faq).toMatch(/In cash to your driver, in US dollars or florins/);
    expect(faq).toMatch(/Tips are up to you/);
    expect(faq).toMatch(/actually land/);
    expect(faq).toContain(`waits up to ${AIRPORT_FREE_WAIT_MINUTES} minutes, free`);
    expect(faq).toMatch(/Can I cancel\?\W*Yes, for free/);
    expect(faq).toContain(`at least ${FREE_CANCEL_HOURS} hours ahead`);
    expect(faq).toContain(`At least ${durationLabel(MIN_NOTICE_HOURS * 60)} before pickup`);

    // The driver's name, car and plate left the route when the owner asked
    // for it to be kept minimal; the FAQ above still says it in full.
    const route = copyOf("#how-it-works");
    expect(route).toContain(`${AIRPORT_FREE_WAIT_MINUTES} minutes`);
    expect(route).toContain(`${FREE_CANCEL_HOURS} hours before pickup`);
  });

  it("keeps the link previews to the same facts", () => {
    const metas = [...indexHtml.matchAll(/<meta[^>]+(?:name|property)="(?:description|og:description|twitter:description)"[^>]*>/g)]
      .map((m) => m[0]);
    expect(metas).toHaveLength(3);
    for (const m of metas) {
      expect(m).not.toMatch(/\bgate\b|settled|in advance|photo/i);
      expect(m).toMatch(/arrivals hall/);
    }
  });
});
