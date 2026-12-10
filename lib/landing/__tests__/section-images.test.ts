import { describe, it, expect } from "vitest";
import { SECTION_IMAGES } from "@/lib/landing/section-images";
import { STOCK_IMAGES } from "@/lib/landing/stock-images";

/** משימה 22.7 — סקשן האודות ללא תמונה והמפריד נמחק: נשאר רק תמונת הטיפולים. */
describe("SECTION_IMAGES (22.7)", () => {
  it("has only the treatments key", () => {
    expect(Object.keys(SECTION_IMAGES)).toEqual(["treatments"]);
  });

  it("treatments points to the 2.19 stock data source", () => {
    expect(SECTION_IMAGES.treatments).toBe(STOCK_IMAGES.treatmentSkincareTextures);
  });
});
