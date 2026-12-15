/**
 * 22.25 — בדיקות מחלקות CSS של כרטיס הטיפול (CSS בלבד, ללא JS):
 * - hover/focus-visible: הרמה (translateY -4px) וצל רך דרך ::after (opacity), מעבר border/color/transform.
 * - כל תנועה תחת motion-safe:, מעבר מוסר תחת motion-reduce:, ללא transition-all.
 * - ללא תמונות ו-zoom בכרטיסים (OQ-22.5); ה-zoom 1.04 נשאר רק ב-frame-zoom (ועטוף ב-reduce).
 */
import fs from "fs";
import path from "path";
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithLang } from "@/lib/i18n/test-utils";
import userEvent from "@testing-library/user-event";
import { TreatmentCard } from "@/components/landing/TreatmentCard";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";

const root = path.resolve(__dirname, "..", "..", "..");
const tokensCss = fs.readFileSync(path.join(root, "styles", "tokens.css"), "utf8");

const CATEGORY = TREATMENT_MENU[0];
const ITEM = CATEGORY.items.find((i) => i.device) ?? CATEGORY.items[0];

function renderCard(onSelect = vi.fn()) {
  renderWithLang(
    <ul>
      <TreatmentCard item={ITEM} category={CATEGORY} onSelect={onSelect} />
    </ul>,
    "he",
  );
  return screen.getByRole("button");
}

function classes(el: HTMLElement): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

describe("TreatmentCard — 22.25 מחלקות hover/focus", () => {
  it("renders without images and without any zoom on the card", () => {
    const button = renderCard();
    expect(button.closest("li")?.querySelector("img")).toBeNull();
    expect(classes(button).some((c) => c.includes("scale"))).toBe(false);
  });

  it("lifts the card by -4px on hover and focus-visible, only under motion-safe", () => {
    const cls = classes(renderCard());
    expect(cls).toContain("motion-safe:hover:[transform:translateY(-4px)]");
    expect(cls).toContain("motion-safe:focus-visible:[transform:translateY(-4px)]");
    // אין הרמה לא-מוגנת: כל מחלקת transform ב-hover/focus חייבת להיות תחת motion-safe:
    const unguarded = cls.filter((c) => /^(hover|focus-visible):\[transform/.test(c));
    expect(unguarded).toEqual([]);
  });

  it("shows the soft shadow through ::after opacity (no box-shadow animation)", () => {
    const cls = classes(renderCard());
    expect(cls).toContain("after:content-['']");
    expect(cls).toContain("after:opacity-0");
    expect(cls).toContain("after:shadow-lift");
    expect(cls).toContain("hover:after:opacity-100");
    expect(cls).toContain("focus-visible:after:opacity-100");
    expect(cls.some((c) => c.includes("box-shadow") || c.startsWith("shadow-") || c.startsWith("hover:shadow"))).toBe(false);
  });

  it("changes border color on hover and focus-visible", () => {
    const cls = classes(renderCard());
    expect(cls).toContain("hover:border-gold-dark");
    expect(cls).toContain("focus-visible:border-gold-dark");
  });

  it("transitions only transform, border-color and color with the card duration and luxe easing", () => {
    const cls = classes(renderCard());
    expect(cls).toContain("transition-[transform,border-color,color]");
    expect(cls).toContain("duration-(--duration-card)");
    expect(cls).toContain("ease-luxe");
    expect(cls.some((c) => c === "transition-all" || c.startsWith("transition-[all"))).toBe(false);
  });

  it("disables movement and transitions under reduced motion", () => {
    const cls = classes(renderCard());
    expect(cls).toContain("motion-reduce:transition-none");
    expect(cls).toContain("motion-reduce:after:transition-none");
  });

  it("keeps the 44px touch target and the focus ring", () => {
    const cls = classes(renderCard());
    expect(cls).toContain("min-h-11");
    expect(cls).toContain("focus-visible:outline-2");
    expect(cls).toContain("focus-visible:outline-gold-dark");
  });

  it("calls onSelect with item and category on click", async () => {
    const onSelect = vi.fn();
    const button = renderCard(onSelect);
    await userEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith(ITEM, CATEGORY);
  });
});

describe("tokens.css — frame-zoom (הזום היחיד באתר, על תמונת האווירה בלבד)", () => {
  const start = tokensCss.indexOf("@utility frame-zoom");
  const block = tokensCss.slice(start, tokensCss.indexOf("@utility hover-gilded-line"));

  it("scales the frame media to exactly 1.04", () => {
    expect(start).toBeGreaterThan(-1);
    expect(block).toMatch(/transform:\s*scale\(1\.04\)/);
    expect(block.match(/scale\(/g)?.length).toBe(1);
  });

  it("resets the zoom and transition inside prefers-reduced-motion", () => {
    const rm = block.slice(block.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(rm).toMatch(/transition:\s*none/);
    expect(rm).toMatch(/transform:\s*none/);
  });
});
