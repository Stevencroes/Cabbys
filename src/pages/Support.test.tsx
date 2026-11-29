import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";

let account: Record<string, unknown> | null = null;
vi.mock("../booking/useAuth", () => ({
  useAuth: () => ({ account, user: account, loading: false }),
}));

// A configured island number, as production has: the fast lane is the
// whole point of the page's first screen.
vi.mock("../lib/whatsapp", () => ({
  whatsappEnabled: true,
  whatsappLink: (text: string) => `https://wa.me/2975550000?text=${encodeURIComponent(text)}`,
}));

let rpcAnswer: { data: unknown; error: { code?: string; message?: string } | null };
const rpc = vi.fn((..._a: unknown[]) => Promise.resolve(rpcAnswer));
vi.mock("../lib/supabase", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a) },
}));

import Support from "./Support";
import { FAQ_ITEMS } from "../lib/faq";
import { LEGAL } from "../lib/legal";
import { SUPPORT_EMAIL } from "../lib/support";
import { BookingProvider } from "../booking/BookingContext";

const NAMED = { id: "u1", email: "greta@example.com", user_metadata: { full_name: "Greta Croes", phone: "+2971234567" } };

function renderAt(path = "/support") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <BookingProvider><Support /></BookingProvider>
    </MemoryRouter>,
  );
}

function fillAndSend() {
  fireEvent.change(screen.getByLabelText(/what did you leave behind/i), { target: { value: "A black backpack, back seat." } });
  fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Marta Vos" } });
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: "marta@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
}

beforeEach(() => {
  account = null;
  rpc.mockClear();
  rpcAnswer = { data: { ok: true, ref: "SR-7KM4Q", duplicate: false }, error: null };
});

describe("/support, before anything is typed", () => {
  // Somebody whose driver isn't there needs a person, not a form.
  it("leads with WhatsApp for whoever is waiting right now, and says not to use the form", () => {
    renderAt();
    const lane = screen.getByRole("complementary", { name: /waiting for your driver right now/i });
    expect(within(lane).getByText(/don't use the form/i)).toBeInTheDocument();
    expect(within(lane).getByRole("link", { name: /whatsapp us/i }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\//);
  });

  it("asks what it is about first, and shows no fields until it knows", () => {
    renderAt();
    expect(screen.getByRole("group", { name: /what's it about/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/your name/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /send message/i })).toBeNull();
  });

  it("gives drivers their own topics", () => {
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: /show driver topics/i }));
    expect(screen.getByRole("radio", { name: /my earnings/i })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /my driver isn't here/i })).toBeNull();
    expect(screen.getByRole("complementary", { name: /on a ride right now/i })).toBeInTheDocument();
  });
});

describe("/support as the contact hub", () => {
  it("is titled for what the nav and footer call it", () => {
    renderAt();
    expect(document.title).toBe("Contact support · Cabby's");
    expect(screen.getByRole("heading", { level: 1, name: /how can we help/i })).toBeInTheDocument();
  });

  // The fast lane comes first in reading order — first on a phone — and
  // somebody who is not in a hurry gets to the form in one tap from it.
  it("puts the fast lane first and links it straight to the form", () => {
    renderAt();
    const main = screen.getByRole("main");
    const lane = screen.getByRole("complementary", { name: /waiting for your driver/i });
    const answers = screen.getByRole("region", { name: /quick answers/i });
    const write = screen.getByRole("region", { name: /write to us/i });
    expect(lane.compareDocumentPosition(answers) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(answers.compareDocumentPosition(write) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(lane).getByRole("link", { name: /write to us/i })).toHaveAttribute("href", "#sp-write");
    expect(write.id).toBe("sp-write");
    expect(within(main).getByRole("group", { name: /what's it about/i })).toBeInTheDocument();
  });

  it("answers the common questions inline, in the FAQ's own words, closed until asked", () => {
    renderAt();
    const answers = screen.getByRole("region", { name: /quick answers/i });
    for (const item of FAQ_ITEMS) {
      const q = within(answers).getByRole("button", { name: item.q });
      expect(q).toHaveAttribute("aria-expanded", "false");
      expect(within(answers).getByText(item.a)).toBeInTheDocument();
    }
    // where-is-my-driver leads: that is who opens this page
    expect(within(answers).getAllByRole("button")[0]).toHaveAccessibleName(/how do i find my driver/i);
  });

  it("opens one answer at a time, by keyboard as well as by tap", () => {
    renderAt();
    const answers = screen.getByRole("region", { name: /quick answers/i });
    const pay = within(answers).getByRole("button", { name: /how do i pay/i });
    const cancel = within(answers).getByRole("button", { name: /can i cancel/i });
    pay.focus();
    fireEvent.click(pay); // a native <button>: Enter and Space arrive as click
    expect(pay).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(pay.getAttribute("aria-controls")!)).toHaveAttribute("aria-hidden", "false");
    fireEvent.click(cancel);
    expect(cancel).toHaveAttribute("aria-expanded", "true");
    expect(pay).toHaveAttribute("aria-expanded", "false");
  });

  it("sends a signed-in guest to My trips, and keeps a closed answer's link out of the Tab order", () => {
    account = NAMED;
    renderAt();
    const book = screen.getByRole("region", { name: /find your booking/i });
    expect(within(book).getByRole("link", { name: /my trips/i })).toHaveAttribute("href", "/trips");
    const answers = screen.getByRole("region", { name: /quick answers/i });
    const trips = within(answers).getByText(/open my trips/i);
    expect(trips).toHaveAttribute("tabindex", "-1");
    fireEvent.click(within(answers).getByRole("button", { name: /can i cancel/i }));
    expect(trips).not.toHaveAttribute("tabindex");
  });

  it("tells a signed-out guest where the reference is, and offers sign-in rather than a My trips that is empty", () => {
    renderAt();
    const book = screen.getByRole("region", { name: /find your booking/i });
    expect(within(book).getByText(/confirmation email/i)).toBeInTheDocument();
    expect(within(book).getByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(within(book).queryByRole("link", { name: /my trips/i })).toBeNull();
  });

  // The policy page is approval-gated; a link promising it must not land
  // on "being finalised".
  it("links the cancellation policy only once it is published", () => {
    account = NAMED;
    renderAt();
    const answers = screen.getByRole("region", { name: /quick answers/i });
    const policy = within(answers).queryByText(/read the cancellation policy/i);
    expect(!!policy).toBe(LEGAL.cancellation.published);
  });

  it("states the email address and where Cabby's is, as facts", () => {
    renderAt();
    const reach = screen.getByRole("region", { name: /other ways to reach us/i });
    expect(within(reach).getByRole("link", { name: SUPPORT_EMAIL })).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
    expect(within(reach).getByText("Oranjestad, Aruba")).toBeInTheDocument();
  });

  it("keeps the passenger answers away from a driver", () => {
    renderAt("/support?role=driver");
    expect(screen.getByRole("complementary", { name: /on a ride right now/i })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /quick answers/i })).toBeNull();
    expect(screen.queryByRole("region", { name: /find your booking/i })).toBeNull();
    expect(screen.getByRole("radio", { name: /my earnings/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to the portal/i })).toHaveAttribute("href", "/drive");
    // the facts are for drivers too
    expect(screen.getByRole("region", { name: /other ways to reach us/i })).toBeInTheDocument();
  });

  it("drops the passenger answers when a guest switches to driver topics", () => {
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: /show driver topics/i }));
    expect(screen.queryByRole("region", { name: /quick answers/i })).toBeNull();
  });
});

describe("arriving from a trip", () => {
  it("starts on the topic with the booking already named", () => {
    renderAt("/support?ref=CB-7KM4Q&topic=lost_item");
    expect(screen.getByRole("radio", { name: /left something in a car/i })).toBeChecked();
    expect(screen.getByLabelText(/booking reference/i)).toHaveValue("CB-7KM4Q");
    expect(screen.getByText("CB-7KM4Q", { selector: "b" })).toBeInTheDocument();
  });

  it("fills the reply fields from a signed-in account", () => {
    account = NAMED;
    renderAt("/support?topic=complaint");
    expect(screen.getByLabelText(/your name/i)).toHaveValue("Greta Croes");
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("greta@example.com");
    expect(screen.getByLabelText(/whatsapp \/ phone/i)).toHaveValue("+2971234567");
    expect(screen.getByText(/filled in from your account/i)).toBeInTheDocument();
  });

  it("puts the WhatsApp way out in front of a no-show report", () => {
    renderAt("/support?topic=no_show&ref=CB-7KM4Q");
    expect(screen.getByRole("link", { name: /whatsapp us instead/i }).getAttribute("href")).toContain(encodeURIComponent("CB-7KM4Q"));
  });
});

describe("sending", () => {
  it("checks before it sends, and puts focus on the first thing wrong", () => {
    renderAt("/support?topic=lost_item");
    fireEvent.click(screen.getByRole("button", { name: /send message/i }));
    expect(rpc).not.toHaveBeenCalled();
    const box = screen.getByLabelText(/what did you leave behind/i);
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Give us an email or a WhatsApp number, so we can reply.")).toBeInTheDocument();
  });

  it("shows a receipt with the reference only when the database returned one", async () => {
    renderAt("/support?topic=lost_item");
    fillAndSend();
    const heading = await screen.findByRole("heading", { name: /thanks, marta/i });
    expect(heading).toHaveFocus();
    expect(screen.getByText("SR-7KM4Q")).toBeInTheDocument();
    expect(screen.getByText(/replies to marta@example.com/i)).toBeInTheDocument();
    // the fast lane only repeated what the receipt now says
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByRole("region", { name: /quick answers/i })).toBeNull();
    expect(rpc).toHaveBeenCalledWith("submit_support_request", expect.objectContaining({ p_topic: "lost_item" }));
  });

  // The rule the whole page is built around: a failed insert is never a
  // success screen, and the guest's words are not thrown away.
  it("says a failure is a failure, and hands over their words to send another way", async () => {
    rpcAnswer = { data: null, error: { message: "TypeError: Failed to fetch" } };
    renderAt("/support?topic=lost_item");
    fillAndSend();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Your message wasn't sent.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /we have it/i })).toBeNull();
    const wa = within(alert).getByRole("link", { name: /send it on whatsapp/i });
    expect(decodeURIComponent(wa.getAttribute("href")!)).toContain("A black backpack, back seat.");
    const mail = within(alert).getByRole("link", { name: /send it by email/i });
    expect(decodeURIComponent(mail.getAttribute("href")!)).toContain("A black backpack, back seat.");
    expect(alert).toHaveFocus();
    // a dead connection is worth another go
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("treats a missing table as a clear error, not a crash and not a retry loop", async () => {
    rpcAnswer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.submit_support_request" } };
    renderAt("/support?topic=lost_item");
    fillAndSend();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/isn't switched on yet/i)).toBeInTheDocument();
    // sending again cannot change that answer, so it is not offered
    expect(screen.queryByRole("button", { name: /try again|send message/i })).toBeNull();
  });

  it("puts a refusal from the database under the field it is about", async () => {
    rpcAnswer = { data: { ok: false, error: "bad_email", field: "email" }, error: null };
    renderAt("/support?topic=lost_item");
    fillAndSend();
    await waitFor(() => expect(screen.getByLabelText(/^email$/i)).toHaveFocus());
    expect(screen.getByLabelText(/^email$/i)).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("heading", { name: /we have it/i })).toBeNull();
  });

  it("sends nothing twice from a double tap", async () => {
    let finish: (v: typeof rpcAnswer) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    renderAt("/support?topic=lost_item");
    fillAndSend();
    fireEvent.click(screen.getByRole("button", { name: /sending/i }));
    expect(rpc).toHaveBeenCalledTimes(1);
    finish({ data: { ok: true, ref: "SR-7KM4Q" }, error: null });
    await screen.findByRole("heading", { name: /we have it/i });
  });
});
