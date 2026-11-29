import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  read: { data: [] as unknown[] | null, error: null as null | { message: string } },
  claim: vi.fn(),
  throwRead: false,
}));

vi.mock("./claimRides", () => ({ claimGuestRides: () => h.claim() }));
vi.mock("./supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => (h.throwRead ? Promise.reject(new Error("offline")) : Promise.resolve(h.read)),
        }),
      }),
    }),
  },
}));

import { loadMyRides } from "./myRides";

describe("loadMyRides", () => {
  beforeEach(() => {
    h.read = { data: [], error: null };
    h.throwRead = false;
    h.claim.mockResolvedValue({ claimed: 0 });
  });

  it("returns the rows, and how many guest bookings it claimed on the way", async () => {
    h.claim.mockResolvedValue({ claimed: 2 });
    h.read = { data: [{ id: "r1" }], error: null };
    expect(await loadMyRides("u1")).toEqual({ ok: true, rides: [{ id: "r1" }], claimed: 2 });
  });

  it("reads even when claiming fails — claiming is a bonus", async () => {
    h.claim.mockRejectedValue(new Error("rpc missing"));
    expect(await loadMyRides("u1")).toEqual({ ok: true, rides: [], claimed: 0 });
  });

  it("reports a failed read as a failure, never as an empty list", async () => {
    h.read = { data: null, error: { message: "boom" } };
    expect(await loadMyRides("u1")).toEqual({ ok: false, error: "boom", claimed: 0 });
    h.throwRead = true;
    expect(await loadMyRides("u1")).toMatchObject({ ok: false });
  });
});
