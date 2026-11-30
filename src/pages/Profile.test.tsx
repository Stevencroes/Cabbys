import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";

const updateProfile = vi.fn();
const updatePassword = vi.fn();
const signOut = vi.fn();
const signOutEverywhere = vi.fn();
const openAuth = vi.fn();
const startBooking = vi.fn();
const loadMyRides = vi.fn();

// One object per render, or the effect keyed on `account` re-fires forever.
const NAMED = { id: "u1", email: "greta@example.com", user_metadata: { full_name: "Greta Croes", phone: "+2971234567" } };
const BARE = { id: "u1", email: "greta@example.com", user_metadata: {} };
const BILLED = {
  id: "u1", email: "greta@example.com",
  user_metadata: {
    full_name: "Greta Croes", phone: "+2971234567",
    billing: {
      name: "", company: "Croes Travel BV", tax_id: "NL123456789B01", email: "accounts@croes.example",
      address: { line1: "Keizersgracht 1", city: "Amsterdam", postal_code: "1015 CJ", country: "NL" },
    },
  },
};

let current: Record<string, unknown> | null = NAMED;
let authLoading = false;

vi.mock("../booking/useAuth", async () => {
  const actual = await vi.importActual<typeof import("../booking/useAuth")>("../booking/useAuth");
  return {
    ...actual,
    useAuth: () => ({
      account: current, user: current, loading: authLoading,
      updateProfile, updatePassword, signOut, signOutEverywhere,
    }),
  };
});

vi.mock("../components/auth/AuthModal", async () => {
  const actual = await vi.importActual<typeof import("../components/auth/AuthModal")>("../components/auth/AuthModal");
  return { ...actual, useAuthModal: () => ({ openAuth }) };
});

vi.mock("../booking/useStartBooking", () => ({ useStartBooking: () => startBooking }));
vi.mock("../lib/myRides", () => ({ loadMyRides: (id: string) => loadMyRides(id) }));

import Profile from "./Profile";

const DAY = 86_400_000;
/** A row as the booking flow writes it: Aruba wall clock, no instant. */
function ride(id: string, days: number, over: Record<string, unknown> = {}) {
  const at = new Date(Date.now() + days * DAY - 4 * 3_600_000);
  return {
    id, booking_ref: `CB-${id.toUpperCase()}`,
    pickup_location: "Queen Beatrix International Airport", dropoff_location: "Eagle Beach",
    scheduled_date: at.toISOString().slice(0, 10), scheduled_time: at.toISOString().slice(11, 16),
    vehicle_class: "transit", vehicle_type: "transit",
    fare_total: 100, status: "confirmed",
    ...over,
  };
}
const RIDES = [
  ride("cardpaid", -3, { status: "completed", payment_status: "paid", driver_name: "Ana Croes" }),
  ride("cardheld", 4, { status: "confirmed", payment_status: "authorized" }),
  ride("cash", -10, { status: "completed" }),
  ride("canx", -20, { status: "cancelled" }),
  // a cash ride still ahead: no money has moved, so it is not a payment
  ride("ahead", 6, { status: "confirmed" }),
];

/** The page opens on one section; ?section= picks which, as the index does. */
const renderPage = (at = "personal") =>
  render(<MemoryRouter initialEntries={[`/profile?section=${at}`]}><Profile /></MemoryRouter>);
const section = (name: RegExp) => screen.getByRole("region", { name });
const edit = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const nameField = () => screen.getByRole("textbox", { name: /^name$/i });
const phoneField = () => screen.getByRole("textbox", { name: /whatsapp/i });
const save = () => fireEvent.click(screen.getByRole("button", { name: /^save/i }));
const openPassword = () => edit(/^change password$/i);
const newPw = () => screen.getByLabelText(/^new password$/i);
const repeatPw = () => screen.getByLabelText(/repeat new password/i);
const changePw = () => fireEvent.click(screen.getByRole("button", { name: /^change password$/i }));
/** the failure line under a form, not a field's own reason */
const failLine = () => screen.findByText(/wasn't (saved|changed)|still signed in/i);

describe("Profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    current = NAMED;
    authLoading = false;
    updateProfile.mockResolvedValue({ error: null });
    updatePassword.mockResolvedValue({ error: null });
    signOutEverywhere.mockResolvedValue({ error: null });
    loadMyRides.mockResolvedValue({ ok: true, rides: [], claimed: 0 });
  });

  // ── the page ──

  it("reads as a settled account: who is signed in, and each fact as a row", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: /your profile/i })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const personal = section(/personal details/i);
    expect(within(personal).getByText("Greta Croes")).toBeInTheDocument();
    expect(within(personal).getByText("+2971234567")).toBeInTheDocument();
    // no fields until one is asked for
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("indexes its sections, each by its own address", () => {
    renderPage();
    const index = screen.getByRole("navigation", { name: /profile sections/i });
    const links = within(index).getAllByRole("link").map((a) => a.textContent);
    expect(links).toEqual(["Personal", "Billing", "Payments", "Security", "Account"]);
    expect(within(index).getByRole("link", { name: "Personal" })).toHaveAttribute("href", "/profile");
    expect(within(index).getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/profile?section=billing");
    expect(within(index).getByRole("link", { name: "Personal" })).toHaveAttribute("aria-current", "page");
  });

  // The owner: the chosen section only, not all five "just laying there".
  it("shows only the chosen section, and moves to the one picked", async () => {
    renderPage();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(screen.queryByRole("heading", { level: 2, name: /billing details/i })).toBeNull();
    const index = screen.getByRole("navigation", { name: /profile sections/i });
    fireEvent.click(within(index).getByRole("link", { name: "Billing" }));
    const h = screen.getByRole("heading", { level: 2, name: /billing details/i });
    expect(screen.queryByRole("heading", { level: 2, name: /personal details/i })).toBeNull();
    expect(within(index).getByRole("link", { name: "Billing" })).toHaveAttribute("aria-current", "page");
    // the keyboard follows the switch, so it is not left on a stale link
    await waitFor(() => expect(h).toHaveFocus());
  });

  it("opens on the section the address names, and on Personal for one it doesn't know", () => {
    renderPage("security");
    expect(screen.getByRole("heading", { level: 2, name: /security/i })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
    cleanup();
    renderPage("nonsense");
    expect(screen.getByRole("heading", { level: 2, name: /personal details/i })).toBeInTheDocument();
  });

  it("asks before a switch throws away a half-typed change", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPage();
    edit(/edit name/i);
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    const index = screen.getByRole("navigation", { name: /profile sections/i });
    fireEvent.click(within(index).getByRole("link", { name: "Billing" }));
    expect(confirm).toHaveBeenCalled();
    expect(nameField()).toHaveValue("Greta C");
    confirm.mockReturnValue(true);
    fireEvent.click(within(index).getByRole("link", { name: "Billing" }));
    expect(screen.getByRole("heading", { level: 2, name: /billing details/i })).toBeInTheDocument();
    confirm.mockRestore();
  });

  it("switches without asking when nothing was typed", () => {
    const confirm = vi.spyOn(window, "confirm");
    renderPage();
    edit(/edit name/i);
    const index = screen.getByRole("navigation", { name: /profile sections/i });
    fireEvent.click(within(index).getByRole("link", { name: "Payments" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 2, name: /payments/i })).toBeInTheDocument();
    confirm.mockRestore();
  });

  // ── personal details ──

  it("opens a row in place, with the cursor in it and the right keyboard", async () => {
    renderPage();
    edit(/edit name/i);
    await waitFor(() => expect(nameField()).toHaveFocus());
    expect(nameField()).toHaveValue("Greta Croes");
    expect(nameField()).toHaveAttribute("autocomplete", "name");
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    edit(/edit whatsapp/i);
    expect(phoneField()).toHaveAttribute("type", "tel");
    expect(phoneField()).toHaveAttribute("autocomplete", "tel");
  });

  it("keeps Save inert until something actually changed", () => {
    renderPage();
    edit(/edit name/i);
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled();
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    expect(screen.getByRole("button", { name: /^save$/i })).toBeEnabled();
    // only spacing changed — the saved value would be the same
    fireEvent.change(nameField(), { target: { value: "Greta  Croes " } });
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled();
  });

  it("saves a tidied name, closes, shows what was stored and hands focus back", async () => {
    renderPage();
    edit(/edit name/i);
    fireEvent.change(nameField(), { target: { value: "Greta  de Croes " } });
    save();
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ full_name: "Greta de Croes" }));
    expect(await screen.findByText("Name saved.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /^name$/i })).toBeNull();
    expect(within(section(/personal details/i)).getByText("Greta de Croes")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /edit name/i })).toHaveFocus());
  });

  it("never says Saved when the save failed, and keeps what was typed", async () => {
    updateProfile.mockResolvedValue({ error: { message: "Failed to fetch" } });
    renderPage();
    edit(/edit name/i);
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    save();
    const line = await failLine();
    expect(line).toHaveTextContent(/your name wasn't saved/i);
    expect(line).toHaveTextContent(/no connection/i);
    expect(line).toHaveAttribute("role", "alert");
    expect(screen.queryByText("Name saved.")).toBeNull();
    expect(nameField()).toHaveValue("Greta C");
    expect(screen.getByRole("button", { name: /^save$/i })).toBeEnabled();
  });

  it("puts a refused name's reason under the name, and the cursor on it", () => {
    renderPage();
    edit(/edit name/i);
    fireEvent.change(nameField(), { target: { value: "G" } });
    save();
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(nameField()).toHaveAccessibleDescription(/what to call you/i);
    expect(nameField()).toHaveFocus();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("holds a half-typed number back, but accepts none at all", async () => {
    renderPage();
    edit(/edit whatsapp/i);
    fireEvent.change(phoneField(), { target: { value: "+297 12" } });
    save();
    expect(phoneField()).toHaveAttribute("aria-invalid", "true");
    expect(phoneField()).toHaveAccessibleDescription(/whole number/i);
    expect(phoneField()).toHaveFocus();
    expect(updateProfile).not.toHaveBeenCalled();

    fireEvent.change(phoneField(), { target: { value: "" } });
    expect(phoneField()).not.toHaveAttribute("aria-invalid");
    save();
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ phone: "" }));
  });

  it("opens one row at a time, so a half-typed change is never dropped", () => {
    renderPage();
    edit(/edit name/i);
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    expect(screen.getByRole("button", { name: /edit whatsapp/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.getByRole("button", { name: /edit whatsapp/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /edit name/i })).toHaveFocus();
  });

  it("keeps a half-typed edit when the session refreshes under it", () => {
    const { rerender } = renderPage();
    edit(/edit whatsapp/i);
    fireEvent.change(phoneField(), { target: { value: "+297 55" } });
    // a token refresh: the same account, as a new object
    current = { ...NAMED, user_metadata: { ...NAMED.user_metadata } };
    rerender(<MemoryRouter><Profile /></MemoryRouter>);
    expect(phoneField()).toHaveValue("+297 55");
  });

  it("starts again for a different account", () => {
    const { rerender } = renderPage();
    edit(/edit name/i);
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    current = { id: "u2", email: "ana@example.com", user_metadata: { full_name: "Ana Kock" } };
    rerender(<MemoryRouter><Profile /></MemoryRouter>);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(within(section(/personal details/i)).getByText("Ana Kock")).toBeInTheDocument();
  });

  it("leaves an account with no name honestly empty", () => {
    current = BARE;
    renderPage();
    const personal = section(/personal details/i);
    expect(within(personal).getAllByText("Not added")).toHaveLength(2);
    edit(/edit name/i);
    expect(nameField()).toHaveValue("");
  });

  // ── billing ──

  it("shows the billing name and email following the account until changed", () => {
    renderPage("billing");
    const billing = section(/billing details/i);
    expect(within(billing).getByText("Greta Croes")).toBeInTheDocument();
    expect(within(billing).getByText("Your profile name")).toBeInTheDocument();
    expect(within(billing).getByText("greta@example.com")).toBeInTheDocument();
    expect(within(billing).getByText("Your sign-in email")).toBeInTheDocument();
  });

  it("asks autofill for billing values, field by field", () => {
    renderPage("billing");
    edit(/edit billing name/i);
    expect(screen.getByRole("textbox", { name: /billing name/i })).toHaveAttribute("autocomplete", "billing name");
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    edit(/edit company/i);
    expect(screen.getByRole("textbox", { name: /company/i })).toHaveAttribute("autocomplete", "organization");
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    edit(/edit billing address/i);
    expect(screen.getByLabelText(/street and number/i)).toHaveAttribute("autocomplete", "billing street-address");
    expect(screen.getByLabelText(/town or city/i)).toHaveAttribute("autocomplete", "billing address-level2");
    expect(screen.getByLabelText(/postal code/i)).toHaveAttribute("autocomplete", "billing postal-code");
    expect(screen.getByLabelText(/^country$/i)).toHaveAttribute("autocomplete", "billing country");
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    edit(/edit billing email/i);
    expect(screen.getByRole("textbox", { name: /billing email/i })).toHaveAttribute("autocomplete", "email");
  });

  it("saves one billing detail as the whole billing object", async () => {
    current = BILLED;
    renderPage("billing");
    edit(/edit company/i);
    fireEvent.change(screen.getByRole("textbox", { name: /company/i }), { target: { value: "  Croes  Reizen BV " } });
    save();
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({
      billing: {
        name: "", company: "Croes Reizen BV", tax_id: "NL123456789B01", email: "accounts@croes.example",
        address: { line1: "Keizersgracht 1", city: "Amsterdam", postal_code: "1015 CJ", country: "NL" },
      },
    }));
    expect(await screen.findByText("Company saved.")).toBeInTheDocument();
    expect(within(section(/billing details/i)).getByText("Croes Reizen BV")).toBeInTheDocument();
  });

  it("stores the profile's own name as 'follow the profile', not a copy of it", async () => {
    renderPage("billing");
    edit(/edit billing name/i);
    const f = screen.getByRole("textbox", { name: /billing name/i });
    expect(f).toHaveValue("Greta Croes");
    fireEvent.change(f, { target: { value: "G. Croes" } });
    fireEvent.change(f, { target: { value: "Greta Croes " } });
    // back to the profile name: nothing to save
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled();
    fireEvent.change(f, { target: { value: "Margaretha Croes" } });
    save();
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({
      billing: { name: "Margaretha Croes", company: "", tax_id: "", email: "", address: null },
    }));
  });

  it("holds a tax ID to a length, not to one country's format", async () => {
    renderPage("billing");
    edit(/edit tax or vat id/i);
    const f = screen.getByRole("textbox", { name: /tax or vat id/i });
    fireEvent.change(f, { target: { value: "X".repeat(41) } });
    save();
    expect(f).toHaveAttribute("aria-invalid", "true");
    expect(f).toHaveAccessibleDescription(/shorter than 40/i);
    expect(updateProfile).not.toHaveBeenCalled();
    fireEvent.change(f, { target: { value: " 12-3456789 " } });
    save();
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({
      billing: { name: "", company: "", tax_id: "12-3456789", email: "", address: null },
    }));
  });

  it("asks for the street, city and country once any of the address is given — but never a postal code", async () => {
    renderPage("billing");
    edit(/edit billing address/i);
    fireEvent.change(screen.getByLabelText(/town or city/i), { target: { value: "Oranjestad" } });
    fireEvent.click(screen.getByRole("button", { name: /save address/i }));
    expect(screen.getByLabelText(/^country$/i)).toHaveAccessibleDescription(/choose the country/i);
    expect(screen.getByLabelText(/street and number/i)).toHaveAccessibleDescription(/street and number/i);
    expect(screen.getByLabelText(/postal code/i)).not.toHaveAttribute("aria-invalid");
    // the first refused field, in the order the form reads
    expect(screen.getByLabelText(/^country$/i)).toHaveFocus();
    expect(updateProfile).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^country$/i), { target: { value: "AW" } });
    fireEvent.change(screen.getByLabelText(/street and number/i), { target: { value: "L.G. Smith Blvd 82" } });
    fireEvent.click(screen.getByRole("button", { name: /save address/i }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({
      billing: {
        name: "", company: "", tax_id: "", email: "",
        address: { line1: "L.G. Smith Blvd 82", city: "Oranjestad", postal_code: "", country: "AW" },
      },
    }));
    const billing = section(/billing details/i);
    expect(await within(billing).findByText("L.G. Smith Blvd 82")).toBeInTheDocument();
    expect(within(billing).getByText("Aruba")).toBeInTheDocument();
  });

  it("removes an address in one step", async () => {
    current = BILLED;
    renderPage("billing");
    edit(/edit billing address/i);
    fireEvent.click(screen.getByRole("button", { name: /remove address/i }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({
      billing: expect.objectContaining({ address: null, company: "Croes Travel BV" }),
    }));
  });

  it("refuses a billing email that isn't one, and says why under it", () => {
    renderPage("billing");
    edit(/edit billing email/i);
    const f = screen.getByRole("textbox", { name: /billing email/i });
    fireEvent.change(f, { target: { value: "accounts@" } });
    save();
    expect(f).toHaveAttribute("aria-invalid", "true");
    expect(f).toHaveAccessibleDescription(/enter an email address/i);
    expect(f).toHaveFocus();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("says a billing save failed, and does not show it as saved", async () => {
    updateProfile.mockResolvedValue({ error: { status: 429, message: "rate limit" } });
    renderPage("billing");
    edit(/edit company/i);
    fireEvent.change(screen.getByRole("textbox", { name: /company/i }), { target: { value: "Croes BV" } });
    save();
    expect(await failLine()).toHaveTextContent(/company name wasn't saved.*too many attempts/i);
    expect(screen.queryByText("Company saved.")).toBeNull();
    expect(screen.getByRole("textbox", { name: /company/i })).toHaveValue("Croes BV");
  });

  // ── payments ──

  it("says how you pay without offering a card it cannot keep", () => {
    renderPage("payments");
    const pay = section(/payments/i);
    expect(within(pay).getByRole("heading", { level: 3, name: /how you pay/i })).toBeInTheDocument();
    // no key in tests, so the cash wording the booking flow uses
    expect(within(pay).getByText(/in cash, to your driver/i)).toBeInTheDocument();
    expect(within(pay).queryByRole("button", { name: /add (a )?card/i })).toBeNull();
    expect(within(pay).queryByText(/saved cards?/i)).toBeNull();
  });

  it("lists the rides that involved money, in the trips page's words", async () => {
    loadMyRides.mockResolvedValue({ ok: true, rides: RIDES, claimed: 0 });
    renderPage("payments");
    const list = await screen.findByRole("list", { name: /recent payments/i });
    const rows = within(list).getAllByRole("listitem");
    // newest first; the cash ride still ahead is not a payment
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/CB-CARDHELD.*US\$56.*Payment pending/),
      expect.stringMatching(/CB-CARDPAID.*US\$56.*Paid/),
      expect.stringMatching(/CB-CASH.*US\$56.*Not paid online/),
      expect.stringMatching(/CB-CANX.*US\$56.*Nothing to pay/),
    ]);
    expect(within(list).queryByText(/CB-AHEAD/)).toBeNull();
    // the airport by its short name
    expect(within(rows[0]).getByText(/queen beatrix airport/i)).toBeInTheDocument();
    // a trip not yet done opens in My trips; a completed one opens its receipt
    expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/trips?show=upcoming");
    expect(within(rows[3]).getByRole("link")).toHaveAttribute("href", "/trips?show=cancelled");
    expect(within(rows[1]).getByRole("button")).toHaveTextContent(/receipt/i);
    expect(within(rows[2]).getByRole("button")).toHaveTextContent(/summary/i);
    expect(screen.getByRole("link", { name: /view all in my trips/i })).toHaveAttribute("href", "/trips");
    expect(loadMyRides).toHaveBeenCalledWith("u1");
  });

  it("opens the receipt with the billing details on it", async () => {
    current = BILLED;
    loadMyRides.mockResolvedValue({ ok: true, rides: RIDES, claimed: 0 });
    renderPage("payments");
    const list = await screen.findByRole("list", { name: /recent payments/i });
    fireEvent.click(within(list).getByRole("button", { name: /CB-CARDPAID/ }));
    const dlg = await screen.findByRole("dialog", { name: /^receipt$/i });
    const billed = within(dlg).getByRole("region", { name: /billed to/i });
    expect(billed).toHaveTextContent("Greta Croes");
    expect(billed).toHaveTextContent("Croes Travel BV");
    expect(billed).toHaveTextContent("1015 CJ Amsterdam");
    expect(billed).toHaveTextContent("Netherlands");
    expect(billed).toHaveTextContent("Tax ID: NL123456789B01");
    expect(billed).toHaveTextContent("accounts@croes.example");
    expect(within(dlg).getByText("CB-CARDPAID")).toBeInTheDocument();
  });

  it("keeps at most five, and hands the rest to My trips", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ride(`p${i}`, -(i + 1), { status: "completed", payment_status: "paid" }));
    loadMyRides.mockResolvedValue({ ok: true, rides: many, claimed: 0 });
    renderPage("payments");
    const list = await screen.findByRole("list", { name: /recent payments/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByText("8 payments in all")).toBeInTheDocument();
  });

  it("says a failed load failed — never 'No payments yet' — and tries again", async () => {
    loadMyRides.mockResolvedValueOnce({ ok: false, error: "boom", claimed: 0 });
    renderPage("payments");
    expect(await screen.findByText(/couldn.t load your payments/i)).toBeInTheDocument();
    expect(screen.queryByText(/no payments yet/i)).toBeNull();
    loadMyRides.mockResolvedValueOnce({ ok: true, rides: RIDES, claimed: 0 });
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("list", { name: /recent payments/i })).toBeInTheDocument();
    expect(loadMyRides).toHaveBeenCalledTimes(2);
  });

  it("says when there is nothing yet, and offers the way to book", async () => {
    loadMyRides.mockResolvedValue({ ok: true, rides: [ride("ahead", 6)], claimed: 0 });
    renderPage("payments");
    expect(await screen.findByText(/no payments yet/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /book a transfer/i }));
    expect(startBooking).toHaveBeenCalled();
  });

  // ── security ──

  it("shows the email without offering to edit it, and says how it gets changed", () => {
    renderPage("security");
    const sec = section(/security/i);
    expect(within(sec).getByText("greta@example.com")).toBeInTheDocument();
    expect(within(sec).queryByRole("button", { name: /edit email/i })).toBeNull();
    expect(within(sec).getByRole("link", { name: /contact support/i })).toHaveAttribute("href", "/support");
  });

  it("opens the password fields only when asked, with the cursor in them", async () => {
    renderPage("security");
    expect(screen.queryByLabelText(/^new password$/i)).toBeNull();
    openPassword();
    await waitFor(() => expect(newPw()).toHaveFocus());
    expect(newPw()).toHaveAttribute("autocomplete", "new-password");
    expect(repeatPw()).toHaveAttribute("autocomplete", "new-password");
    expect(newPw()).toHaveAccessibleDescription(/at least 8 characters/i);
  });

  it("shows and hides both password fields together", () => {
    renderPage("security");
    openPassword();
    expect(newPw()).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(newPw()).toHaveAttribute("type", "text");
    expect(repeatPw()).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: /hide password/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("refuses a password under the minimum, under that field", () => {
    renderPage("security");
    openPassword();
    fireEvent.change(newPw(), { target: { value: "short" } });
    changePw();
    expect(newPw()).toHaveAttribute("aria-invalid", "true");
    expect(newPw()).toHaveAccessibleDescription(/use at least 8 characters/i);
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it("will not change a password to one that was typed twice differently", () => {
    renderPage("security");
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.change(repeatPw(), { target: { value: "longenough2" } });
    changePw();
    expect(repeatPw()).toHaveAttribute("aria-invalid", "true");
    expect(repeatPw()).toHaveAccessibleDescription(/don't match/i);
    expect(repeatPw()).toHaveFocus();
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it("closes the fields and says so once the change lands", async () => {
    renderPage("security");
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.change(repeatPw(), { target: { value: "longenough1" } });
    changePw();
    await waitFor(() => expect(updatePassword).toHaveBeenCalledWith("longenough1"));
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^new password$/i)).toBeNull();
    // the keyboard is back on the control that opened them
    await waitFor(() => expect(screen.getByRole("button", { name: /^change password$/i })).toHaveFocus());
  });

  it("keeps the fields open and says why when the change is refused", async () => {
    updatePassword.mockResolvedValue({
      error: { code: "same_password", message: "New password should be different from the old password." },
    });
    renderPage("security");
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.change(repeatPw(), { target: { value: "longenough1" } });
    changePw();
    const line = await failLine();
    expect(line).toHaveTextContent(/wasn't changed/i);
    // not authMessage's "at least 8 characters", which this used to read as
    expect(line).toHaveTextContent(/current password/i);
    expect(screen.queryByText("Password changed.")).toBeNull();
    expect(newPw()).toHaveValue("longenough1");
  });

  it("Cancel closes the fields and forgets what was typed", () => {
    renderPage("security");
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByLabelText(/^new password$/i)).toBeNull();
    openPassword();
    expect(newPw()).toHaveValue("");
  });

  it("signs out of every device only after asking, with focus on the way back", async () => {
    renderPage("security");
    edit(/sign out of all devices/i);
    await waitFor(() => expect(screen.getByRole("button", { name: /^cancel$/i })).toHaveFocus());
    expect(signOutEverywhere).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /sign out everywhere/i }));
    await waitFor(() => expect(signOutEverywhere).toHaveBeenCalledTimes(1));
    expect(signOut).not.toHaveBeenCalled();
  });

  it("says so when signing out everywhere did not happen", async () => {
    signOutEverywhere.mockResolvedValue({ error: { message: "Failed to fetch" } });
    renderPage("security");
    edit(/sign out of all devices/i);
    fireEvent.click(screen.getByRole("button", { name: /sign out everywhere/i }));
    expect(await failLine()).toHaveTextContent(/still signed in.*no connection/i);
  });

  // ── account ──

  it("leads on to trips and support, and signs out", () => {
    renderPage("account");
    const more = screen.getByRole("navigation", { name: /your account/i });
    expect(within(more).getByRole("link", { name: /my trips/i })).toHaveAttribute("href", "/trips");
    expect(within(more).getByRole("link", { name: /contact support/i })).toHaveAttribute("href", "/support");
    fireEvent.click(within(more).getByRole("button", { name: /^sign out$/i }));
    expect(signOut).toHaveBeenCalled();
  });

  it("asks support to delete the account rather than pretending to do it", () => {
    renderPage("account");
    const acct = section(/^account$/i);
    expect(within(acct).queryByRole("button", { name: /delete/i })).toBeNull();
    expect(within(acct).getByRole("link", { name: /ask to delete my account/i }))
      .toHaveAttribute("href", "/support?topic=other");
    expect(within(acct).getByText(/nothing is deleted from this page/i)).toBeInTheDocument();
  });

  // ── signed out, resolving ──

  it("is not readable signed out, and offers the way in", () => {
    current = null;
    renderPage();
    expect(screen.queryByRole("region", { name: /personal details/i })).toBeNull();
    expect(screen.getByText(/sign in to see your profile/i)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: /^sign in$/i }));
    expect(openAuth).toHaveBeenCalled();
    expect(loadMyRides).not.toHaveBeenCalled();
  });

  it("says nothing either way while the session is still resolving", () => {
    current = null;
    authLoading = true;
    renderPage();
    expect(screen.queryByText(/sign in to see your profile/i)).toBeNull();
    expect(screen.queryByRole("region", { name: /personal details/i })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/loading/i);
  });
});
