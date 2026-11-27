import { describe, it, expect } from "vitest";
import { generateBookingRef, refFromRideId } from "./bookingRef";

describe("booking references", () => {
  it("generates phone-friendly CB- codes", () => {
    for (let i = 0; i < 50; i++) {
      const ref = generateBookingRef();
      expect(ref).toMatch(/^CB-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
    }
  });

  it("derives a stable fallback ref from a ride id", () => {
    const a = refFromRideId("9f3c2a1e-77aa-4bde-9c11-52e6d0aa91xx");
    expect(a).toMatch(/^CB-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
    expect(refFromRideId("9f3c2a1e-77aa-4bde-9c11-52e6d0aa91xx")).toBe(a);
  });
});

describe("a reference as a guest types it", () => {
  it("is put back into the shape we issue", async () => {
    const { normalizeBookingRef, isBookingRef } = await import("./bookingRef");
    expect(normalizeBookingRef(" cb 7km4q ")).toBe("CB-7KM4Q");
    expect(normalizeBookingRef("7km4q")).toBe("CB-7KM4Q");
    expect(normalizeBookingRef("")).toBe("");
    expect(isBookingRef("CB-7KM4Q")).toBe(true);
    // 0, O, 1, I and L are not in the alphabet — no guessing
    for (const bad of ["CB-7KM40", "CB-7KMOQ", "CB-7KM4", "CB-7KM4QX"]) expect(isBookingRef(bad)).toBe(false);
  });
});
