import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import TripReceipt from "./TripReceipt";

const base = {
  onClose: vi.fn(), isReceipt: true, bookingRef: "CB-7KM4Q", when: "Thu 12 Nov 2026 · 2:35 PM",
  from: "Queen Beatrix International Airport", to: "Eagle Beach", vehicle: "Transit", driver: "Ana Croes",
  payment: "Paid", totalLabel: "Total paid", total: "US$56", issued: "Sun 29 Nov 2026 · 9:00 AM",
};

describe("TripReceipt", () => {
  it("prints the guest's billing details when they have set any", () => {
    render(<TripReceipt {...base} billing={{
      name: "Greta Croes", company: "Croes Travel BV", taxId: "NL123456789B01",
      address: ["Keizersgracht 1", "1015 CJ Amsterdam", "Netherlands"], email: "accounts@croes.example",
    }} />);
    const billed = screen.getByRole("region", { name: /billed to/i });
    for (const line of ["Greta Croes", "Croes Travel BV", "Keizersgracht 1", "1015 CJ Amsterdam", "Netherlands",
      "accounts@croes.example", "Tax ID: NL123456789B01"])
      expect(within(billed).getByText(line)).toBeInTheDocument();
  });

  it("leaves out lines that were not given", () => {
    render(<TripReceipt {...base} billing={{ name: "Greta Croes", company: "", taxId: "", address: [], email: "g@x.example" }} />);
    const billed = screen.getByRole("region", { name: /billed to/i });
    expect(within(billed).queryByText(/tax id/i)).toBeNull();
  });

  it("is the receipt it was before for an account with no billing details", () => {
    render(<TripReceipt {...base} />);
    expect(screen.queryByRole("region", { name: /billed to/i })).toBeNull();
    expect(screen.getByText("CB-7KM4Q")).toBeInTheDocument();
  });
});
