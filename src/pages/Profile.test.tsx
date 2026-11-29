import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";

const updateProfile = vi.fn();
const updatePassword = vi.fn();
const signOut = vi.fn();
const openAuth = vi.fn();

// One object per render, or the effect keyed on `account` re-fires forever.
const NAMED = { id: "u1", email: "greta@example.com", user_metadata: { full_name: "Greta Croes", phone: "+2971234567" } };
const BARE = { id: "u1", email: "greta@example.com", user_metadata: {} };

let current: Record<string, unknown> | null = NAMED;
let authLoading = false;

vi.mock("../booking/useAuth", async () => {
  const actual = await vi.importActual<typeof import("../booking/useAuth")>("../booking/useAuth");
  return {
    ...actual,
    useAuth: () => ({
      account: current, user: current, loading: authLoading,
      updateProfile, updatePassword, signOut,
    }),
  };
});

vi.mock("../components/auth/AuthModal", async () => {
  const actual = await vi.importActual<typeof import("../components/auth/AuthModal")>("../components/auth/AuthModal");
  return { ...actual, useAuthModal: () => ({ openAuth }) };
});

import Profile from "./Profile";

const renderPage = () => render(<MemoryRouter><Profile /></MemoryRouter>);
const nameField = () => screen.getByLabelText(/^name$/i);
const phoneField = () => screen.getByLabelText(/whatsapp/i);
const saveButton = () => screen.getByRole("button", { name: /save details/i });
const openPassword = () => fireEvent.click(screen.getByRole("button", { name: /^change$/i }));
const newPw = () => screen.getByLabelText(/^new password$/i);
const repeatPw = () => screen.getByLabelText(/repeat new password/i);
const changePw = () => fireEvent.click(screen.getByRole("button", { name: /change password/i }));

describe("Profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    current = NAMED;
    authLoading = false;
    updateProfile.mockResolvedValue({ error: null });
    updatePassword.mockResolvedValue({ error: null });
  });

  it("shows what the account already knows", () => {
    renderPage();
    expect(nameField()).toHaveValue("Greta Croes");
    expect(phoneField()).toHaveValue("+2971234567");
    expect(screen.getByRole("heading", { level: 1, name: /your profile/i })).toBeInTheDocument();
    expect(screen.getByText("greta@example.com")).toBeInTheDocument();
  });

  it("asks for the keyboard and autofill each field needs", () => {
    renderPage();
    expect(nameField()).toHaveAttribute("autocomplete", "name");
    expect(phoneField()).toHaveAttribute("type", "tel");
    expect(phoneField()).toHaveAttribute("autocomplete", "tel");
    openPassword();
    expect(newPw()).toHaveAttribute("autocomplete", "new-password");
    expect(repeatPw()).toHaveAttribute("autocomplete", "new-password");
  });

  it("keeps Save inert until something actually changed", () => {
    renderPage();
    expect(saveButton()).toBeDisabled();

    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    expect(saveButton()).toBeEnabled();

    // only spacing changed — the saved value would be the same
    fireEvent.change(nameField(), { target: { value: "Greta  Croes " } });
    expect(saveButton()).toBeDisabled();
  });

  it("saves a name and a number together, and only then says so", async () => {
    renderPage();
    fireEvent.change(nameField(), { target: { value: "Greta  de Croes " } });
    fireEvent.change(phoneField(), { target: { value: "+297 123 45 68" } });
    expect(screen.queryByText(/^\s*saved$/i)).toBeNull();
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ full_name: "Greta de Croes", phone: "+2971234568" }),
    );
    expect(await screen.findByText(/^\s*saved$/i)).toBeInTheDocument();
    // the fields now show what was stored, not the stray spaces typed
    expect(nameField()).toHaveValue("Greta de Croes");
    expect(phoneField()).toHaveValue("+2971234568");
  });

  it("never says Saved when the save failed", async () => {
    updateProfile.mockResolvedValue({ error: { message: "Failed to fetch" } });
    renderPage();
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    fireEvent.click(saveButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/weren't saved/i);
    expect(alert).toHaveTextContent(/no connection/i);
    expect(screen.queryByText(/^\s*saved$/i)).toBeNull();
    // still there to try again
    expect(saveButton()).toBeEnabled();
  });

  it("puts a refused name's reason under the name, and the cursor on it", () => {
    renderPage();
    fireEvent.change(nameField(), { target: { value: "G" } });
    fireEvent.click(saveButton());
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(nameField()).toHaveAccessibleDescription(/what to call you/i);
    expect(nameField()).toHaveFocus();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("holds a half-typed number back, but accepts none at all", async () => {
    renderPage();
    fireEvent.change(phoneField(), { target: { value: "+297 12" } });
    fireEvent.click(saveButton());
    expect(phoneField()).toHaveAttribute("aria-invalid", "true");
    expect(phoneField()).toHaveAccessibleDescription(/whole number/i);
    expect(phoneField()).toHaveFocus();
    expect(updateProfile).not.toHaveBeenCalled();

    fireEvent.change(phoneField(), { target: { value: "" } });
    expect(phoneField()).not.toHaveAttribute("aria-invalid");
    fireEvent.click(saveButton());
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ full_name: "Greta Croes", phone: "" }));
  });

  it("keeps a half-typed edit when the session refreshes under it", () => {
    const { rerender } = renderPage();
    fireEvent.change(phoneField(), { target: { value: "+297 55" } });
    // a token refresh: the same account, as a new object
    current = { ...NAMED, user_metadata: { ...NAMED.user_metadata } };
    rerender(<MemoryRouter><Profile /></MemoryRouter>);
    expect(phoneField()).toHaveValue("+297 55");
    expect(nameField()).toHaveValue("Greta Croes");
  });

  it("starts again for a different account", () => {
    const { rerender } = renderPage();
    fireEvent.change(nameField(), { target: { value: "Greta C" } });
    current = { id: "u2", email: "ana@example.com", user_metadata: { full_name: "Ana Kock" } };
    rerender(<MemoryRouter><Profile /></MemoryRouter>);
    expect(nameField()).toHaveValue("Ana Kock");
    expect(phoneField()).toHaveValue("");
  });

  it("shows the email without offering to edit it", () => {
    renderPage();
    expect(screen.queryByRole("textbox", { name: /email/i })).toBeNull();
    // and says how it does get changed, beside it
    const row = screen.getByText("greta@example.com").closest("dd")!;
    expect(within(row).getByRole("link", { name: /contact support/i })).toHaveAttribute("href", "/support");
  });

  it("opens the password fields only when asked, with the cursor in them", async () => {
    renderPage();
    expect(screen.queryByLabelText(/^new password$/i)).toBeNull();
    openPassword();
    await waitFor(() => expect(newPw()).toHaveFocus());
    expect(newPw()).toHaveAccessibleDescription(/at least 8 characters/i);
  });

  it("shows and hides both password fields together", () => {
    renderPage();
    openPassword();
    expect(newPw()).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(newPw()).toHaveAttribute("type", "text");
    expect(repeatPw()).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: /hide password/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("refuses a password under the minimum, under that field", () => {
    renderPage();
    openPassword();
    fireEvent.change(newPw(), { target: { value: "short" } });
    changePw();
    expect(newPw()).toHaveAttribute("aria-invalid", "true");
    expect(newPw()).toHaveAccessibleDescription(/use at least 8 characters/i);
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it("will not change a password to one that was typed twice differently", () => {
    renderPage();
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
    renderPage();
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.change(repeatPw(), { target: { value: "longenough1" } });
    changePw();

    await waitFor(() => expect(updatePassword).toHaveBeenCalledWith("longenough1"));
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^new password$/i)).toBeNull();
    // the keyboard is back on the control that opened them
    await waitFor(() => expect(screen.getByRole("button", { name: /^change$/i })).toHaveFocus());
  });

  it("keeps the fields open and says why when the change is refused", async () => {
    updatePassword.mockResolvedValue({
      error: { code: "same_password", message: "New password should be different from the old password." },
    });
    renderPage();
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.change(repeatPw(), { target: { value: "longenough1" } });
    changePw();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/wasn't changed/i);
    // not authMessage's "at least 8 characters", which this used to read as
    expect(alert).toHaveTextContent(/current password/i);
    expect(screen.queryByText("Password changed.")).toBeNull();
    expect(newPw()).toHaveValue("longenough1");
  });

  it("Cancel closes the fields and forgets what was typed", () => {
    renderPage();
    openPassword();
    fireEvent.change(newPw(), { target: { value: "longenough1" } });
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByLabelText(/^new password$/i)).toBeNull();
    openPassword();
    expect(newPw()).toHaveValue("");
  });

  it("leads on to trips and support, and signs out", () => {
    renderPage();
    const more = screen.getByRole("navigation", { name: /your account/i });
    expect(within(more).getByRole("link", { name: /my trips/i })).toHaveAttribute("href", "/trips");
    expect(within(more).getByRole("link", { name: /contact support/i })).toHaveAttribute("href", "/support");
    fireEvent.click(within(more).getByRole("button", { name: /sign out/i }));
    expect(signOut).toHaveBeenCalled();
  });

  it("leaves an account with no name honestly empty", () => {
    current = BARE;
    renderPage();
    expect(nameField()).toHaveValue("");
    expect(phoneField()).toHaveValue("");
    expect(screen.getByText("greta@example.com")).toBeInTheDocument();
  });

  it("is not readable signed out, and offers the way in", () => {
    current = null;
    renderPage();
    expect(screen.queryByLabelText(/^name$/i)).toBeNull();
    expect(screen.getByText(/sign in to see your profile/i)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: /^sign in$/i }));
    expect(openAuth).toHaveBeenCalled();
  });

  it("says nothing either way while the session is still resolving", () => {
    current = null;
    authLoading = true;
    renderPage();
    expect(screen.queryByText(/sign in to see your profile/i)).toBeNull();
    expect(screen.queryByLabelText(/^name$/i)).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/loading/i);
  });
});
