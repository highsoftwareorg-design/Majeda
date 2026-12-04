import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AboutSection } from "@/components/landing/AboutSection";
import { SECTION_IMAGES } from "@/lib/landing/section-images";

const BODY =
  "מג'ידה Beauté Center היא מרפאת יופי וטיפוח בוטיקית, המשלבת מקצועיות, טכנולוגיה מתקדמת ויחס אישי חם. הצוות שלנו מלווה כל לקוחה לאורך המסע שלה — מהייעוץ הראשוני ועד לתוצאות הרצויות — תוך שמירה על סטנדרטים גבוהים של בטיחות, היגיינה ושירות.";

// שמות ותפקידים שהוסרו מהסקשן (משימה 20.8) — אסור שיופיעו שוב.
const REMOVED_NAMES = ["מג'ידה כהן", "נור חדאד", "יעל אברהם"];
const REMOVED_ROLES = ["מייסדת ומטפלת ראשית", "קוסמטיקאית רפואית", "מטפלת הסרת שיער ופנים"];

describe("AboutSection", () => {
  it("renders the Hebrew heading 'אודות המרפאה' (no 'והצוות')", () => {
    render(<AboutSection />);
    const heading = screen.getByRole("heading", { level: 2, name: "אודות המרפאה" });
    expect(heading).toBeInTheDocument();
  });

  it("renders the body text describing the clinic", () => {
    render(<AboutSection />);
    expect(screen.getByText(/מרפאת יופי וטיפוח בוטיקית/)).toBeInTheDocument();
  });

  it("keeps the exact body paragraph", () => {
    const { container } = render(<AboutSection />);
    const p = container.querySelector("[data-about-copy] p.measure-prose");
    expect(p?.textContent?.replace(/\s+/g, " ").trim()).toBe(BODY);
  });
});

describe("AboutSection — team list removed (20.8/20.9)", () => {
  it("has no team markers in the DOM", () => {
    const { container } = render(<AboutSection />);
    for (const sel of [
      "[data-about-team]",
      "[data-about-member]",
      "[data-placeholder]",
      "[data-about-portrait]",
    ]) {
      expect(container.querySelector(sel), sel).toBeNull();
    }
    expect(container.querySelectorAll("ul li, h3")).toHaveLength(0);
  });

  it("renders none of the removed names or roles in the HTML", () => {
    const { container } = render(<AboutSection />);
    const html = container.innerHTML;
    for (const name of REMOVED_NAMES) expect(html).not.toContain(name);
    for (const role of REMOVED_ROLES) expect(html).not.toContain(role);
  });

  it("does not contain the TEAM_MEMBERS list or the removed names in the source (comments excluded)", () => {
    // vitest רץ מסוף הפרויקט (cwd = שורש הריפו).
    const src = readFileSync(
      resolve(process.cwd(), "components/landing/AboutSection.tsx"),
      "utf8"
    )
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toContain("TEAM_MEMBERS");
    for (const name of REMOVED_NAMES) expect(src).not.toContain(name);
    for (const role of REMOVED_ROLES) expect(src).not.toContain(role);
  });

  it("has exactly one image: the atmosphere image from SECTION_IMAGES.about, and no other <img>", () => {
    const { container } = render(<AboutSection />);
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toHaveAttribute("alt", SECTION_IMAGES.about.alt);
    expect(imgs[0].closest('[data-landing-image="about"]')).not.toBeNull();
    expect(container.querySelectorAll("picture, source, svg[role='img']")).toHaveLength(0);
  });

  it("has no leftover second-row grid classes (no empty gap on desktop)", () => {
    const { container } = render(<AboutSection />);
    const section = container.querySelector("section#about")!;
    expect(section.innerHTML).not.toMatch(/row-start-2|row-span-2/);
  });
});

describe("AboutSection — heading outline", () => {
  it("has a valid heading outline: one h2 labelling the section, no h3 or deeper", () => {
    const { container } = render(<AboutSection />);
    const section = container.querySelector("section#about")!;
    const h2s = section.querySelectorAll("h2");
    expect(h2s).toHaveLength(1);
    expect(section.getAttribute("aria-labelledby")).toBe(h2s[0].id);
    expect(section.querySelectorAll("h1, h3, h4, h5, h6")).toHaveLength(0);
  });
});
