import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

// No VITE_WHATSAPP_NUMBER: the build the page must still be honest in.
vi.mock("../../lib/whatsapp", () => ({
  whatsappEnabled: false,
  whatsappLink: () => null,
}));

import ContactWays from "./ContactWays";
import { SUPPORT_EMAIL } from "../../lib/support";

describe("ContactWays without a WhatsApp number", () => {
  it("offers no WhatsApp, and does not present email as the fast lane", () => {
    render(<MemoryRouter><ContactWays role="guest" /></MemoryRouter>);
    const list = screen.getByRole("list", { name: /ways to reach us/i });
    expect(within(list).queryByRole("link", { name: /whatsapp/i })).toBeNull();
    // the plain address is listed as itself…
    expect(within(list).getByRole("link", { name: /email/i })).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
    // …and the urgent instruction is said separately, with the subject set
    const urgent = screen.getByRole("link", { name: /email us with urgent in the subject/i });
    expect(urgent.getAttribute("href")).toBe(`mailto:${SUPPORT_EMAIL}?subject=URGENT`);
  });
});
