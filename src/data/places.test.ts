import { describe, it, expect } from "vitest";
import {
  GROUPS, AREAS, AIRPORT, placesByGroup, findPlaceByName, displayName,
  selFromPlace, searchPlaces, selFromCustom, selFromGeo, areaByName,
  nearestArea, axisAt,
} from "./places";

describe("places catalog (§3.1)", () => {
  it("km is SIGNED — northwest positive, southeast negative", () => {
    expect(findPlaceByName("Palm Beach")!.km).toBeGreaterThan(0);
    expect(findPlaceByName("Savaneta")!.km).toBeLessThan(0);
    expect(AIRPORT.km).toBe(0);
    // the money-losing bug: these two must NOT look one km apart
    const gap = Math.abs(findPlaceByName("Palm Beach")!.km - findPlaceByName("Savaneta")!.km);
    expect(gap).toBeGreaterThan(20);
  });

  it("covers more than resorts", () => {
    for (const g of GROUPS) {
      expect(placesByGroup(g).length, `group ${g}`).toBeGreaterThan(0);
    }
  });

  it("keeps names matching the pricing rows (exact strings)", () => {
    expect(findPlaceByName("The Ritz-Carlton Aruba")).toBeTruthy();
    expect(findPlaceByName("Aruba Marriott Resort")).toBeTruthy();
    expect(findPlaceByName("Queen Beatrix International Airport")!.id).toBe("airport");
  });

  it("remote detour spots carry floor duration", () => {
    expect(findPlaceByName("Arikok National Park")!.md).toBeGreaterThanOrEqual(30);
    expect(findPlaceByName("Natural Pool (Conchi)")!.md).toBeGreaterThanOrEqual(40);
  });

  it("search filters across name and area", () => {
    expect(searchPlaces("palm").some((p) => p.id === "palm-beach")).toBe(true);
    expect(searchPlaces("savaneta").some((p) => p.id === "flying-fishbone")).toBe(true);
    expect(searchPlaces("").length).toBe(0);
  });

  it("custom addresses anchor to one of the ten areas", () => {
    expect(AREAS).toHaveLength(10);
    const s = selFromCustom("Casa Bunita 7", areaByName("Noord")!, "Blue door");
    expect(s.custom).toBe(true);
    expect(s.km).toBe(areaByName("Noord")!.km);
  });

  // The whole point of the geocoder returning coordinates. A fixed-fare
  // transfer prices by area, and until this existed a typed address got its
  // area from a dropdown — which asks someone who has never been to Aruba
  // whether their villa is in Noord or Paradera, and then charges them for
  // the answer. The coordinates already know.
  it("prices a geocoded address from where it actually is", () => {
    const villa = selFromGeo({
      id: "mb-poi.1", name: "Boca Catalina Villa",
      address: "Malmokweg 9, Noord", lat: 12.594, lon: -70.051,
    });
    // Malmok is the nearest of the ten to those coordinates
    expect(villa.area).toBe("Malmok");
    expect(villa.km).toBe(areaByName("Malmok")!.km);
    expect(villa.min).toBe(areaByName("Malmok")!.min);
    // still custom: quote.ts routes custom selections to the km model, and a
    // geocoder's spelling of a hotel must never start matching the rate card
    expect(villa.custom).toBe(true);
    expect(villa.lat).toBe(12.594);

    // the other end of the island resolves to the other end of the ladder
    const south = selFromGeo({
      id: "mb-address.2", name: "Seroe Colorado 3",
      address: "San Nicolas", lat: 12.433, lon: -69.905,
    });
    expect(south.area).toBe("San Nicolas");
    expect(south.km).toBeLessThan(0);
  });

  it("snaps a coordinate to exactly one area, wherever it is", () => {
    // every area centre must resolve to itself, or the snap is lying
    for (const a of AREAS) expect(nearestArea(a.lat, a.lon).name).toBe(a.name);
  });

  // `km` is a hand-set fare axis, not a distance — Santa Cruz is 5.9 km from
  // the airport and sits at −2, Palm Beach is 9.0 km away and sits at +13.
  // So a typed address is placed relative to the points that DEFINE the
  // scale, never computed from geometry.
  describe("axisAt — placing an address on the fare scale", () => {
    it("gives an area centre exactly the numbers it already had", () => {
      for (const a of AREAS) {
        expect(axisAt(a.lat, a.lon)).toEqual({ km: a.km, min: Math.max(5, a.min) });
      }
      // and the origin of the scale is still zero
      expect(axisAt(12.5014, -70.0152).km).toBe(0);
    });

    it("slides between neighbours instead of snapping to one", () => {
      // north of the Palm Beach centre, on the way to Malmok
      const north = axisAt(12.5905, -70.0455);
      expect(north.km).toBeGreaterThan(13);
      expect(north.km).toBeLessThan(17);
    });

    it("never quotes a drive shorter than anyone could actually make", () => {
      // 600 m from the terminal. The airport anchor's min is 0 because it is
      // the origin, and interpolation would otherwise offer a one-minute ride.
      expect(axisAt(12.5060, -70.0180).min).toBeGreaterThanOrEqual(5);
    });

    it("prices a typed address from where it is, not from its area centre", () => {
      const villa = selFromGeo({
        id: "mb-poi.1", name: "Villa", address: "", lat: 12.5905, lon: -70.0455,
      });
      const area = areaByName(villa.area as "Malmok")!;
      // the area is still what the driver is told
      expect(villa.area).toBe("Malmok");
      // the fare is not the area's
      expect(villa.km).not.toBe(area.km);
      expect(villa.km).toBeCloseTo(15.8, 1);
    });
  });
});

// ── which of a place's two names is the one on the row ───────────────
//
// A place has a canonical `name` and a `short` for one-line fields, and
// only one of them is an identifier. findPlaceByName matches `name`
// alone, and everything that asks "what KIND of pickup is this?" goes
// through it — pinPolicyFor, and so the pin card, the flight line on all
// three portals, and the board's airport filter.
//
// So a row carrying the short name is not a cosmetic difference. It is a
// ride that resolves to no place at all and falls through to the address
// path: no flight line, and a pin card offered at the one pickup the
// design says must never have one. Real rows are safe — Step3Details
// sends state.from.name — but two test fixtures carried the short form
// for a year and quietly exercised the wrong path, which is the same way
// the pin bug stayed invisible. These assertions exist so the next
// fixture gets caught here instead.
describe("the canonical name is the identifier, the short one is not", () => {
  it("resolves the airport by its canonical name", () => {
    expect(findPlaceByName(AIRPORT.name)?.id).toBe(AIRPORT.id);
  });

  it("does NOT resolve it by the short name — that one is for display", () => {
    expect(AIRPORT.short).toBeTruthy();
    expect(AIRPORT.short).not.toBe(AIRPORT.name);
    expect(findPlaceByName(AIRPORT.short!)).toBeUndefined();
  });

  // The contract displayName documents in its own comment, asserted so
  // it cannot quietly become the thing that gets written to a row.
  it("displayName is the short one, and is not what a row stores", () => {
    const sel = selFromPlace(AIRPORT);
    expect(displayName(sel)).toBe(AIRPORT.short);
    expect(findPlaceByName(displayName(sel))).toBeUndefined();
  });
});

// The admin ride page and the driver's ride screen draw the website's map
// from a ride's stored names; selForName is how a name becomes a point.
describe("selForName", async () => {
  const { selForName, PLACES } = await import("./places");
  it("finds a catalog place by its name", () => {
    const p = PLACES[0];
    expect(selForName(p.name)?.id).toBe(p.id);
  });
  it("lets a point somebody dropped win over the name", () => {
    const sel = selForName(PLACES[0].name, { lat: 12.55, lon: -70.05 });
    expect(sel).toMatchObject({ lat: 12.55, lon: -70.05 });
  });
  it("gives a typed address no point unless it names an area", () => {
    expect(selForName("A villa with no name")).toBeNull();
    expect(selForName("")).toBeNull();
  });
});
