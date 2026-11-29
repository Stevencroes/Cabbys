// ── Billing details: what goes on a receipt ──────────────────────────────
//
// Kept in user_metadata.billing, beside the name and number, for the same
// reasons those live there: the account holder is the only writer and the
// only reader, nothing on the server trusts it, and it needs no migration.
// It is printed on the guest's own receipts (TripReceipt) and sent nowhere
// else. When card payment goes live it is also the shape Stripe's
// billing_details takes — line1 / city / postal_code / country, the
// country as an ISO code — so passing it on later is a mapping, not a
// rewrite.
//
// The billing name and email FOLLOW the account until they are changed:
// stored empty means "use the profile's name" / "use the sign-in email".
// A guest who renames their profile then gets the new name on the next
// receipt, instead of the one they happened to have when they first
// opened this section.
import type { User } from "@supabase/supabase-js";
import { isValidEmail } from "./contact";

export interface BillingAddress {
  line1: string;
  city: string;
  postal_code: string;
  /** ISO 3166-1 alpha-2, as Stripe takes it */
  country: string;
}

export interface Billing {
  name: string;
  company: string;
  tax_id: string;
  email: string;
  address: BillingAddress | null;
}

export const EMPTY_BILLING: Billing = { name: "", company: "", tax_id: "", email: "", address: null };

/** Upper bounds. Generous — they stop a pasted page, not a long name. */
export const BILLING_MAX = {
  name: 100,
  company: 120,
  // EU VAT numbers top out at 14 characters, Brazil's CNPJ formatted at
  // 18; 40 leaves room for a prefix and spaces without accepting an essay.
  tax_id: 40,
  email: 254,
  line1: 200,
  city: 100,
  postal_code: 20,
} as const;

type NamedUser = Pick<User, "email"> & { user_metadata?: Record<string, unknown> | null };

/** Collapse runs of whitespace and trim — what is stored, never what was typed. */
export const tidy = (s: string): string => s.trim().replace(/\s+/g, " ");

const str = (v: unknown): string => (typeof v === "string" ? tidy(v) : "");

/**
 * The billing details the account carries, read defensively. user_metadata
 * is writable by the account holder from any client, so nothing here
 * assumes it holds the shape this page wrote.
 */
export function billingOf(user: NamedUser | null | undefined): Billing {
  const raw = user?.user_metadata?.billing;
  if (!raw || typeof raw !== "object") return { ...EMPTY_BILLING };
  const b = raw as Record<string, unknown>;
  const a = b.address && typeof b.address === "object" ? (b.address as Record<string, unknown>) : null;
  const address = a
    ? { line1: str(a.line1), city: str(a.city), postal_code: str(a.postal_code), country: str(a.country).toUpperCase() }
    : null;
  return {
    name: str(b.name),
    company: str(b.company),
    tax_id: str(b.tax_id),
    email: str(b.email),
    address: address && (address.line1 || address.city || address.country) ? address : null,
  };
}

// ── validation ─────────────────────────────────────────────────────────

export type AddressErrors = Partial<Record<keyof BillingAddress, string>>;

export function checkName(v: string): string | undefined {
  const t = tidy(v);
  if (t && t.length < 2) return "Enter the whole name, or leave it blank to use your profile name.";
  if (t.length > BILLING_MAX.name) return `Keep it under ${BILLING_MAX.name} characters.`;
  return undefined;
}

export function checkCompany(v: string): string | undefined {
  return tidy(v).length > BILLING_MAX.company ? `Keep it under ${BILLING_MAX.company} characters.` : undefined;
}

/** Free text on purpose: formats differ by country, and a pattern for one
    would refuse a real number from another. Only the length is held. */
export function checkTaxId(v: string): string | undefined {
  return tidy(v).length > BILLING_MAX.tax_id ? `Tax IDs are shorter than ${BILLING_MAX.tax_id} characters — check what was pasted.` : undefined;
}

export function checkEmail(v: string): string | undefined {
  const t = v.trim();
  if (!t) return undefined;
  if (t.length > BILLING_MAX.email || !isValidEmail(t)) return "Enter an email address, like name@example.com.";
  return undefined;
}

/**
 * An address is optional as a whole. Once any part of it is filled in, the
 * parts a receipt cannot do without are required: the street, the city,
 * the country. The postal code never is — Aruba has none, nor do a dozen
 * other countries guests come from.
 */
export function checkAddress(a: BillingAddress): AddressErrors {
  const t = { line1: tidy(a.line1), city: tidy(a.city), postal_code: tidy(a.postal_code), country: a.country };
  const any = t.line1 || t.city || t.postal_code || t.country;
  const e: AddressErrors = {};
  if (any) {
    if (!t.line1) e.line1 = "Add the street and number.";
    if (!t.city) e.city = "Add the town or city.";
    if (!t.country) e.country = "Choose the country.";
  }
  if (t.line1.length > BILLING_MAX.line1) e.line1 = `Keep it under ${BILLING_MAX.line1} characters.`;
  if (t.city.length > BILLING_MAX.city) e.city = `Keep it under ${BILLING_MAX.city} characters.`;
  if (t.postal_code.length > BILLING_MAX.postal_code) e.postal_code = `Postal codes are shorter than ${BILLING_MAX.postal_code} characters.`;
  if (t.country && !COUNTRY_CODES.includes(t.country)) e.country = "Choose the country from the list.";
  return e;
}

/** The address as stored: tidied, or null when it was cleared. */
export function cleanAddress(a: BillingAddress): BillingAddress | null {
  const c = { line1: tidy(a.line1), city: tidy(a.city), postal_code: tidy(a.postal_code), country: a.country };
  return c.line1 || c.city || c.postal_code || c.country ? c : null;
}

// ── countries ──────────────────────────────────────────────────────────

/** ISO 3166-1 alpha-2, the assigned codes. Named by the browser (below),
    so the list carries no spellings of its own to go stale. */
export const COUNTRY_CODES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

/**
 * Where most of Cabby's guests fly in from, offered above the full list.
 * A 249-line select that opens on Afghanistan makes an American scroll
 * past two hundred countries to reach their own.
 */
export const COMMON_COUNTRIES: readonly string[] = ["US", "CA", "NL", "AW", "CO", "GB", "DE"];

let names: Intl.DisplayNames | null | undefined;
export function countryName(code: string): string {
  if (names === undefined) {
    try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch { names = null; }
  }
  try { return names?.of(code) ?? code; } catch { return code; }
}

/** Every country, by name, for the select. */
export function countryOptions(): { code: string; name: string }[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name));
}

// Where the postal code is written before the town. Elsewhere — the US,
// Canada, the UK, the Caribbean — it follows it.
const POSTCODE_FIRST = new Set([
  "NL", "BE", "DE", "AT", "CH", "FR", "ES", "IT", "PT", "DK", "NO", "SE", "FI", "IS", "PL", "CZ", "SK", "HU",
  "LU", "LI", "GR", "HR", "SI", "RO", "BG", "EE", "LT", "LV", "MX", "BR", "AR", "CL", "CO", "VE",
]);

/** The address as it is written on paper, one line per entry. */
export function addressLines(a: BillingAddress): string[] {
  const place = POSTCODE_FIRST.has(a.country)
    ? [a.postal_code, a.city]
    : [a.city, a.postal_code];
  return [a.line1, place.filter(Boolean).join(" "), a.country ? countryName(a.country) : ""].filter(Boolean);
}

// ── on the receipt ─────────────────────────────────────────────────────

export interface BilledTo {
  name: string;
  company: string;
  taxId: string;
  address: string[];
  email: string;
}

/**
 * The "Billed to" block, or null when the guest has added nothing.
 *
 * Null on purpose for an account that never opened this section: its
 * receipts stay exactly as they were, rather than sprouting a block that
 * restates the sign-in email. Once something is added, the block carries
 * the name and email too — following the account where those were left
 * as they were — because a receipt for a company with no person on it is
 * the first thing an accounts desk sends back.
 */
export function billedTo(user: NamedUser | null | undefined, fallbackName: string): BilledTo | null {
  const b = billingOf(user);
  if (!b.name && !b.company && !b.tax_id && !b.email && !b.address) return null;
  return {
    name: b.name || fallbackName,
    company: b.company,
    taxId: b.tax_id,
    address: b.address ? addressLines(b.address) : [],
    email: b.email || (user?.email ?? ""),
  };
}
