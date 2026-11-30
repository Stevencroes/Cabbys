// The booking flow's ways in and out, and the fields that answer as they
// are left — the fixes from the customer-site pass, each pinned to the
// fault it closed.
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";

vi.mock("../../booking/useAuth", () => ({
  useAuth: () => ({ account: null, user: null, loading: false }),
}));

vi.mock("../../lib/supabase", () => {
  const make = () => {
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
      from: () => make(),
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    },
  };
});

import { BookingProvider, useBooking } from "../../booking/BookingContext";
import BookingOverlay from "./BookingOverlay";
import { placeById, selFromPlace, AIRPORT } from "../../data/places";

function Opener() {
  const { open, setField } = useBooking();
  return (
    <button onClick={() => {
      setField("flightLanding", "14:05");
      open({ from: selFromPlace(AIRPORT), to: selFromPlace(placeById("ritz")!), date: "2026-09-01", pax: 2 });
    }}>launch</button>
  );
}

const next = (label: RegExp) => fireEvent.click(screen.getByRole("button", { name: label }));
const flow = () => screen.queryByRole("dialog", { name: /book your transfer/i });

function renderFlow() {
  render(<BookingProvider><Opener /><BookingOverlay /></BookingProvider>);
  fireEvent.click(screen.getByText("launch"));
}

afterEach(() => {
  history.replaceState(null, "", "/");
});

describe("leaving the flow", () => {
  it("closes from any step in one press of Close — it used to step back one screen per press", async () => {
    renderFlow();
    next(/^your details$/i);
    expect(screen.getByLabelText(/name for the driver's sign/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^close$/i }));
    await waitFor(() => expect(flow()).toBeNull());
    expect(location.hash).toBe("");
  });

  it("closes on Escape from a later step too, rather than walking back", async () => {
    renderFlow();
    next(/^your details$/i);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(flow()).toBeNull());
  });

  it("keeps everything typed when it closes, so reopening picks up where it was", async () => {
    renderFlow();
    next(/^your details$/i);
    fireEvent.change(screen.getByLabelText(/name for the driver's sign/i), { target: { value: "Ada Lovelace" } });
    fireEvent.click(screen.getByRole("button", { name: /^close$/i }));
    await waitFor(() => expect(flow()).toBeNull());

    fireEvent.click(screen.getByText("launch"));
    next(/^your details$/i);
    expect(screen.getByLabelText(/name for the driver's sign/i)).toHaveValue("Ada Lovelace");
  });
});

describe("the party steppers", () => {
  it("name what they count, and what each button does to it", () => {
    renderFlow();
    const guests = screen.getByRole("group", { name: "Guests" });
    fireEvent.click(within(guests).getByRole("button", { name: "Add a guest" }));
    expect(screen.getByTestId("b-pax")).toHaveTextContent("3");
    // the new count is announced, not just drawn
    expect(screen.getByTestId("b-pax")).toHaveAttribute("aria-live", "polite");
    expect(within(screen.getByRole("group", { name: "Bags" })).getByRole("button", { name: "Remove a bag" })).toBeEnabled();
  });
});

describe("the details step", () => {
  const fillName = () =>
    fireEvent.change(screen.getByLabelText(/name for the driver's sign/i), { target: { value: "Ada Lovelace" } });

  it("says an email is malformed when the guest leaves the box, not after Continue", () => {
    renderFlow();
    next(/^your details$/i);
    const email = screen.getByLabelText(/^email$/i);
    fireEvent.change(email, { target: { value: "ada@example" } });
    fireEvent.blur(email);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/needs an @ and a domain/i);
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAttribute("aria-describedby", alert.id);

    // and lets go the moment it is right
    fireEvent.change(email, { target: { value: "ada@example.com" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(email).not.toHaveAttribute("aria-invalid");
  });

  it("does not call an empty box a mistake on the way past it", () => {
    renderFlow();
    next(/^your details$/i);
    fireEvent.blur(screen.getByLabelText(/^email$/i));
    fireEvent.blur(screen.getByLabelText(/whatsapp \/ phone/i));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks for a country code on a number the driver could not dial from Aruba, without refusing it", () => {
    renderFlow();
    next(/^your details$/i);
    const phone = screen.getByLabelText(/whatsapp \/ phone/i);
    fireEvent.change(phone, { target: { value: "555 000 1234" } });
    expect(screen.getByText(/add your country code/i)).toBeInTheDocument();
    expect(phone).toHaveAttribute("aria-describedby", "hint-phone");

    // a full international number needs no advice
    fireEvent.change(phone, { target: { value: "+1 555 000 1234" } });
    expect(screen.queryByText(/add your country code/i)).toBeNull();
    // nor does a local Aruban one, which is seven digits
    fireEvent.change(phone, { target: { value: "593 1234" } });
    expect(screen.queryByText(/add your country code/i)).toBeNull();

    // and it never blocks the step
    fillName();
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: "ada@example.com" } });
    fireEvent.change(phone, { target: { value: "555 000 1234" } });
    next(/^review$/i);
    expect(screen.getByText(/Does this look/)).toBeInTheDocument();
  });
});

describe("the review", () => {
  function toReview() {
    renderFlow();
    next(/^your details$/i);
    fireEvent.change(screen.getByLabelText(/name for the driver's sign/i), { target: { value: "Ada Lovelace" } });
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/whatsapp \/ phone/i), { target: { value: "+1 555 000 1234" } });
    next(/^review$/i);
  }

  it("reads back the email the confirmation goes to", () => {
    toReview();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
  });

  it("names what each change link can change, and the route's leaves for the card", async () => {
    toReview();
    expect(screen.queryByRole("button", { name: /change the trip or the car/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /change guests, bags or car/i }));
    expect(screen.getByText(/Who's coming/)).toBeInTheDocument();

    next(/^your details$/i);
    next(/^review$/i);
    fireEvent.click(screen.getByRole("button", { name: /change the route, date or time/i }));
    await waitFor(() => expect(flow()).toBeNull());
  });
});

describe("on a phone", () => {
  it("puts the fare and the way on straight after the cars, ahead of the map", () => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q.includes("max-width: 999px"), media: q, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
      dispatchEvent() { return false; },
    })) as unknown as typeof window.matchMedia;
    try {
      renderFlow();
      const rail = document.querySelector(".pcol-rail")!;
      const foot = rail.querySelector(".pfoot")!;
      const map = rail.querySelector(".tripmap")!;
      expect(foot.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      window.matchMedia = real;
    }
  });

  it("keeps the map heading the rail beside the cars on a wide screen", () => {
    renderFlow();
    const rail = document.querySelector(".pcol-rail")!;
    const foot = rail.querySelector(".pfoot")!;
    const map = rail.querySelector(".tripmap")!;
    expect(map.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("where focus goes", () => {
  // Each step's button belongs to the step it leaves, so pressing it
  // dropped focus to <body> — and on opening, focus never entered the
  // dialog at all. The new screen's heading takes it.
  it("enters the dialog on its heading, then moves to each new step's", async () => {
    renderFlow();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: /who's coming/i }));
    next(/^your details$/i);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: /who are we meeting/i })));
  });

  it("hands focus back to what opened the flow when it closes", async () => {
    render(<BookingProvider><Opener /><BookingOverlay /></BookingProvider>);
    const launch = screen.getByText("launch");
    launch.focus();
    fireEvent.click(launch);
    expect(document.activeElement).not.toBe(launch);
    fireEvent.click(screen.getByRole("button", { name: /^close$/i }));
    await waitFor(() => expect(flow()).toBeNull());
    expect(document.activeElement).toBe(launch);
  });
});
