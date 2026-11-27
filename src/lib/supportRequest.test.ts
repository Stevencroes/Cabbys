import { describe, it, expect, vi, beforeEach } from "vitest";
// The schema itself, as text: the vocabulary below is checked against
// the file the owner runs, not against a copy of it.
import SQL from "../../docs/support-schema.sql?raw";

let rpcAnswer: { data: unknown; error: { code?: string; message?: string } | null };
const rpc = vi.fn((..._a: unknown[]) => Promise.resolve(rpcAnswer));
// A direct insert would step round every check and limit the function
// applies, so any call to .from() here is a failure of the design.
const from = vi.fn();
vi.mock("./supabase", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (...a: unknown[]) => from(...a),
  },
}));

import {
  SUPPORT_TOPICS, SUPPORT_STATUSES, buildSubmitArgs, isNotInstalled, messageLength, readSupportQuery,
  submitSupportRequest, supportHref, topicLabel, topicSpec, topicsFor, validateSupport, type SupportDraft,
} from "./supportRequest";

const DRAFT: SupportDraft = {
  role: "guest",
  topic: "lost_item",
  name: "  Marta   Vos ",
  email: "marta@example.com",
  phone: "",
  bookingRef: "cb 7km4q",
  message: "Left a black backpack on the back seat.",
};

beforeEach(() => {
  rpc.mockClear();
  from.mockClear();
  rpcAnswer = { data: { ok: true, ref: "SR-ABCDE", duplicate: false }, error: null };
});

describe("the vocabulary, against the database", () => {
  // A topic offered here and refused by the check constraint is a control
  // the database will refuse — the one thing this codebase never shows.
  it("offers exactly the topics, roles and statuses the SQL allows", () => {
    const topicCheck = /support_requests_topic_check\s+check \(topic in \(([\s\S]*?)\)\);/.exec(SQL)?.[1] ?? "";
    const inSql = [...topicCheck.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(inSql.sort()).toEqual([...SUPPORT_TOPICS].sort());
    for (const s of SUPPORT_STATUSES) expect(SQL).toContain(`'${s}'`);
    expect(SQL).toMatch(/role in \('guest', 'driver'\)/);
  });

  it("offers each role only the pairs submit_support_request accepts", () => {
    const pair = (role: string) =>
      [...(new RegExp(`v_role = '${role}'\\s+and v_topic in \\(([^)]*)\\)`).exec(SQL)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)]
        .map((m) => m[1]).sort();
    expect([...topicsFor("guest")].sort()).toEqual(pair("guest"));
    expect([...topicsFor("driver")].sort()).toEqual(pair("driver"));
  });

  it("gives a driver their own list and never a guest's no-show topic", () => {
    expect(topicsFor("driver")).not.toContain("no_show");
    expect(topicSpec("driver", "no_show")).toBeNull();
    expect(topicSpec("driver", "website")?.label).toMatch(/driver app/i);
    expect(topicLabel("website", "guest")).toMatch(/website/i);
  });
});

describe("what is wrong with a draft", () => {
  it("passes a complete one", () => {
    expect(validateSupport(DRAFT)).toEqual({});
  });

  it("asks for a topic before anything else", () => {
    expect(validateSupport({ ...DRAFT, topic: null }).topic).toMatch(/choose what this is about/i);
  });

  it("needs one way to reply, and says so once for the pair", () => {
    const e = validateSupport({ ...DRAFT, email: "", phone: "" });
    expect(e.contact).toMatch(/email or a WhatsApp number/i);
    expect(e.email).toBeUndefined();
    expect(validateSupport({ ...DRAFT, email: "", phone: "+297 560 1234" })).toEqual({});
  });

  it("names a half-typed address or number under its own field", () => {
    expect(validateSupport({ ...DRAFT, email: "marta@" }).email).toBeDefined();
    expect(validateSupport({ ...DRAFT, phone: "123" }).phone).toBeDefined();
  });

  // Read off a confirmation email in an arrivals hall, the hyphen is the
  // first thing to go. It is still the same booking.
  it("accepts a reference typed the way people type them, and refuses a look-alike", () => {
    for (const ref of ["CB-7KM4Q", "cb7km4q", "CB 7KM4Q", "7km4q", ""]) {
      expect(validateSupport({ ...DRAFT, bookingRef: ref }).booking_ref).toBeUndefined();
    }
    // O and 0 are not in the alphabet; guessing which was meant would
    // point at somebody else's booking
    expect(validateSupport({ ...DRAFT, bookingRef: "CB-7KM40" }).booking_ref).toMatch(/CB-7KM4Q/);
  });

  it("ignores the reference on a topic that does not ask for one", () => {
    expect(validateSupport({ ...DRAFT, topic: "website", bookingRef: "nonsense" })).toEqual({});
    expect(buildSubmitArgs({ ...DRAFT, topic: "website" }).p_booking_ref).toBeNull();
  });

  it("wants a sentence, and counts characters the way Postgres does", () => {
    expect(validateSupport({ ...DRAFT, message: "help" }).message).toMatch(/a little more/i);
    // five emoji are ten UTF-16 units and five characters to char_length
    expect(messageLength("😀😀😀😀😀")).toBe(5);
    expect(validateSupport({ ...DRAFT, message: "x".repeat(4001) }).message).toMatch(/4,000/);
  });
});

describe("the call", () => {
  it("sends tidied fields, blanks as nulls, through the function and never the table", async () => {
    await submitSupportRequest({ ...DRAFT, phone: "00 297 560-1234" });
    expect(rpc).toHaveBeenCalledWith("submit_support_request", {
      p_role: "guest",
      p_topic: "lost_item",
      p_name: "Marta Vos",
      p_email: "marta@example.com",
      p_phone: "+2975601234",
      p_booking_ref: "CB-7KM4Q",
      p_message: "Left a black backpack on the back seat.",
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("is a success only with a reference to quote", async () => {
    expect(await submitSupportRequest(DRAFT)).toEqual({ ok: true, ref: "SR-ABCDE", duplicate: false });
    rpcAnswer = { data: { ok: true }, error: null };
    const r = await submitSupportRequest(DRAFT);
    expect(r.ok).toBe(false);
  });

  it("puts a database refusal under the field it is about", async () => {
    rpcAnswer = { data: { ok: false, error: "bad_email", field: "email" }, error: null };
    const r = await submitSupportRequest(DRAFT);
    expect(r).toMatchObject({ ok: false, kind: "invalid", field: "email" });
  });

  // "Not installed" is the owner's to fix in the SQL editor; it must not
  // read as the guest's connection, and it must not crash the page.
  it("tells a missing function apart from a dead connection", async () => {
    rpcAnswer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.submit_support_request(...) in the schema cache" } };
    expect(await submitSupportRequest(DRAFT)).toMatchObject({ ok: false, kind: "not_installed" });
    rpcAnswer = { data: null, error: { message: "TypeError: Failed to fetch" } };
    expect(await submitSupportRequest(DRAFT)).toMatchObject({ ok: false, kind: "network" });
    rpc.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
    expect(await submitSupportRequest(DRAFT)).toMatchObject({ ok: false, kind: "network" });
  });

  it("words the two limits differently, because one means the earlier ones arrived", async () => {
    rpcAnswer = { data: { ok: false, error: "rate_limited" }, error: null };
    const mine = await submitSupportRequest(DRAFT);
    rpcAnswer = { data: { ok: false, error: "busy" }, error: null };
    const all = await submitSupportRequest(DRAFT);
    expect(mine.ok === false && mine.message).toMatch(/earlier ones arrived/i);
    expect(all.ok === false && all.message).toMatch(/paused/i);
  });

  it("recognises every way Postgres and PostgREST say the thing isn't there", () => {
    expect(isNotInstalled({ code: "42883" })).toBe(true);
    expect(isNotInstalled({ code: "42P01" })).toBe(true);
    expect(isNotInstalled({ message: "permission denied for table support_requests" })).toBe(false);
  });
});

describe("links in", () => {
  it("carries the booking and the topic, and drops a reference the form would refuse", () => {
    expect(supportHref({ ref: "CB-7KM4Q", topic: "complaint" })).toBe("/support?topic=complaint&ref=CB-7KM4Q");
    expect(supportHref({ ref: "CB-1234" })).toBe("/support");
    expect(supportHref({ role: "driver" })).toBe("/support?role=driver");
  });

  it("reads them back, ignoring a topic the role is not offered", () => {
    expect(readSupportQuery("?ref=cb7km4q&topic=no_show")).toEqual({ role: "guest", topic: "no_show", ref: "CB-7KM4Q" });
    expect(readSupportQuery("?role=driver&topic=no_show")).toEqual({ role: "driver", topic: undefined, ref: undefined });
  });
});
