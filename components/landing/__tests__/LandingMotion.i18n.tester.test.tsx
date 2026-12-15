/**
 * משימה 25.11 (tester) — בדיקות התנועה (reduced-motion, ללא JS) בשתי השפות, על העמוד המלא
 * הנעטף ב-PublicI18nShell (כמו app/page.tsx). וריאנטים של LandingMotion.reduced-motion / no-js.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { ScrollTrigger } from "gsap/ScrollTrigger";

const mq = vi.hoisted(() => {
  const state = { reduce: true };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("no-preference")
        ? !state.reduce
        : query.includes("reduce")
          ? state.reduce
          : query.includes("min-width"),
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

import Home from "@/app/page";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { haltLandingMotion, LANDING_MOTION_HALT_ATTR } from "@/lib/motion/landing-motion";

const TARGETS =
  "[data-hero-media], [data-hero-word], [data-hero-rule], [data-hero-promise], [data-hero-cta], [data-hero-image], [data-reveal], [data-reveal-section], .rule-gilded, [data-landing-image], [data-landing-image] *";
const INLINE_MOTION = /opacity|transform|translate|scale|will-change|transition/;

const realRect = Element.prototype.getBoundingClientRect;
function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 360, width: 360, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

beforeEach(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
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
});

function offenders(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>(TARGETS))
    .map((el) => el.getAttribute("style") ?? "")
    .filter((s) => INLINE_MOTION.test(s));
}

function hiddenReason(el: Element): string | null {
  for (let n: Element | null = el; n; n = n.parentElement) {
    const style = n.getAttribute("style") ?? "";
    if (/opacity\s*:\s*0(?![.\d])/.test(style)) return "opacity:0";
    if (/visibility\s*:\s*hidden/.test(style)) return "visibility:hidden";
    if (/display\s*:\s*none/.test(style)) return "display:none";
    if (n.hasAttribute("hidden")) return "hidden attr";
  }
  return null;
}

describe.each(["ar", "he"] as const)("LandingMotion בדף המלא — שפה %s", (lang) => {
  describe("prefers-reduced-motion: reduce", () => {
    it("אין inline motion על יעדי האנימציה ואין ScrollTrigger", () => {
      const { container, unmount } = renderWithLang(<Home />, lang);
      expect(container.querySelector("[data-hero-cta]")).not.toBeNull();
      expect(container.querySelectorAll("[data-reveal]").length).toBeGreaterThan(0);
      expect(offenders(container)).toEqual([]);
      expect(ScrollTrigger.getAll().length).toBe(0);
      expect(container.querySelector("h1")!.getAttribute("style")).toBeNull();
      expect(container.querySelector("[data-hero-cta]")!.getAttribute("style")).toBeNull();
      unmount();
    });

    it("בקרה: תחת no-preference יש inline motion ו-ScrollTriggers (הבדיקה רגישה)", () => {
      mq.reduce = false;
      const { container, unmount } = renderWithLang(<Home />, lang);
      expect(offenders(container).length).toBeGreaterThan(0);
      expect(ScrollTrigger.getAll().length).toBeGreaterThan(0);
      unmount();
    });

    it("data-reduce-motion לפני mount עוצר הכול", () => {
      mq.reduce = false;
      document.documentElement.setAttribute(LANDING_MOTION_HALT_ATTR, "true");
      const { container, unmount } = renderWithLang(<Home />, lang);
      expect(offenders(container)).toEqual([]);
      expect(ScrollTrigger.getAll().length).toBe(0);
      unmount();
    });

    it("haltLandingMotion בזמן ריצה מחזיר את כל המצב", async () => {
      mq.reduce = false;
      const { container, unmount } = renderWithLang(<Home />, lang);
      expect(offenders(container).length).toBeGreaterThan(0);
      haltLandingMotion();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
      expect(offenders(container)).toEqual([]);
      expect(ScrollTrigger.getAll().length).toBe(0);
      unmount();
    });
  });

  describe("ללא JS (DOM הרינדור הראשוני)", () => {
    it("אף אלמנט תוכן אינו מוסתר ב-inline style/hidden, מלבד span התזמור", () => {
      mq.reduce = false;
      const { container, unmount } = renderWithLang(<Home />, lang);
      // אין אנימציות פעילות במצב ה-SSR; מנקים את ה-inline שה-JS הוסיף כדי לדמות את ה-HTML ההתחלתי.
      haltLandingMotion();
      const hidden = Array.from(container.querySelectorAll("[hidden]")).filter(
        (e) => !e.hasAttribute("data-landing-motion"),
      );
      expect(hidden.map((e) => e.tagName)).toEqual([]);
      const h1 = container.querySelector("h1")!;
      expect(hiddenReason(h1)).toBeNull();
      expect(container.querySelectorAll("[data-landing-motion][hidden]")).toHaveLength(1);
      unmount();
    });
  });
});

describe("SSR (ללא JS) של העמוד המלא — ערבית", () => {
  const html = renderToString(<Home />);
  const doc = document.implementation.createHTMLDocument("ssr");
  doc.body.innerHTML = html;

  it("אין תוכן מוסתר ב-inline style", () => {
    const els = doc.querySelectorAll("h1, h2, h3, p, [data-reveal], [data-hero-word], [data-hero-cta], .rule-gilded");
    expect(els.length).toBeGreaterThan(10);
    const bad = Array.from(els).filter((el) => hiddenReason(el));
    expect(bad.map((e) => e.tagName)).toEqual([]);
    expect(html).not.toMatch(/style="[^"]*opacity\s*:\s*0(?![.\d])/);
    expect(html).not.toMatch(/style="[^"]*visibility\s*:\s*hidden/);
    expect(html).not.toMatch(/style="[^"]*transform\s*:/);
  });

  it("רק span ה-LandingMotion מוסתר", () => {
    const hidden = Array.from(doc.querySelectorAll("[hidden]"));
    expect(hidden.filter((e) => !e.hasAttribute("data-landing-motion")).map((e) => e.tagName)).toEqual([]);
    expect(hidden.filter((e) => e.hasAttribute("data-landing-motion"))).toHaveLength(1);
  });

  it("origin של קו ה-Hero תחת dir=rtl הוא 100% 50% גם בשתי השפות", () => {
    for (const lang of ["ar", "he"] as const) {
      mq.reduce = false;
      const { container, unmount } = renderWithLang(<Home />, lang);
      const rule = container.querySelector<HTMLElement>("[data-hero-rule]");
      expect(rule, lang).not.toBeNull();
      expect(rule!.style.transformOrigin, lang).toBe("100% 50%");
      unmount();
      ScrollTrigger.getAll().forEach((t) => t.kill());
    }
  });
});
