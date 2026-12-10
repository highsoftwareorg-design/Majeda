import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * משימה 22.26 — reduced-motion (jsdom).
 * matchMedia מדומה: (prefers-reduced-motion: reduce) -> state.reduce, no-preference -> !state.reduce.
 * תחת reduce: אין inline opacity/transform/will-change/transition על יעדי האנימציה, אין ScrollTrigger.
 * data-reduce-motion על <html> (לפני mount ובזמן ריצה) עוצר הכול. בדיקות מקור ל-TreatmentCard ול-tokens.css.
 * הערה: vitest רק דרך PowerShell.
 */
const mq = vi.hoisted(() => {
  const state = { reduce: true };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      // "no-preference" נבדק קודם: "prefers-reduced-motion" עצמו מכיל את המחרוזת "reduce"
      matches: query.includes("no-preference") ? !state.reduce : query.includes("reduce") ? state.reduce : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  return state;
});

import { ScrollTrigger } from "gsap/ScrollTrigger";
import { LandingMotion } from "@/components/landing/LandingMotion";
import { Hero } from "@/components/landing/Hero";
import { AboutSection } from "@/components/landing/AboutSection";
import { TreatmentMenuSection } from "@/components/landing/TreatmentMenuSection";
import { ContactInfoSection } from "@/components/landing/ContactInfoSection";
import { haltLandingMotion, LANDING_MOTION_HALT_ATTR } from "@/lib/motion/landing-motion";

// פוליפיל מקומי (אם חסר) — לא גלובלי
beforeEach(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

const TARGETS =
  "[data-hero-media], [data-hero-word], [data-hero-rule], [data-hero-promise], [data-hero-cta], [data-hero-image], [data-reveal], [data-reveal-section], .rule-gilded, [data-landing-image], [data-landing-image] *";
const INLINE_MOTION = /opacity|transform|translate|scale|will-change|transition/;

const realRect = Element.prototype.getBoundingClientRect;
function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 360, width: 360, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

function renderPage() {
  return render(
    <main dir="rtl" lang="he" style={{ direction: "rtl" }}>
      <LandingMotion />
      <Hero />
      <AboutSection />
      <TreatmentMenuSection />
      <ContactInfoSection />
    </main>,
  );
}

function inlineOffenders(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>(TARGETS))
    .map((el) => el.getAttribute("style") ?? "")
    .filter((s) => INLINE_MOTION.test(s));
}

beforeEach(() => {
  // Hero בראש הדף; כל השאר מתחת לקו הגלילה (כך שבמצב no-preference היה מוחל מצב התחלה)
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.matches?.("[data-hero], [data-landing-image='hero']")) return rect(0, 700);
    return rect(4000, 400);
  };
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  mq.reduce = true;
  document.documentElement.removeAttribute(LANDING_MOTION_HALT_ATTR);
  ScrollTrigger.getAll().forEach((t) => t.kill());
  vi.restoreAllMocks();
});

describe("LandingMotion — prefers-reduced-motion: reduce (task 22.26)", () => {
  it("matchMedia mock reports reduce=true and no-preference=false", () => {
    expect(window.matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(true);
    expect(window.matchMedia("(prefers-reduced-motion: no-preference)").matches).toBe(false);
  });

  it("page renders all animation targets (sanity)", () => {
    const { container, unmount } = renderPage();
    expect(container.querySelector("[data-hero-cta]")).not.toBeNull();
    expect(container.querySelectorAll("[data-hero-word]").length).toBeGreaterThan(0);
    expect(container.querySelectorAll("[data-reveal]").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".rule-gilded").length).toBeGreaterThan(0);
    expect(container.querySelectorAll("[data-landing-image]").length).toBeGreaterThan(0);
    unmount();
  });

  it("under reduce: no inline opacity/transform/will-change/transition on any animation target", () => {
    const { container, unmount } = renderPage();
    expect(inlineOffenders(container)).toEqual([]);
    unmount();
  });

  it("under reduce: no ScrollTrigger is created", () => {
    const { unmount } = renderPage();
    expect(ScrollTrigger.getAll().length).toBe(0);
    unmount();
  });

  it("under reduce: the hero CTA and h1 have no inline style at all", () => {
    const { container, unmount } = renderPage();
    expect(container.querySelector("[data-hero-cta]")!.getAttribute("style")).toBeNull();
    expect(container.querySelector("h1")!.getAttribute("style")).toBeNull();
    unmount();
  });

  it("control: under no-preference the same page DOES get inline motion state and ScrollTriggers (test is sensitive)", () => {
    mq.reduce = false;
    const { container, unmount } = renderPage();
    expect(inlineOffenders(container).length).toBeGreaterThan(0);
    expect(ScrollTrigger.getAll().length).toBeGreaterThan(0);
    unmount();
  });

  it("data-reduce-motion on <html> before mount stops everything even with no-preference", () => {
    mq.reduce = false;
    document.documentElement.setAttribute(LANDING_MOTION_HALT_ATTR, "true");
    const { container, unmount } = renderPage();
    expect(inlineOffenders(container)).toEqual([]);
    expect(ScrollTrigger.getAll().length).toBe(0);
    unmount();
  });

  it("data-reduce-motion added at runtime reverts all inline motion state and ScrollTriggers", async () => {
    mq.reduce = false;
    const { container, unmount } = renderPage();
    expect(inlineOffenders(container).length).toBeGreaterThan(0);
    haltLandingMotion();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(inlineOffenders(container)).toEqual([]);
    expect(ScrollTrigger.getAll().length).toBe(0);
    unmount();
  });
});

describe("reduce branches in source (task 22.26)", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

  it("TreatmentCard: transitions have motion-reduce:transition-none and hover movement is motion-safe only", () => {
    const src = read("components/landing/TreatmentCard.tsx");
    expect(src).toMatch(/motion-reduce:transition-none/);
    expect(src).toMatch(/motion-reduce:after:transition-none/);
    expect(src).toMatch(/motion-safe:hover:\[transform:translateY\(-4px\)\]/);
    expect(src).toMatch(/motion-safe:focus-visible:\[transform:translateY\(-4px\)\]/);
    // אין hover/focus-visible עם transform/scale/translate ללא motion-safe
    const bare = src.match(/(^|[\s"'`])(?:hover|focus-visible):(?:\[transform|scale|-?translate)/g);
    expect(bare).toBeNull();
  });

  it("tokens.css: frame-zoom and hover-gilded-line have a prefers-reduced-motion: reduce branch", () => {
    const css = read("styles/tokens.css");
    const block = (name: string) => {
      const start = css.indexOf(`@utility ${name}`);
      expect(start, name).toBeGreaterThan(-1);
      const next = css.indexOf("@utility ", start + 1);
      return css.slice(start, next === -1 ? css.length : next);
    };
    expect(block("frame-zoom")).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition:\s*none[\s\S]*transform:\s*none/,
    );
    expect(block("hover-gilded-line")).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition:\s*none/);
  });

  it("tokens.css: html[data-reduce-motion] disables transitions globally", () => {
    const css = read("styles/tokens.css");
    expect(css).toMatch(/html\[data-reduce-motion\]:not\(\[data-reduce-motion="false"\]\) \*/);
    expect(css).toMatch(/transition(-duration)?:\s*(none|0s)/);
  });
});
