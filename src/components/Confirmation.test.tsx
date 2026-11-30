import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { BookingProvider } from "../booking/BookingContext";
import Confirmation from "./Confirmation";
import { confirmWindowLabel } from "../lib/policy";

const booking = {
  rideId: "9f3c2a1e-77aa-4bde-9c11-52e6d0aa91aa",
  bookingRef: "CB-7KM4Q",
  from: "Queen Beatrix International Airport",
  to: "The Ritz-Carlton Aruba",
  date: "2026-07-20",
  time: "14:35",
  vehicle: "suv",
  total: 58, // USD — the only currency in the UI
  paid: false,
  flightNumber: "AA1234",
  contactName: "Ada Lovelace",
};

function At() {
  const { pathname, search } = useLocation();
  return <p data-testid="at">{pathname + search}</p>;
}

describe("Confirmation", () => {
  it("renders the v3 tag with ref, route, derived pickup and USD fare", () => {
    render(
      <MemoryRouter>
        <BookingProvider>
          <Confirmation booking={booking} />
        </BookingProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("CB-7KM4Q")).toBeInTheDocument();
    expect(screen.getByText("Queen Beatrix International Airport")).toBeInTheDocument();
    expect(screen.getByText("The Ritz-Carlton Aruba")).toBeInTheDocument();
    // times are always explicit about AM/PM and about the island's clock
    expect(screen.getByText(/2:35 PM/)).toBeInTheDocument();
    expect(screen.getAllByText(/Aruba time \(AST\)/).length).toBeGreaterThan(0);
    // and dates never render numerically
    expect(screen.getByText("Mon 20 Jul 2026")).toBeInTheDocument();
    expect(screen.getByText("$58")).toBeInTheDocument();
    expect(screen.getByText(/AA1234, tracked/)).toBeInTheDocument();
    expect(screen.getByText(/arrivals hall at AUA/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add to calendar/i })).toBeInTheDocument();
    // flight moves → we move with it (only promised when a flight exists)
    expect(screen.getByText(/if it moves, we move with it/i)).toBeInTheDocument();
    // what happens next: a booking this far out hears about its driver by
    // email, and is not promised a WhatsApp confirmation
    expect(screen.getByText(/email you your driver's name, car and plate/i)).toBeInTheDocument();
    expect(screen.queryByText(/confirm on WhatsApp/i)).toBeNull();
  });

  it("says where the guest is met only when that is the airport, and promises nothing it doesn't send", () => {
    const { unmount } = render(
      <MemoryRouter><BookingProvider><Confirmation booking={booking} /></BookingProvider></MemoryRouter>,
    );
    expect(screen.getByText(/email you your driver's name/i)).toBeInTheDocument();
    expect(screen.queryByText(/Sent 12h before/)).toBeNull();
    unmount();
    render(
      <MemoryRouter><BookingProvider>
        <Confirmation booking={{ ...booking, from: "The Ritz-Carlton Aruba", to: "Eagle Beach", flightNumber: undefined }} />
      </BookingProvider></MemoryRouter>,
    );
    expect(screen.queryByText(/arrivals hall/i)).toBeNull();
    expect(screen.queryByText("Met at")).toBeNull();
  });

  it("promises a WhatsApp confirmation only for a short-notice ride", () => {
    // an hour from now on the island's clock
    const soon = new Date(Date.now() + 60 * 60_000 - 4 * 3_600_000).toISOString();
    render(
      <MemoryRouter><BookingProvider>
        <Confirmation booking={{ ...booking, date: soon.slice(0, 10), time: soon.slice(11, 16) }} />
      </BookingProvider></MemoryRouter>,
    );
    expect(screen.getByText(new RegExp(`confirm on WhatsApp within ${confirmWindowLabel()}`, "i"))).toBeInTheDocument();
    expect(screen.queryByText(/email you your driver's name/i)).toBeNull();
  });

  it("does not call a short-notice ride confirmed while a person still has to check it", () => {
    const soon = new Date(Date.now() + 60 * 60_000 - 4 * 3_600_000).toISOString();
    render(
      <MemoryRouter><BookingProvider>
        <Confirmation booking={{ ...booking, date: soon.slice(0, 10), time: soon.slice(11, 16) }} />
      </BookingProvider></MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/your booking is in/i);
    expect(screen.queryByText(/confirmed\./i)).toBeNull();
    expect(screen.getByRole("dialog", { name: "Booking received" })).toBeInTheDocument();
  });

  it("heads a ride to the airport as a booking, not an arrival", () => {
    render(
      <MemoryRouter><BookingProvider>
        <Confirmation booking={{ ...booking, from: "The Ritz-Carlton Aruba", to: "Queen Beatrix International Airport" }} />
      </BookingProvider></MemoryRouter>,
    );
    expect(screen.queryByText(/arrival/i)).toBeNull();
    expect(screen.getByRole("dialog", { name: "Booking confirmed" })).toBeInTheDocument();
  });

  it("takes focus to its heading, so the outcome is the first thing read", () => {
    render(
      <MemoryRouter><BookingProvider><Confirmation booking={booking} /></BookingProvider></MemoryRouter>,
    );
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
    expect(document.activeElement).toHaveTextContent(/your car is confirmed/i);
  });

  // No WhatsApp number in this environment (as in tests): the row used to
  // offer no way to reach anybody. It offers /support, booking named.
  it("offers Contact support, with the booking, when there is no WhatsApp to offer", () => {
    render(
      <MemoryRouter>
        <BookingProvider>
          <Routes>
            <Route path="/" element={<Confirmation booking={booking} />} />
            <Route path="/support" element={<At />} />
          </Routes>
        </BookingProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: /whatsapp us/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /contact support/i }));
    expect(screen.getByTestId("at")).toHaveTextContent("/support?ref=CB-7KM4Q");
  });

  it("renders nothing without a booking", () => {
    const { container } = render(
      <MemoryRouter>
        <BookingProvider>
          <Confirmation booking={null} />
        </BookingProvider>
      </MemoryRouter>,
    );
    expect(container.querySelector(".conf")).toBeNull();
  });
});
