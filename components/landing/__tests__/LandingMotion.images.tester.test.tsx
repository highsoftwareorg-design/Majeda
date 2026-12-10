import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, act } from "@testing-library/react";

/**
 * Tester — task 2.22 independent checks (jsdom):
 * 1. matchMedia stub diagnosis: the exact query GSAP passes contains "reduce", so the
 *    pre-2.22 stub (reduce-first) inverted the branches. Truth table old vs new.
 * 2. Halt *mid-reveal* (clip tween running) and *mid-parallax* → no inline transform /
 *    clip-path / will-change / opacity:0 on any image node, 0 extra ScrollTriggers.
 * 3. focusin on a still-clipped image container settles it (clip-path removed).
 */
const mq = vi.hoisted(() => {
  const state = { reduce: false };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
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

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { LandingMotion } from "@/components/landing/LandingMotion";
import { Hero } from "@/components/landing/Hero";
import { AboutSection } from "@/components/landing/AboutSection";
import { haltLandingMotion, LANDING_MOTION_HALT_ATTR } from "@/lib/motion/landing-motion";

const NO_PREF = "(prefers-reduced-motion: no-preference)";
const REDUCE = "(prefers-reduced-motion: reduce)";
const oldStub = (q: string, reduce: boolean) =>
  q.includes("reduce") ? reduce : q.includes("no-preference") ? !reduce : false;
const newStub = (q: string, reduce: boolean) =>
  q.includes("no-preference") ? !reduce : q.includes("reduce") ? reduce : false;

const realRect = Element.prototype.getBoundingClientRect;
let imagesTop = 4000;
function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 360, width: 360, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

/** תחליף מינימלי לסקשן הטיפולים (משימה 22.23: בתוך DOM ה-hydration, לא Suspense) — אותו מבנה תמונה. */
function FakeTreatmentsImage() {
  return (
    <section data-treatments data-reveal-section>
      <div
        data-landing-image="treatments"
        data-reveal="media"
        className="frame-zoom relative aspect-landscape overflow-hidden"
      >
        <div data-landing-parallax className="absolute inset-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/stock/x.webp" alt="תמונת בדיקה" />
        </div>
      </div>
    </section>
  );
}

function renderPage() {
  return render(
    <main dir="rtl" lang="he">
      <LandingMotion />
      <Hero />
      <FakeTreatmentsImage />
      <AboutSection />
    </main>,
  );
}
const INLINE_MOTION = /transform|translate|scale|clip-path|will-change|opacity:\s*0[;\s]|visibility:\s*hidden/;
const imageNodes = (c: HTMLElement) =>
  Array.from(c.querySelectorAll<HTMLElement>("[data-landing-image], [data-landing-image] *"));
const styled = (c: HTMLElement) =>
  imageNodes(c)
    .map((el) => el.getAttribute("style") ?? "")
    .filter((s) => INLINE_MOTION.test(s));

beforeEach(() => {
  imagesTop = 4000;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.matches?.("[data-hero], [data-landing-image='hero']")) return rect(0, 700);
    if (this.matches?.("[data-landing-image]")) return rect(imagesTop, 400);
    return rect(0, 0);
  };
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  mq.reduce = false;
  document.documentElement.removeAttribute(LANDING_MOTION_HALT_ATTR);
  vi.restoreAllMocks();
});

/** Brings the images into view and lets ScrollTrigger fire the once-only section onEnter. */
async function scrollImagesIntoView(waitMs = 300) {
  imagesTop = 100;
  await act(async () => {
    ScrollTrigger.refresh();
    ScrollTrigger.update();
    window.dispatchEvent(new Event("scroll"));
    await new Promise((r) => setTimeout(r, waitMs));
  });
}

describe("tester 2.22 — matchMedia stub diagnosis", () => {
  it("the GSAP no-preference query contains the substring 'reduce'", () => {
    expect(NO_PREF.includes("reduce")).toBe(true);
  });
  it("old stub inverted the no-preference branch; new stub does not", () => {
    // old: the no-preference branch matched when the test said "reduce", and not otherwise
    expect(oldStub(NO_PREF, true)).toBe(true);
    expect(oldStub(NO_PREF, false)).toBe(false);
    // new: correct
    expect(newStub(NO_PREF, true)).toBe(false);
    expect(newStub(NO_PREF, false)).toBe(true);
    expect(newStub(REDUCE, true)).toBe(true);
    expect(newStub(REDUCE, false)).toBe(false);
    expect(newStub("(min-width: 64rem)", false)).toBe(false);
  });
  it("with the new stub, no-preference really runs the branch and reduce really does not", () => {
    mq.reduce = true;
    const base = ScrollTrigger.getAll().length;
    const a = renderPage();
    expect(ScrollTrigger.getAll().length).toBe(base);
    a.unmount();
    mq.reduce = false;
    const b = renderPage();
    expect(ScrollTrigger.getAll().length).toBeGreaterThan(base);
    b.unmount();
    expect(ScrollTrigger.getAll().length).toBe(base);
  });
});

describe("tester 2.22 — runtime halt", () => {
  it("before reveal: media starts at opacity 0 / y 16, parallax layers carry will-change", () => {
    const { container, unmount } = renderPage();
    const w = container.querySelector<HTMLElement>('[data-landing-image="treatments"]')!;
    expect(w.style.opacity).toBe("0");
    expect(w.style.transform).toMatch(/translate\(0px,\s*16px\)/);
    expect(w.style.clipPath).toBe(""); // 22.23: אין clip על תמונות
    const willChange = imageNodes(container).filter((el) => el.style.willChange);
    // parallax layers (2 here: hero, treatments) + מכל הרקע של ה-Hero בזמן הרצף בלבד (משימה 22.22)
    expect(willChange.every((el) => el.hasAttribute("data-landing-parallax") || el.hasAttribute("data-hero-image"))).toBe(true);
    expect(willChange.filter((el) => el.hasAttribute("data-landing-parallax")).length).toBe(2);
    expect(willChange.length).toBe(3);
    unmount();
  });

  it("halt mid-reveal leaves no inline motion styles, images visible, ScrollTriggers back to base", async () => {
    const base = ScrollTrigger.getAll().length;
    const { container, unmount } = renderPage();
    await scrollImagesIntoView(300);
    const treatments = container.querySelector<HTMLElement>('[data-landing-image="treatments"]')!;
    // genuinely mid-reveal: the media tween (0.9s) is running, opacity between 0 and 1
    expect(gsap.isTweening(treatments)).toBe(true);
    expect(treatments.style.opacity).not.toBe("");
    expect(treatments.style.opacity).not.toBe("1");

    await act(async () => {
      haltLandingMotion();
      await Promise.resolve();
    });
    expect(styled(container)).toEqual([]);
    expect(ScrollTrigger.getAll().length).toBe(base);
    for (const el of container.querySelectorAll<HTMLElement>("[data-landing-image]")) {
      expect(el.style.clipPath).toBe("");
      expect(el.style.opacity).toBe("");
    }
    unmount();
  });

  it("the media reveal finishes and settles: no inline opacity / transform left after the section timeline", async () => {
    const { container, unmount } = renderPage();
    await scrollImagesIntoView(1200); // 0.9s media tween + margin
    const treatments = container.querySelector<HTMLElement>('[data-landing-image="treatments"]')!;
    expect(gsap.isTweening(treatments)).toBe(false);
    expect(treatments.style.opacity).toBe("");
    expect(treatments.style.transform).toBe("");
    unmount();
  });

  it("focusin inside a still-hidden image container settles it immediately", () => {
    const { container, unmount } = renderPage();
    const treatments = container.querySelector<HTMLElement>('[data-landing-image="treatments"]')!;
    expect(treatments.style.opacity).toBe("0");
    const probe = document.createElement("button");
    probe.textContent = "בדיקה";
    treatments.appendChild(probe);
    act(() => probe.focus());
    expect(treatments.style.transform).toBe("");
    expect(treatments.style.opacity).toBe("");
    probe.remove();
    unmount();
  });
});
