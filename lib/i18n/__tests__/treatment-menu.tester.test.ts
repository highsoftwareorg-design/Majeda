/**
 * משימה 25.8 (tester) — שלמות ודיוק של קטלוג הטיפולים הדו-לשוני.
 */
import { describe, it, expect } from "vitest";

import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";
import { getLocalizedMenu } from "@/lib/i18n/treatment-menu";
import { treatmentMenuAr } from "@/lib/i18n/ar/treatment-menu";
import { treatmentMenuHe } from "@/lib/i18n/he/treatment-menu";

const ARABIC_RE = /[؀-ۿ]/;
const HEBREW_RE = /[֐-׿]/;

const ALL_ITEMS = TREATMENT_MENU.flatMap((c) => c.items);

describe("25.8 — source menu sanity", () => {
  it("has categories and unique treatment names", () => {
    expect(TREATMENT_MENU.length).toBeGreaterThan(0);
    const names = ALL_ITEMS.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe.each(["ar", "he"] as const)("25.8 — localized menu structure (%s)", (lang) => {
  const menu = getLocalizedMenu(lang);

  it("keeps same category count, order and ids as the source", () => {
    expect(menu.map((c) => c.id)).toEqual(TREATMENT_MENU.map((c) => c.id));
  });

  it("treatment names are identical to the source (never translated)", () => {
    expect(menu.map((c) => c.items.map((i) => i.name))).toEqual(
      TREATMENT_MENU.map((c) => c.items.map((i) => i.name)),
    );
  });

  it("device names are identical to the source (including absent ones)", () => {
    expect(menu.map((c) => c.items.map((i) => i.device))).toEqual(
      TREATMENT_MENU.map((c) => c.items.map((i) => i.device)),
    );
  });

  it("returns a stable reference between calls", () => {
    expect(getLocalizedMenu(lang)).toBe(menu);
  });

  it("does not mutate the source menu", () => {
    expect(TREATMENT_MENU[0].title).toMatch(HEBREW_RE);
    expect(TREATMENT_MENU[0].items[0].description).toMatch(HEBREW_RE);
  });
});

describe("25.8 — Arabic overlay completeness", () => {
  it("every category has a non-empty Arabic title and no extra/missing category keys", () => {
    expect(Object.keys(treatmentMenuAr.categories).sort()).toEqual(TREATMENT_MENU.map((c) => c.id).sort());
    for (const c of TREATMENT_MENU) {
      const t = treatmentMenuAr.categories[c.id as keyof typeof treatmentMenuAr.categories];
      expect(t, c.id).toBeTruthy();
      expect(t, c.id).toMatch(ARABIC_RE);
      expect(t, c.id).not.toMatch(HEBREW_RE);
    }
  });

  it("descriptions keys equal exactly the source treatment names (no extra, no missing)", () => {
    expect(Object.keys(treatmentMenuAr.descriptions).sort()).toEqual(ALL_ITEMS.map((i) => i.name).sort());
  });

  it("every treatment has an Arabic description with no Hebrew letters", () => {
    for (const item of ALL_ITEMS) {
      const d = treatmentMenuAr.descriptions[item.name];
      expect(d, item.name).toBeTruthy();
      expect(d, item.name).toMatch(ARABIC_RE);
      expect(d, item.name).not.toMatch(HEBREW_RE);
      expect(d, item.name).not.toBe(item.description);
    }
  });

  it("localized Arabic menu exposes the Arabic text (no Hebrew fallback leaked)", () => {
    for (const c of getLocalizedMenu("ar")) {
      expect(c.title).not.toMatch(HEBREW_RE);
      for (const i of c.items) {
        expect(i.description).not.toMatch(HEBREW_RE);
        expect(i.description).toBe(treatmentMenuAr.descriptions[i.name]);
      }
    }
  });

  it("Latin brand/tech terms present in the Hebrew description survive in Arabic where expected", () => {
    const dekaAgain = ALL_ITEMS.find((i) => i.name === "דקה אגיין")!;
    expect(dekaAgain.description).toContain("Nd:YAG");
    expect(treatmentMenuAr.descriptions[dekaAgain.name]).toContain("Nd:YAG");
  });
});

describe("25.8 — Hebrew overlay equals the source", () => {
  it("categories and descriptions are identical to the source", () => {
    for (const c of TREATMENT_MENU) {
      expect(treatmentMenuHe.categories[c.id as keyof typeof treatmentMenuHe.categories]).toBe(c.title);
      for (const i of c.items) expect(treatmentMenuHe.descriptions[i.name]).toBe(i.description);
    }
    expect(Object.keys(treatmentMenuHe.descriptions).length).toBe(ALL_ITEMS.length);
  });

  it("getLocalizedMenu('he') deep-equals TREATMENT_MENU", () => {
    expect(getLocalizedMenu("he")).toEqual(TREATMENT_MENU);
  });
});
