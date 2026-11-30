// The fleet cards say what a car holds in words — "6 guests · 4 bags" —
// where they used to show two icons and two bare numbers with the units
// hidden in sr-only text. Each card is a button and its name is all a
// screen reader hears, so the words have to be in it exactly once, and
// now they are also where a sighted guest can read them.
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import Fleet from "./Fleet";
import { BookingProvider } from "../booking/BookingContext";
import { VEHICLES } from "../data/vehicles";

// Every photo actually in public/fleet, by path — Vite lists them at build
// time, so this needs no file-system access from the test.
const FLEET_FILES = new Set(
  Object.keys(import.meta.glob("/public/fleet/*.webp")).map((p) => p.replace(/^\/public/, "")),
);

// The "from" fares are computed from the Supabase pricing; the cards must
// render without it, as they do while it loads.
vi.mock("../lib/pricing", async (orig) => ({
  ...(await orig<typeof import("../lib/pricing")>()),
  loadPricing: () => new Promise(() => {}),
}));

// No car in the fleet takes ONE of anything today; this one does, so the
// singular is exercised against the real component rather than assumed.
vi.mock("../data/vehicles", async (orig) => {
  const real = await orig<typeof import("../data/vehicles")>();
  return {
    ...real,
    VEHICLES: [...real.VEHICLES, { ...real.VEHICLES[0], id: "solo", name: "Solo Coupe", pax: 1, bags: 1 }],
  };
});

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

function mount() {
  return render(
    <MemoryRouter>
      <BookingProvider><Fleet /></BookingProvider>
    </MemoryRouter>,
  );
}

describe("Fleet cards", () => {
  it("name each car with its guests and bags in words", () => {
    mount();
    for (const v of VEHICLES) {
      const card = screen.getByRole("button", { name: new RegExp(`^${v.name}\\b`) });
      expect(card).toHaveAccessibleName(expect.stringContaining(plural(v.pax, "guest")));
      expect(card).toHaveAccessibleName(expect.stringContaining(plural(v.bags, "bag")));
      // the separator is decoration: the name must not read it out
      expect(card).not.toHaveAccessibleName(expect.stringContaining("·"));
      // the photo is decoration inside a button that already says the name
      expect(card.querySelector("img")).toHaveAttribute("alt", "");
    }
  });

  it("shows the words, rather than hiding them behind icons", () => {
    const { container } = mount();
    const spec = container.querySelector(".fcard .fspec")!;
    expect(spec.querySelector("svg")).toBeNull();
    // the unit used to be sr-only; visible now, so a hidden copy would be read twice
    expect(spec.querySelector(".sr-only")).toBeNull();
    expect(spec.textContent).toBe(`${plural(VEHICLES[0].pax, "guest")}·${plural(VEHICLES[0].bags, "bag")}`);
  });

  // Every visitor used to be sent the 1100px photo made for a 3x phone,
  // ~100KB a car, to draw it ~290px wide. A srcset lets a desktop or a 2x
  // phone take the 720 — but only if the 720 is there: an <img> whose
  // srcset names a missing file shows nothing, it does not fall back to src.
  it("offers each photo at 720 and 1100px, and both files exist", () => {
    const { container } = mount();
    const imgs = [...container.querySelectorAll<HTMLImageElement>(".fcard .fshot img")];
    expect(imgs).toHaveLength(VEHICLES.length);
    for (const img of imgs) {
      expect(img.getAttribute("sizes")).toMatch(/290px/);
      const set = img.getAttribute("srcset")!;
      const entries = set.split(",").map((e) => e.trim().split(/\s+/));
      expect(entries.map(([, w]) => w)).toEqual(["720w", "1100w"]);
      // the 1100 in the set is the same file as src
      expect(entries[1][0]).toBe(img.getAttribute("src"));
    }
    // the glob found the folder (an empty set would pass the loop below)
    expect(FLEET_FILES.has("/fleet/sedan.webp")).toBe(true);
    for (const v of VEHICLES.filter((x) => x.id !== "solo")) {
      for (const [url] of v.photoSrcSet.split(",").map((e) => e.trim().split(/\s+/))) {
        const file = url.replace(/\?.*$/, "");
        expect(FLEET_FILES.has(file), file).toBe(true);
      }
    }
  });

  it("says 1 guest and 1 bag, not 1 guests", () => {
    mount();
    const solo = screen.getByRole("button", { name: /^Solo Coupe\b/ });
    expect(solo).toHaveAccessibleName(expect.stringContaining("1 guest"));
    expect(solo).not.toHaveAccessibleName(expect.stringContaining("1 guests"));
    expect(solo).not.toHaveAccessibleName(expect.stringContaining("1 bags"));
  });
});
