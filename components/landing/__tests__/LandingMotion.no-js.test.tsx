import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * משימה 22.27 — "אין תוכן חבוי בלי JS" (SSR) ו-RTL.
 * SSR: renderToString של Hero + About + TreatmentMenu + ContactInfo + LandingMotion.
 * RTL: בדיקת מקור (אין xPercent / x:) והתנהגות (no-preference + dir=rtl => origin 100% 50%).
 * הערה: vitest רק דרך PowerShell.
 */
vi.hoisted(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("no-preference") || query.includes("min-width"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { LandingMotion } from "@/components/landing/LandingMotion";
import { Hero } from "@/components/landing/Hero";
import { AboutSection } from "@/components/landing/AboutSection";
import { TreatmentMenuSection } from "@/components/landing/TreatmentMenuSection";
import { ContactInfoSection } from "@/components/landing/ContactInfoSection";

function ssrHtml(): string {
  return renderToString(
    <main dir="rtl" lang="he">
      <LandingMotion />
      <Hero />
      <AboutSection />
      <TreatmentMenuSection />
      <ContactInfoSection />
    </main>,
  );
}

/** האם אלמנט (או אחד מאבותיו) מוסתר דרך inline style / hidden. */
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

describe("SSR output has no hidden content without JS (task 22.27)", () => {
  const html = ssrHtml();
  const doc = document.implementation.createHTMLDocument("ssr");
  doc.body.innerHTML = html;

  it("h1, its words and the hero CTA are not hidden", () => {
    const h1 = doc.querySelector("h1")!;
    expect(h1).not.toBeNull();
    expect(hiddenReason(h1)).toBeNull();
    const words = doc.querySelectorAll("[data-hero-word]");
    expect(words.length).toBeGreaterThan(0);
    words.forEach((w) => expect(hiddenReason(w)).toBeNull());
    const cta = doc.querySelector("[data-hero-cta]")!;
    expect(cta).not.toBeNull();
    expect(hiddenReason(cta)).toBeNull();
  });

  it("section headings, paragraphs and every [data-reveal] element are not hidden", () => {
    const els = doc.querySelectorAll(
      "h1, h2, h3, p, [data-reveal], [data-hero-promise], [data-hero-rule], .rule-gilded, [data-landing-image]",
    );
    expect(els.length).toBeGreaterThan(10);
    const offenders = Array.from(els)
      .map((el) => ({ el, why: hiddenReason(el) }))
      .filter((x) => x.why)
      .map((x) => `${x.el.tagName.toLowerCase()}[${x.why}]`);
    expect(offenders).toEqual([]);
  });

  it("no inline style in the SSR output sets opacity:0 / visibility:hidden / transform", () => {
    expect(html).not.toMatch(/style="[^"]*opacity\s*:\s*0(?![.\d])/);
    expect(html).not.toMatch(/style="[^"]*visibility\s*:\s*hidden/);
    expect(html).not.toMatch(/style="[^"]*transform\s*:/);
  });

  it("the orchestrator's <span data-landing-motion hidden> is the only hidden element", () => {
    const hidden = Array.from(doc.querySelectorAll("[hidden]"));
    const motion = hidden.filter((el) => el.hasAttribute("data-landing-motion"));
    expect(motion.length).toBe(1);
    expect(motion[0].tagName).toBe("SPAN");
    const others = hidden.filter((el) => !el.hasAttribute("data-landing-motion"));
    expect(others.map((e) => e.tagName)).toEqual([]);
  });

  it("h1 textContent is the full title and the CTA links to #booking", () => {
    const h1 = doc.querySelector("h1")!;
    const words = Array.from(h1.querySelectorAll("[data-hero-word]")).map((w) => w.textContent!.trim());
    expect(words.length).toBeGreaterThan(1);
    expect(h1.textContent!.replace(/\s+/g, " ").trim()).toBe(words.join(" "));
    const cta = doc.querySelector("[data-hero-cta]")!;
    const href = cta.getAttribute("href") ?? cta.querySelector("a")?.getAttribute("href");
    expect(href).toBe("#booking");
  });
});

describe("RTL (task 22.27)", () => {
  const src = readFileSync(resolve(process.cwd(), "components/landing/LandingMotion.tsx"), "utf8");
  // בלי הערות — כדי לא להיתקל בהסברים
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("LandingMotion.tsx has no xPercent and no horizontal x: (scaleX with direction-based origin only)", () => {
    expect(code).not.toMatch(/xPercent/);
    expect(code).not.toMatch(/(^|[^A-Za-z0-9_])x\s*:/m);
    expect(code).toMatch(/scaleX/);
    expect(code).toMatch(/rtl/);
  });

  function mountHero() {
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const top = this.matches?.("[data-hero]") ? 0 : 4000;
      return { top, bottom: top + 700, height: 700, left: 0, right: 1280, width: 1280, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    };
    const view = render(
      <main dir="rtl" lang="he" style={{ direction: "rtl" }}>
        <LandingMotion />
        <Hero />
      </main>,
    );
    return {
      container: view.container,
      cleanup: () => {
        view.unmount();
        Element.prototype.getBoundingClientRect = original;
        ScrollTrigger.getAll().forEach((t) => t.kill());
      },
    };
  }

  it("behavior: no-preference + dir=rtl => hero rule transform-origin is '100% 50%'", () => {
    const { container, cleanup } = mountHero();
    try {
      expect(container.querySelector<HTMLElement>("[data-hero-rule]")!.style.transformOrigin).toBe("100% 50%");
    } finally {
      cleanup();
    }
  });

  it("the hero CTA never has inline opacity < 1 during the sequence (initial and at every timeline progress)", () => {
    const { container, cleanup } = mountHero();
    try {
      const cta = container.querySelector<HTMLElement>("[data-hero-cta]")!;
      const ok = (label: string) => {
        const o = cta.style.opacity;
        expect(o === "" || Number(o) >= 1, `${label}: opacity="${o}"`).toBe(true);
      };
      ok("initial");
      const tweens = gsap.getTweensOf(cta);
      expect(tweens.length).toBeGreaterThan(0);
      const tl = tweens[0].parent as gsap.core.Timeline;
      for (const p of [0, 0.1, 0.25, 0.5, 0.75, 0.9]) {
        tl.progress(p);
        ok(`progress ${p}`);
      }
    } finally {
      cleanup();
    }
  });
});
