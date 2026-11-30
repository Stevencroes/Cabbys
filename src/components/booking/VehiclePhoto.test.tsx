// The car step's thumbnails are 88px at most, and fetched the 1100px fleet
// photo the landing cards draw at 350. They list both sizes now, with the
// slot's real width, so the browser takes the 720px cut.
import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import VehiclePhoto from "./VehiclePhoto";
import { VEHICLES } from "../../data/vehicles";

describe("VehiclePhoto", () => {
  it("offers the 720px cut at the thumbnail's own width", () => {
    const v = VEHICLES[0];
    const { container } = render(<VehiclePhoto vehicle={v} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("srcset")).toBe(v.photoSrcSet);
    expect(img.getAttribute("srcset")).toMatch(/-720\.webp\S* 720w/);
    // a width, not "100vw": with no sizes the browser assumes the viewport
    // and picks the 1100 on every phone
    expect(img.getAttribute("sizes")).toBe("88px");
    // the 1100 stays the src, for anything that ignores srcset
    expect(img.getAttribute("src")).toBe(v.photo);
  });
});
