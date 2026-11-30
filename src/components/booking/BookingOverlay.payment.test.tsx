// The four-step flow — the shape the site actually ships with.
//
// STRIPE_KEY is read once, at module scope, so this file stubs the env and
// then imports the overlay dynamically. Its sibling BookingOverlay.test.tsx
// covers the no-key case, where Review is the last step and the fare is
// settled with the driver instead.
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

vi.mock("../../booking/useAuth", () => ({
  useAuth: () => ({ account: null, user: null, loading: false }),
}));

/** Flipped on to make the ride insert fail once, so the retry path is real. */
const rideInsert = { fails: false };

vi.mock("../../lib/supabase", () => {
  const make = () => {
    const b: {
      insert: (p: Record<string, unknown>) => unknown;
      select: () => unknown; eq: () => unknown; order: () => unknown;
      then: (res: (v: unknown) => unknown) => Promise<unknown>;
    } = {
      insert: (p: Record<string, unknown>) => ({
        select: () => ({
          single: () => Promise.resolve(rideInsert.fails
            ? { data: null, error: { message: "network" } }
            : { data: { id: "ride-9", booking_ref: p.booking_ref ?? "CB-TEST9" }, error: null }),
        }),
      }),
      select() { return b; }, eq() { return b; }, order() { return b; },
      then(res) { return Promise.resolve({ data: [], error: null }).then(res); },
    };
    return b;
  };
  return {
    supabase: {
      from: () => make(),
      auth: {
        getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signInAnonymously: () => Promise.resolve({ data: { user: { id: "anon-1" } }, error: null }),
      },
    },
  };
});

// Three card fields now, not one combined element: number, expiry and CVC,
// each mounted into this form's own field shell. The stub records what was
// created and where it landed, so the test can prove the split without
// loading Stripe.js — and carries `on`, because the real elements report
// their brand and their errors back to us to render.
const mounted: { type: string; node: HTMLElement }[] = [];
const elements = {
  create: (type: string) => ({
    mount: (node: HTMLElement) => { mounted.push({ type, node }); },
    on: () => {},
  }),
  getElement: () => null,
};
const confirmCardPayment = vi.fn(async () => ({ error: undefined }));
vi.mock("../../lib/stripe", () => ({
  getStripe: async () => ({ elements: () => elements, confirmCardPayment }),
}));

import { BookingProvider, useBooking } from "../../booking/BookingContext";
import { placeById, selFromPlace, AIRPORT } from "../../data/places";

type OverlayType = typeof import("./BookingOverlay").default;
let BookingOverlay: OverlayType;

beforeAll(async () => {
  vi.stubEnv("VITE_STRIPE_PUBLISHABLE_KEY", "pk_test_stub");
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({ clientSecret: "cs_test_stub" }),
  })));
  // rAF is what the card field is mounted on; run it straight away
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { fn(0); return 0; });
  BookingOverlay = (await import("./BookingOverlay")).default;
});
afterAll(() => vi.unstubAllEnvs());

/** Stands in for the card on the home page, which takes the route, the day
    and — for an airport pickup — the landing hour before the flow opens. */
function Opener() {
  const { open, setField } = useBooking();
  return (
    <button onClick={() => {
      setField("flightLanding", "14:00");
      open({
        from: selFromPlace(AIRPORT),
        to: selFromPlace(placeById("ritz")!),
        date: "2026-09-01",
        pax: 2,
      });
    }}>launch</button>
  );
}

const next = (label: RegExp) => fireEvent.click(screen.getByRole("button", { name: label }));

function fillContact() {
  fireEvent.change(screen.getByLabelText(/name for the driver's sign/i), { target: { value: "Ada Lovelace" } });
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: "ada@example.com" } });
  fireEvent.change(screen.getByLabelText(/whatsapp \/ phone/i), { target: { value: "+1 555 123 4567" } });
}

describe("BookingOverlay — four steps, with a card at the end", () => {
  it("walks car → details → review → payment, and never asks for the route", async () => {
    const onConfirmed = vi.fn();
    render(
      <BookingProvider>
        <Opener />
        <BookingOverlay onConfirmed={onConfirmed} />
      </BookingProvider>,
    );
    fireEvent.click(screen.getByText("launch"));

    const label = () => document.querySelector(".bstep")!;
    const fill = () => document.querySelector<HTMLElement>(".bprog-fill")!.style.width;

    // Step 1 — the car, and nothing the card already took. Not the route,
    // not the day, not the hour: none of the three is on this screen.
    expect(label()).toHaveTextContent("Step one of four · Your car");
    expect(fill()).toBe("25%");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: /flight lands at/i })).toBeNull();

    next(/^your details$/i);
    await waitFor(() => expect(label()).toHaveTextContent("Step two of four · Your details"));
    // the card's landing time is what the driver's moment is worked out from
    expect(await screen.findByText(/Your driver waits from 2:30 PM/)).toBeInTheDocument();
    fillContact();

    next(/^review$/i);
    await waitFor(() => expect(label()).toHaveTextContent("Step three of four · Review"));
    expect(screen.getByText(/Does this look/)).toBeInTheDocument();
    // review reads back what the driver will be told
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    // With a card to take, review does not book and does not speak for
    // the cash fallback: the card step is still its own, unchanged.
    expect(screen.queryByText(/Cash to your driver/)).toBeNull();
    expect(screen.queryByRole("button", { name: /reserve your car/i })).toBeNull();

    // Step 4 — the card. Arriving is what reserves the ride and asks for
    // the payment intent; the traveller does not press anything to start it.
    next(/^continue to payment$/i);
    await waitFor(() => expect(label()).toHaveTextContent("Step four of four · Payment"));
    // three fields, each in its own shell, in the order a card is read
    await waitFor(() => expect(mounted.length).toBe(3));
    expect(mounted.map((m) => m.type)).toEqual(["cardNumber", "cardExpiry", "cardCvc"]);
    // and each one landed inside this form's field chrome, not a bare box
    expect(mounted.every((m) => m.node.closest(".cardbox"))).toBe(true);
    expect(screen.getByLabelText(/name on card/i)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith("/api/create-payment-intent", expect.objectContaining({ method: "POST" }));

    // and the primary is now the price, not another "next"
    const pay = await screen.findByRole("button", { name: /^pay \$\d/i });
    fireEvent.click(pay);
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({ rideId: "ride-9", paid: true, time: "14:30" }),
    ));
  });

  it("leaves a retry, not a dead button, when the reservation never lands", async () => {
    rideInsert.fails = true;
    const onConfirmed = vi.fn();
    try {
      render(
        <BookingProvider>
          <Opener />
          <BookingOverlay onConfirmed={onConfirmed} />
        </BookingProvider>,
      );
      fireEvent.click(screen.getByText("launch"));
      next(/^your details$/i);
      await screen.findByLabelText(/name for the driver's sign/i);
      fillContact();
      next(/^review$/i);
      await screen.findByText(/Does this look/);
      next(/^continue to payment$/i);

      // The step is reached, the reservation is not, and the reason says so.
      await screen.findByRole("alert");
      expect(document.querySelector(".bstep")).toHaveTextContent("Payment");
      // no empty card box sitting where a field never arrived
      expect(document.querySelector(".cardform")).toBeNull();

      // The button in front of the error retries the whole thing rather than
      // doing nothing, and this time the reservation lands.
      rideInsert.fails = false;
      fireEvent.click(await screen.findByRole("button", { name: /^try again$/i }));
      await waitFor(() => expect(screen.getByRole("button", { name: /^pay \$\d/i })).toBeInTheDocument());
    } finally {
      rideInsert.fails = false;
    }
  });
});
