import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import PlaceCombobox from "./PlaceCombobox";
import { AIRPORT, COMMON_PICKUPS, displayName, selFromPlace, type PlaceSel } from "../../data/places";

/** The real thing is always driven by a parent that owns the selection, and
    the bugs this file guards live in that round trip — so the harness owns
    it too rather than pinning `value` to a constant. */
function Harness({ initial = null, onSelect }: { initial?: PlaceSel | null; onSelect?: (s: PlaceSel | null) => void }) {
  const [sel, setSel] = useState<PlaceSel | null>(initial);
  return (
    <PlaceCombobox
      label="Pick up"
      value={sel}
      onSelect={(s) => { setSel(s); onSelect?.(s); }}
    />
  );
}

/** The island, stubbed. placesSearchEnabled is read at import, so the
    module is mocked whole rather than the key being faked. */
const island = { results: [] as unknown[], status: "ok" as string, http: undefined as number | undefined };
vi.mock("../../lib/places", () => ({
  placesSearchEnabled: true,
  geocode: async () => ({ results: island.results, status: island.status, httpStatus: island.http }),
  geoStatusLine: (s: string) =>
    s === "ok" || s === "empty"
      ? "Every address in Aruba · Google"
      : "Address search is offline — type your address and pick an area",
}));
afterEach(() => { island.results = []; island.status = "ok"; island.http = undefined; });

/** <Marked> splits a row's name around the run that matched, so the name
    is not one text node. Read the line, not the fragments. */
const rowNamed = (name: string) =>
  screen.getAllByRole("option").find((li) => li.querySelector(".on")?.textContent === name);

const box = () => screen.getByRole("combobox");
const opts = () => screen.queryAllByRole("option");
/** A finger down and up in the same place: what a row now commits on. */
const tap = (el: Element | Document) => { fireEvent.pointerDown(el); fireEvent.pointerUp(el); };
const type = (s: string) => fireEvent.change(box(), { target: { value: s } });

describe("PlaceCombobox", () => {
  it("keeps every match reachable and makes room for each group label in the five-row cap", () => {
    render(<Harness />);
    fireEvent.focus(box());
    // "a" opens on Airport & port (two rows), then Hotels & resorts: two
    // labels sit above the fifth option, so the cap has to count both or
    // the list shows four and a half
    type("a");
    const list = screen.getByRole("listbox");
    expect(list).toHaveAttribute("data-groups", "2");
    // the cap is a scroll, not a cut — nothing is sliced off the list
    expect(opts().length).toBeGreaterThan(5);
  });

  it("suggests nothing until something is typed", () => {
    render(<Harness />);
    fireEvent.focus(box());
    // 62 places on focus is a scroll, not a suggestion
    expect(opts()).toHaveLength(0);
    expect(box()).toHaveAttribute("aria-expanded", "false");
  });

  it("follows what is typed", () => {
    render(<Harness />);
    fireEvent.focus(box());
    type("pal");
    const names = opts().map((o) => o.textContent ?? "");
    expect(names.length).toBeGreaterThan(0);
    // every row earns its place — name, area or meta carries the letters
    for (const n of names) expect(n.toLowerCase()).toContain("pal");
    expect(box()).toHaveAttribute("aria-expanded", "true");
  });

  it("marks the run of the row that matched", () => {
    render(<Harness />);
    fireEvent.focus(box());
    type("hyat");
    const row = opts()[0];
    expect(within(row).getByText("Hyat", { selector: "mark" })).toBeTruthy();
  });

  // The bug this file exists for: the box used to render `query || value.name`,
  // so typing into a filled box inserted letters into the middle of the place
  // it was showing — "Queen Beatrix palInternational Airport" — and matched
  // nothing ever again.
  it("starts a fresh search instead of typing into the place it holds", () => {
    render(<Harness initial={selFromPlace(AIRPORT)} />);
    expect(box()).toHaveValue(displayName(selFromPlace(AIRPORT)));
    fireEvent.focus(box());
    expect(box()).toHaveValue("");
    // the place it held stays readable while you replace it
    expect(box()).toHaveAttribute("placeholder", displayName(selFromPlace(AIRPORT)));
    type("pal");
    expect(box()).toHaveValue("pal");
    for (const o of opts()) expect(o.textContent?.toLowerCase()).toContain("pal");
  });

  it("puts the held place back when the search is abandoned", () => {
    render(<Harness initial={selFromPlace(AIRPORT)} />);
    fireEvent.focus(box());
    type("pal");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box()).toHaveValue(displayName(selFromPlace(AIRPORT)));
    expect(opts()).toHaveLength(0);
  });

  // closeList runs from a document listener and restores the held place. Built
  // from a stale closure it restores the place held BEFORE the commit, undoing
  // the choice a moment after it is made — so it reads the current one.
  //
  // The other half of that fix cannot be tested here: committing runs on the
  // row's own pointerup, and in a browser React has unmounted the row by the
  // time the document listener sees the same event, which is why that listener
  // ignores a detached target. jsdom flushes after the whole dispatch, so the
  // row is still attached and the race never happens. Verified in Chromium.
  it("does not undo the pick when a later outside press closes the list", () => {
    const onSelect = vi.fn();
    render(<Harness initial={selFromPlace(AIRPORT)} onSelect={onSelect} />);
    fireEvent.focus(box());
    type("ritz");
    const row = opts()[0];
    const name = row.querySelector(".on")!.textContent;
    tap(row);
    // the real listener is on document and fires for the same event
    tap(document);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(box()).toHaveValue(name);
    expect(box()).not.toHaveValue(AIRPORT.name);
  });

  // A booking card cell is about twenty-six characters wide. The airport's
  // canonical name is thirty-five, and the eleven it loses are the ones that
  // say what it is — "Queen Beatrix Internati…" could be a hotel. The field
  // shows a name a person would say out loud; everything that has to match
  // the rate card, or reach a driver, still gets the full one.
  it("shows a name that fits the field, and keeps the one that matters", () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    fireEvent.focus(box());
    type("Queen Beatrix");
    // the dropdown has room, so the dropdown says all of it
    expect(opts()[0].querySelector(".on")!.textContent).toBe(AIRPORT.name);
    tap(opts()[0]);

    expect(box()).toHaveValue("Queen Beatrix Airport");
    // …and what was actually selected is unshortened, because quote.ts
    // matches pricing_locations on this string
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: AIRPORT.name }));
    // the whole thing is one hover away for anyone who wants it
    expect(box()).toHaveAttribute("title", AIRPORT.name);
  });

  // The sheet takes the whole screen; opening it on one line of hint text
  // wastes it. Five shortcuts is not the 62-row dump that started all this —
  // and CSS keeps them off the desktop dropdown, where blank IS right.
  /**
   * A tap puts a caret in the box. Nothing else.
   *
   * Under 760px this used to replace the entire page with a search screen,
   * which meant locking the body behind it — and the booking card someone
   * was halfway through filling in disappeared for the duration. The lock
   * is the tell: if the page is frozen, a whole screen has been taken over.
   */
  it("does not take over the page when the field is tapped", () => {
    // The setup stub answers `matches: false` to everything, so a phone has
    // to be stated outright — against the default this test would pass
    // whatever the component did, which is what the first version of it did.
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: /max-width:\s*760px/.test(q), media: q, onchange: null,
      addListener() {}, removeListener() {},
      addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      render(<PlaceCombobox label="From" value={null} onSelect={() => {}} />);
      fireEvent.focus(screen.getByRole("combobox"));
      expect(document.body.classList.contains("locked")).toBe(false);
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "palm" } });
      expect(document.body.classList.contains("locked")).toBe(false);
    } finally {
      window.matchMedia = real;
    }
  });

  it("offers a handful of shortcuts before anything is typed", () => {
    render(<Harness />);
    fireEvent.focus(box());
    const quick = document.querySelectorAll(".cquick button");
    expect(quick).toHaveLength(COMMON_PICKUPS.length);
    expect(quick.length).toBeLessThanOrEqual(6);
    // still not a listbox — nothing has been searched for
    expect(box()).toHaveAttribute("aria-expanded", "false");
  });

  // A scroll through the suggestions starts on a row. It used to choose
  // that row the moment the finger landed; now only a press that ends where
  // it began, uncancelled, is a choice.
  describe("a scroll is not a choice", () => {
    it("ignores a press that travels, as a finger scrolling the list does", () => {
      const onSelect = vi.fn();
      render(<Harness onSelect={onSelect} />);
      fireEvent.focus(box());
      type("palm");
      const row = opts()[0];
      fireEvent.pointerDown(row, { clientX: 100, clientY: 300 });
      fireEvent.pointerMove(row, { clientX: 101, clientY: 260 });
      fireEvent.pointerUp(row, { clientX: 101, clientY: 260 });
      expect(onSelect).not.toHaveBeenCalled();
      expect(opts().length).toBeGreaterThan(0);
    });

    it("ignores a press the browser took over as a scroll", () => {
      const onSelect = vi.fn();
      render(<Harness onSelect={onSelect} />);
      fireEvent.focus(box());
      type("palm");
      const row = opts()[0];
      fireEvent.pointerDown(row);
      fireEvent.pointerCancel(row);
      fireEvent.pointerUp(row);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("still takes a tap with the wobble a thumb has", () => {
      const onSelect = vi.fn();
      render(<Harness onSelect={onSelect} />);
      fireEvent.focus(box());
      type("palm");
      const row = opts()[0];
      fireEvent.pointerDown(row, { clientX: 100, clientY: 300 });
      fireEvent.pointerUp(row, { clientX: 104, clientY: 305 });
      expect(onSelect).toHaveBeenCalledOnce();
    });

    it("does not open the search when a scroll starts on the field", () => {
      render(<Harness initial={selFromPlace(AIRPORT)} />);
      fireEvent.pointerDown(box(), { clientX: 50, clientY: 400 });
      fireEvent.pointerCancel(box());
      expect(box()).toHaveValue(displayName(selFromPlace(AIRPORT)));
      expect(document.querySelector(".cpanel")).toBeNull();
    });
  });

  it("takes a shortcut as the answer", () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    fireEvent.focus(box());
    tap(document.querySelectorAll(".cquick button")[0]);
    expect(onSelect).toHaveBeenCalledOnce();
    // the field's name, not the rate card's — same rule as any other row
    expect(box()).toHaveValue(displayName(selFromPlace(COMMON_PICKUPS[0])));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: COMMON_PICKUPS[0].name }));
  });

  it("drops the area chip when it only repeats the name", () => {
    render(<Harness />);
    fireEvent.focus(box());
    for (const btn of document.querySelectorAll(".cquick button")) {
      const area = btn.querySelector(".oarea")?.textContent;
      const name = btn.querySelector(".qn")?.textContent;
      if (area) expect(area).not.toEqual(name);
    }
    // Palm Beach is a place whose area is its own name — it must show none
    const palm = [...document.querySelectorAll(".cquick button")]
      .find((b) => b.querySelector(".qn")?.textContent === "Palm Beach");
    expect(palm?.querySelector(".oarea")).toBeNull();
  });

  it("wipes the search in one tap, back to the shortcuts", () => {
    render(<Harness />);
    fireEvent.focus(box());
    type("palm");
    expect(opts().length).toBeGreaterThan(0);
    tap(screen.getByLabelText(/clear what you typed/i));
    expect(box()).toHaveValue("");
    expect(opts()).toHaveLength(0);
    expect(document.querySelectorAll(".cquick button")).toHaveLength(COMMON_PICKUPS.length);
  });

  it("offers the typed text as an address once there is enough of it", () => {
    render(<Harness />);
    fireEvent.focus(box());
    type("zzz");
    expect(screen.queryByText(/as an address/i)).toBeNull();
    type("zzzz");
    expect(screen.getByText(/as an address/i)).toBeTruthy();
  });

  // Sixty places is every place a ride usually starts or ends at, and it
  // always will be — nobody is typing every villa on the island into a
  // TypeScript file. So the rest of Aruba comes from the geocoder, and the
  // two have to read as one list.
  describe("every address in Aruba", () => {
    it("offers what the catalog does not have, priced from where it is", async () => {
      island.results = [{
        id: "mb-address.1", name: "Sasakiweg 34", address: "Oranjestad",
        kind: "address", lat: 12.513, lon: -70.026,
      }];
      const onSelect = vi.fn();
      render(<Harness onSelect={onSelect} />);
      fireEvent.focus(box());
      type("sasakiweg");

      await waitFor(() => expect(rowNamed("Sasakiweg 34")).toBeTruthy());
      const row = rowNamed("Sasakiweg 34")!;
      expect(row.querySelector(".oa")!.textContent).toBe("Oranjestad");
      tap(row);

      // it commits like any other place, with an AREA — which is the fare
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({
        name: "Sasakiweg 34", area: "Oranjestad", custom: true,
      }));
    });

    it("keeps our row for a place we already price", async () => {
      // The geocoder's copy of a catalog hotel would fall to the km model
      // instead of the rate card — the same place at a different price.
      island.results = [
        { id: "mb-poi.1", name: "Manchebo Beach Resort", address: "Eagle Beach",
          kind: "poi", lat: 12.552, lon: -70.049 },
        { id: "mb-poi.2", name: "Manchebo Apartments", address: "Eagle Beach",
          kind: "poi", lat: 12.553, lon: -70.048 },
      ];
      render(<Harness />);
      fireEvent.focus(box());
      type("manchebo");

      await waitFor(() => expect(rowNamed("Manchebo Apartments")).toBeTruthy());
      // one row for the resort, and it is the catalog's
      const rows = screen.getAllByRole("option")
        .filter((li) => li.querySelector(".on")?.textContent === "Manchebo Beach Resort");
      expect(rows).toHaveLength(1);
      expect(rows[0].id).not.toContain("mb-");
    });

    // The exact-name check above let the same hotel through twice whenever
    // Google spelt it differently — an accent, a leading "The", or the
    // resort's full trading name.
    it("lists a hotel once however Google spells it", async () => {
      island.results = [
        { id: "g-hil", name: "Hilton Aruba Caribbean Resort & Casino", address: "J.E. Irausquin Blvd 81",
          kind: "poi", lat: 12.57, lon: -70.05 },
        { id: "g-bar", name: "Barcelo Aruba", address: "J.E. Irausquin Blvd 83",
          kind: "poi", lat: 12.57, lon: -70.05 },
        { id: "g-ritz", name: "The Ritz-Carlton, Aruba", address: "L.G. Smith Blvd 107",
          kind: "poi", lat: 12.58, lon: -70.05 },
      ];
      render(<Harness />);
      fireEvent.focus(box());
      type("aruba");

      await waitFor(() => expect(screen.getByText("Every address in Aruba · Google")).toBeTruthy());
      // no Google copy survives — each is folded into the catalog's row
      expect(screen.getAllByRole("option").filter((li) => li.id.includes("g-"))).toHaveLength(0);
      for (const name of ["Hilton Aruba", "Barceló Aruba", "The Ritz-Carlton Aruba"]) {
        expect(screen.getAllByRole("option").filter((li) => li.querySelector(".on")?.textContent === name))
          .toHaveLength(1);
      }
    });

    it("shows our row when only Google's spelling matched the search", async () => {
      // "caribbean" is in no catalog name, so without the swap the list
      // offered Google's Hilton alone — the same hotel off the rate card.
      island.results = [
        { id: "g-hil", name: "Hilton Aruba Caribbean Resort & Casino", address: "J.E. Irausquin Blvd 81",
          kind: "poi", lat: 12.57, lon: -70.05 },
      ];
      render(<Harness />);
      fireEvent.focus(box());
      type("hilton caribbean");

      await waitFor(() => expect(rowNamed("Hilton Aruba")).toBeTruthy());
      expect(rowNamed("Hilton Aruba Caribbean Resort & Casino")).toBeUndefined();
    });

    it("keeps a different place that only starts like one of ours", async () => {
      // "Palm Beach" is a beach in the catalog and the first two words of
      // a hundred other places; a beach or a town is never matched by prefix.
      island.results = [
        { id: "g-pbc", name: "Palm Beach Condos", address: "Noord",
          kind: "poi", lat: 12.58, lon: -70.04 },
      ];
      render(<Harness />);
      fireEvent.focus(box());
      type("palm beach");

      await waitFor(() => expect(rowNamed("Palm Beach Condos")).toBeTruthy());
      expect(rowNamed("Palm Beach")).toBeTruthy();
    });

    it("stops offering the guess-your-own-area form once the island answers", async () => {
      // With real coordinates above it, "pick an area from this menu" is a
      // worse answer offered next to better ones.
      island.results = [{
        id: "mb-poi.9", name: "Villa Kunuku", address: "Paradera",
        kind: "poi", lat: 12.505, lon: -69.995,
      }];
      render(<Harness />);
      fireEvent.focus(box());
      type("villa kunuku");
      await waitFor(() => expect(rowNamed("Villa Kunuku")).toBeTruthy());
      expect(screen.queryByText(/use .* as an address/i)).toBeNull();
    });

    it("still offers it when the island cannot be searched at all", async () => {
      island.results = [];
      render(<Harness />);
      fireEvent.focus(box());
      type("villa kunuku");
      await waitFor(() => expect(screen.getByText(/use .* as an address/i)).toBeInTheDocument());
    });
  });

  // A search that failed is not a search that found nothing. With the
  // island unsearchable only the catalog was looked at, and the empty row
  // has to say so rather than tell the traveller their street is not here.
  it("does not report a failed island search as no results", async () => {
    island.status = "network";
    render(<Harness />);
    fireEvent.focus(box());
    // three letters: enough to search the island, too few for the "use it
    // as an address" row, so the empty row is what answers
    type("qwx");
    const empty = () => document.querySelector(".cempty:not(.csearching)")?.textContent ?? "";
    await waitFor(() => expect(empty()).toMatch(/address search is offline, so only our own list was checked/i));
    expect(empty()).not.toMatch(/nothing on the island matches/i);
  });

  it("says nothing matches only when the island was actually searched", async () => {
    island.status = "empty";
    render(<Harness />);
    fireEvent.focus(box());
    type("qwx");
    const empty = () => document.querySelector(".cempty:not(.csearching)")?.textContent ?? "";
    await waitFor(() => expect(empty()).toMatch(/nothing on the island matches “qwx”/i));
  });
});
