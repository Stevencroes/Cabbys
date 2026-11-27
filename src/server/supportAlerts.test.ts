// Tests for api/support-alerts.ts. Under src/ because every file in api/
// is deployed as an endpoint, a test file included.
import { describe, it, expect, vi } from "vitest";
import handler, {
  TOPIC_LABELS, buildSupportEmail, runSupportAlerts, topicName, type ClaimedRequest, type Deps,
} from "../../api/support-alerts";
import { SUPPORT_TOPICS, topicLabel } from "../lib/supportRequest";

function req(over: Partial<ClaimedRequest> = {}): ClaimedRequest {
  return {
    id: "6c1f0000-1111-2222-3333-444455556666",
    ref: "SR-7KM4Q",
    created_at: "2026-10-03T18:04:00.000Z",
    role: "guest",
    name: "Marta Vos",
    email: "marta@example.com",
    phone: "+31612345678",
    topic: "lost_item",
    booking_ref: "CB-7KM4Q",
    ride_id: "5f0c2a4e-1111-2222-3333-444455556666",
    message: "Left a black backpack.\nBack seat, left side.",
    user_agent: null,
    signed_in: false,
    attempts: 1,
    ...over,
  };
}

describe("the copy it keeps of the site's words", () => {
  // api/ cannot import from src/, so the names are copied — and a copy is
  // only safe while something holds it equal.
  it("names every topic exactly as the site does, for both roles", () => {
    expect(Object.keys(TOPIC_LABELS).sort()).toEqual([...SUPPORT_TOPICS].sort());
    for (const t of SUPPORT_TOPICS) {
      expect(topicName(t, "guest")).toBe(topicLabel(t, "guest"));
      expect(topicName(t, "driver")).toBe(topicLabel(t, "driver"));
    }
  });
});

describe("the email", () => {
  it("lets the team reply straight to the guest, and links the inbox and the ride", () => {
    const e = buildSupportEmail(req(), { siteUrl: "https://cabbystransfer.com/" });
    expect(e.to).toBe("cabbystransfer@gmail.com");
    expect(e.reply_to).toBe("marta@example.com");
    expect(e.subject).toBe("I left something in a car · Marta Vos (guest) · CB-7KM4Q · SR-7KM4Q");
    expect(e.html).toContain("https://cabbystransfer.com/admin/support/6c1f0000-1111-2222-3333-444455556666");
    expect(e.html).toContain("https://cabbystransfer.com/admin/rides/5f0c2a4e-1111-2222-3333-444455556666");
    expect(e.text).toContain("Back seat, left side.");
  });

  it("puts a guest with no driver at the front of a locked phone", () => {
    const e = buildSupportEmail(req({ topic: "no_show" }));
    expect(e.subject.startsWith("URGENT: ")).toBe(true);
    expect(e.text).toMatch(/call or whatsapp them now/i);
  });

  // Every value in it was typed by a stranger.
  it("escapes what the stranger typed", () => {
    const e = buildSupportEmail(req({ name: "<img src=x onerror=alert(1)>", message: "<script>x</script> long enough" }));
    expect(e.html).not.toContain("<script>");
    expect(e.html).not.toContain("<img src=x");
    expect(e.html).toContain("&lt;script&gt;");
  });

  it("has no reply-to without a real address, and says how to answer instead", () => {
    const e = buildSupportEmail(req({ email: null }));
    expect(e.reply_to).toBeUndefined();
    expect(e.text).toMatch(/no email address/i);
  });

  it("says when the reference matched no booking", () => {
    expect(buildSupportEmail(req({ ride_id: null })).text).toMatch(/may be mistyped/);
  });
});

describe("the run", () => {
  const deps = (over: Partial<Deps> = {}): Deps => ({
    rpc: vi.fn(async (fn: string) =>
      fn === "claim_support_alerts" ? { ok: true as const, data: { ok: true, requests: [req()] } } : { ok: true as const, data: { ok: true } }),
    send: vi.fn(async () => ({ ok: true as const, id: "re_1" })),
    sleep: vi.fn(async () => {}),
    ...over,
  });

  it("sends what was claimed and records it", async () => {
    const d = deps();
    const r = await runSupportAlerts("s3cret", d);
    expect(r).toEqual({ status: 200, body: { ok: true, due: 1, sent: 1, failed: [] } });
    expect(d.rpc).toHaveBeenCalledWith("finish_support_alert", expect.objectContaining({ p_ok: true, p_detail: "re_1" }));
  });

  it("records a failed send as failed, so the next run retries it", async () => {
    const d = deps({ send: vi.fn(async () => ({ ok: false as const, error: "Resend 500" })) });
    const r = await runSupportAlerts("s3cret", d);
    expect(r.body.failed).toEqual(["SR-7KM4Q: Resend 500"]);
    expect(d.rpc).toHaveBeenCalledWith("finish_support_alert", expect.objectContaining({ p_ok: false, p_detail: "Resend 500" }));
  });

  // Never "nothing due" over a claim that could not be made.
  it("reports a failed claim as a failure, and a wrong secret as 401", async () => {
    expect((await runSupportAlerts("x", deps({ rpc: vi.fn(async () => ({ ok: false as const, error: "claim_support_alerts answered 404" })) }))).status).toBe(502);
    expect((await runSupportAlerts("x", deps({ rpc: vi.fn(async () => ({ ok: true as const, data: { ok: false, error: "bad_secret" } })) }))).status).toBe(401);
  });

  it("answers 501 with the names of what is missing, and never the values", async () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("VITE_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "pk");
    await handler({ method: "POST", headers: { authorization: "Bearer s" } }, { status });
    vi.unstubAllEnvs();
    expect(status).toHaveBeenCalledWith(501);
    expect(json).toHaveBeenCalledWith({ ok: false, error: "Not configured: RESEND_API_KEY" });
  });
});
