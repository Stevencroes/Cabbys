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

/** The topic select, which is the form's first question. */
function topicSelect() {
  return screen.getByRole("combobox", { name: /what.s it about/i }) as HTMLSelectElement;
}
function topicOptions() {
  return within(topicSelect()).getAllByRole("option").map((o) => o.textContent);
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
  // Somebody whose driver isn't there needs a person, not a form: WhatsApp
  // is the first way listed, and its line names that moment.
  it("lists WhatsApp first, for whoever is waiting right now", () => {
    renderAt();
    const ways = within(screen.getByRole("list", { name: /ways to reach us/i })).getAllByRole("link");
    expect(ways[0]).toHaveAccessibleName(/whatsapp.*waiting for your driver/i);
    expect(ways[0].getAttribute("href")).toMatch(/^https:\/\/wa\.me\//);
    expect(decodeURIComponent(ways[0].getAttribute("href")!)).toMatch(/waiting for my driver/i);
    expect(ways[0]).toHaveAttribute("target", "_blank");
  });

  it("asks what it is about first, and shows no fields until it knows", () => {
    renderAt();
    expect(topicSelect().value).toBe("");
    expect(screen.queryByLabelText(/your name/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /send message/i })).toBeNull();
  });

  it("reveals the fields once a topic is chosen", () => {
    renderAt();
    fireEvent.change(topicSelect(), { target: { value: "lost_item" } });
    expect(screen.getByLabelText(/what did you leave behind/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/your name/i)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /how should we reply/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send message/i })).toBeInTheDocument();
  });

  it("gives drivers their own topics, and words the WhatsApp line for them", () => {
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: /show driver topics/i }));
    expect(topicOptions()).toContain("My earnings");
    expect(topicOptions()).not.toContain("My driver isn't here, or is late");
    expect(screen.getByRole("link", { name: /whatsapp.*on a ride/i })).toBeInTheDocument();
  });
});

describe("/support as the contact page", () => {
  it("is titled for what the footer calls it, with one heading and no eyebrow", () => {
    renderAt();
    expect(document.title).toBe("Contact support · Cabby's");
    expect(screen.getByRole("heading", { level: 1, name: /how can we help/i })).toBeInTheDocument();
    expect(within(screen.getByRole("main")).queryByText(/^contact support$/i)).toBeNull();
  });

  // The ways to reach us come before the form in reading order — first on
  // a phone — and the form is the third way, in its own named region.
  it("lists the ways to reach us before the form", () => {
    renderAt();
    const ways = screen.getByRole("list", { name: /ways to reach us/i });
    const form = screen.getByRole("region", { name: /send a message/i });
    expect(ways.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(form).getByRole("combobox", { name: /what.s it about/i })).toBeInTheDocument();
  });

  it("states the email address as a way to reach us", () => {
    renderAt();
    const ways = screen.getByRole("list", { name: /ways to reach us/i });
    const mail = within(ways).getByRole("link", { name: new RegExp(SUPPORT_EMAIL.replace(/\./g, "\\.")) });
    expect(mail).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
  });

  // The FAQ's answers are not copied onto this page any more; one link
  // to the home page's section stands in for them.
  it("points a guest to the FAQ instead of repeating it", () => {
    renderAt();
    expect(within(screen.getByRole("main")).getByRole("link", { name: /^faq$/i })).toHaveAttribute("href", "/#faq");
    expect(screen.queryByRole("button", { name: /how do i pay/i })).toBeNull();
  });

  it("keeps the passenger FAQ away from a driver, on the portal's paper", () => {
    renderAt("/support?role=driver");
    expect(screen.getByRole("link", { name: /whatsapp.*on a ride/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^faq$/i })).toBeNull();
    expect(topicOptions()).toContain("My earnings");
    expect(screen.getByRole("link", { name: /back to the portal/i })).toHaveAttribute("href", "/drive");
    // the email is for drivers too
    expect(screen.getByRole("link", { name: new RegExp(SUPPORT_EMAIL.replace(/\./g, "\\.")) })).toBeInTheDocument();
  });

  it("drops the FAQ link when a guest switches to driver topics", () => {
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: /show driver topics/i }));
    expect(within(screen.getByRole("main")).queryByRole("link", { name: /^faq$/i })).toBeNull();
  });

  // A driver has no confirmation email and no My trips; the reference
  // field does not send them looking for either.
  it("tells only a guest where the booking reference is", () => {
    renderAt("/support?topic=complaint");
    expect(screen.getByText(/in your confirmation email and in my trips/i)).toBeInTheDocument();
    renderAt("/support?role=driver&topic=driver_ride");
    expect(screen.getAllByText(/in your confirmation email/i)).toHaveLength(1);
  });
});

describe("arriving from a trip", () => {
  it("starts on the topic with the booking already named", () => {
    renderAt("/support?ref=CB-7KM4Q&topic=lost_item");
    expect(topicSelect().value).toBe("lost_item");
    expect(topicSelect().selectedOptions[0].textContent).toBe("I left something in a car");
    expect(screen.getByLabelText(/booking reference/i)).toHaveValue("CB-7KM4Q");
    expect(screen.getByText("CB-7KM4Q", { selector: "b" })).toBeInTheDocument();
  });

  it("fills the reply fields from a signed-in account", () => {
    account = NAMED;
    renderAt("/support?topic=complaint");
    expect(screen.getByLabelText(/your name/i)).toHaveValue("Greta Croes");
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("greta@example.com");
    expect(screen.getByLabelText(/whatsapp \/ phone/i)).toHaveValue("+2971234567");
    expect(screen.getByText(/from your account/i)).toBeInTheDocument();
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
    expect(screen.getByText(/we.ll reply to marta@example.com/i)).toBeInTheDocument();
    // the receipt brings its own heading; the form's would contradict it
    expect(screen.queryByRole("heading", { name: /send a message/i })).toBeNull();
    // and it stands where the form was, beside the ways to reach us
    expect(screen.getByRole("list", { name: /ways to reach us/i })).toBeInTheDocument();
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
