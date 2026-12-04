// @vitest-environment node
import { describe, it, expect } from "vitest";
import { Droplets, Sparkles, Waves, Zap } from "lucide-react";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";
import {
  TREATMENT_CATEGORY_FALLBACK_ICON,
  getTreatmentCategoryIcon,
} from "@/lib/landing/treatment-category-icons";

/**
 * משימה 20.10 (החלק הראשון של 20.17) — מיפוי אייקונים לקטגוריות תפריט הטיפולים:
 * כל id ב-TREATMENT_MENU ממופה, וה-fallback ל-Sparkles עובד ל-id לא מוכר.
 */
describe("treatment-category-icons", () => {
  it("maps the expected icon to each known category id", () => {
    expect(getTreatmentCategoryIcon("laser-hair")).toBe(Zap);
    expect(getTreatmentCategoryIcon("body-contouring")).toBe(Waves);
    expect(getTreatmentCategoryIcon("advanced-skin")).toBe(Sparkles);
    expect(getTreatmentCategoryIcon("peeling-care")).toBe(Droplets);
  });

  it("maps every TREATMENT_MENU category id to a defined icon", () => {
    expect(TREATMENT_MENU.length).toBeGreaterThan(0);
    for (const category of TREATMENT_MENU) {
      const icon = getTreatmentCategoryIcon(category.id);
      expect(icon, `missing icon for category "${category.id}"`).toBeDefined();
      expect(icon).not.toBeNull();
    }
  });

  it("falls back to Sparkles for an unknown category id", () => {
    expect(TREATMENT_CATEGORY_FALLBACK_ICON).toBe(Sparkles);
    expect(getTreatmentCategoryIcon("does-not-exist")).toBe(Sparkles);
    expect(getTreatmentCategoryIcon("")).toBe(Sparkles);
  });

  it("does not resolve Object.prototype keys as icons", () => {
    expect(getTreatmentCategoryIcon("constructor")).toBe(Sparkles);
    expect(getTreatmentCategoryIcon("__proto__")).toBe(Sparkles);
    expect(getTreatmentCategoryIcon("toString")).toBe(Sparkles);
  });
});
