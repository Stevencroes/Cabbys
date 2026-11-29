import { describe, it, expect } from "vitest";
import {
  billingOf, billedTo, checkAddress, cleanAddress, checkTaxId, checkEmail, checkName,
  addressLines, countryOptions, COUNTRY_CODES, COMMON_COUNTRIES,
} from "./billing";

const user = (billing: unknown, extra: Record<string, unknown> = {}) =>
  ({ email: "greta@example.com", user_metadata: { full_name: "Greta Croes", billing, ...extra } });

describe("billingOf", () => {
  it("reads nothing as nothing", () => {
    expect(billingOf(null)).toEqual({ name: "", company: "", tax_id: "", email: "", address: null });
    expect(billingOf(user(undefined))).toEqual({ name: "", company: "", tax_id: "", email: "", address: null });
  });

  it("does not trust the shape it finds — user_metadata is the guest's to write", () => {
    const b = billingOf(user({ name: 42, company: "  Croes   BV ", tax_id: ["x"], address: { line1: "", city: "", country: "" } }));
    expect(b).toEqual({ name: "", company: "Croes BV", tax_id: "", email: "", address: null });
    expect(billingOf(user("a string")).company).toBe("");
  });
});

describe("checks", () => {
  it("holds a tax ID to a length only — formats differ by country", () => {
    expect(checkTaxId("NL123456789B01")).toBeUndefined();
    expect(checkTaxId("12-3456789")).toBeUndefined();
    expect(checkTaxId("X".repeat(41))).toMatch(/shorter than 40/);
  });

  it("lets a billing email or name be blank, never half-typed", () => {
    expect(checkEmail("")).toBeUndefined();
    expect(checkEmail("a@b")).toMatch(/email address/);
    expect(checkName("")).toBeUndefined();
    expect(checkName("G")).toMatch(/whole name/);
  });

  it("asks for the essentials of an address once any of it is given", () => {
    expect(checkAddress({ line1: "", city: "", postal_code: "", country: "" })).toEqual({});
    const e = checkAddress({ line1: "", city: "", postal_code: "1015 CJ", country: "" });
    expect(Object.keys(e).sort()).toEqual(["city", "country", "line1"]);
    // no postal code is ever required — Aruba has none
    expect(checkAddress({ line1: "L.G. Smith Blvd 82", city: "Oranjestad", postal_code: "", country: "AW" })).toEqual({});
    expect(checkAddress({ line1: "a", city: "b", postal_code: "", country: "XX" }).country).toMatch(/from the list/);
  });

  it("stores a cleared address as none at all", () => {
    expect(cleanAddress({ line1: " ", city: "", postal_code: "", country: "" })).toBeNull();
    expect(cleanAddress({ line1: " Main  St 1 ", city: "Miami", postal_code: "", country: "US" }))
      .toEqual({ line1: "Main St 1", city: "Miami", postal_code: "", country: "US" });
  });
});

describe("addresses and countries", () => {
  it("writes the postal code where the country writes it", () => {
    expect(addressLines({ line1: "Keizersgracht 1", city: "Amsterdam", postal_code: "1015 CJ", country: "NL" }))
      .toEqual(["Keizersgracht 1", "1015 CJ Amsterdam", "Netherlands"]);
    expect(addressLines({ line1: "1 Main St", city: "Miami", postal_code: "33101", country: "US" }))
      .toEqual(["1 Main St", "Miami 33101", "United States"]);
  });

  it("names every country, and offers the common ones from the same list", () => {
    const opts = countryOptions();
    expect(opts).toHaveLength(COUNTRY_CODES.length);
    expect(opts.find((o) => o.code === "AW")?.name).toBe("Aruba");
    for (const c of COMMON_COUNTRIES) expect(COUNTRY_CODES).toContain(c);
  });
});

describe("billedTo — the receipt's block", () => {
  it("prints nothing for an account that added nothing", () => {
    expect(billedTo(user(undefined), "Greta Croes")).toBeNull();
    expect(billedTo(user({ name: "", company: "", tax_id: "", email: "", address: null }), "Greta Croes")).toBeNull();
  });

  it("carries the account's name and email where those were left to follow it", () => {
    const b = billedTo(user({ company: "Croes Travel BV", tax_id: "NL1" }), "Greta Croes");
    expect(b).toEqual({ name: "Greta Croes", company: "Croes Travel BV", taxId: "NL1", address: [], email: "greta@example.com" });
  });

  it("uses what was set when it was set", () => {
    const b = billedTo(user({ name: "M. Croes", email: "ap@croes.example" }), "Greta Croes");
    expect(b?.name).toBe("M. Croes");
    expect(b?.email).toBe("ap@croes.example");
  });
});
