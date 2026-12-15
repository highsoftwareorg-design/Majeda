/**
 * משימה 25.6 (tester) — דו-לשוניות של Hero / AboutSection / WhatsAppFloatingButton / Footer.
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import type { ReactElement } from "react";

import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { Hero } from "@/components/landing/Hero";
import { AboutSection } from "@/components/landing/AboutSection";
import { Footer } from "@/components/landing/Footer";
import { WhatsAppFloatingButton } from "@/components/landing/WhatsAppFloatingButton";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";

const HEBREW_RE = /[֐-׿]/;

// הנוסח העברי הקודם (לפני ה-i18n), מקודד כאן במפורש כדי לזהות סטייה.
const HE = {
  title: "הרגע השקט שלך מתחיל כאן",
  promise: "יופי נצחי, בנגיעה אישית",
  cta: "לקביעת תור",
  heroAlt:
    "קוסמטיקאית בחלוק לבן מעבירה טיפול פנים במכשיר ללקוחה השרועה על מיטת טיפול בקליניקת יופי — תמונת אווירה",
  aboutAlt: "בקבוקון סרום מזכוכית חלבית עם פקק טפטפת ותווית בגוון זהב, על משטח בהיר",
  aboutBody:
    "מג'ידה Beauté Center היא מרפאת יופי וטיפוח בוטיקית, המשלבת מקצועיות, טכנולוגיה מתקדמת ויחס אישי חם. הצוות שלנו מלווה כל לקוחה לאורך המסע שלה — מהייעוץ הראשוני ועד לתוצאות הרצויות — תוך שמירה על סטנדרטים גבוהים של בטיחות, היגיינה ושירות.",
  whatsapp: "צור קשר בוואטסאפ",
  legalNav: "קישורים משפטיים",
  privacy: "מדיניות פרטיות",
  accessibility: "הצהרת נגישות",
  terms: "תקנון",
  rights: "כל הזכויות שמורות",
};

const COMPONENTS: [string, () => ReactElement][] = [
  ["Hero", () => <Hero />],
  ["AboutSection", () => <AboutSection />],
  ["WhatsAppFloatingButton", () => <WhatsAppFloatingButton />],
  ["Footer", () => <Footer />],
];

describe("25.6 — Arabic by default (SSR / no language set)", () => {
  it("SSR render of Hero yields the Arabic headline and no Hebrew headline", () => {
    const html = renderToString(<Hero />);
    expect(html).toContain(landingAr.hero.title.split(" ")[0]);
    expect(html).not.toContain("הרגע השקט");
    expect(html).not.toContain(HE.cta);
  });

  it.each(COMPONENTS)("%s: SSR output contains no Hebrew letters (besides brand names)", (name, make) => {
    const html = renderToString(make());
    // שם העסק "מג'ידה" באודות לא מופיע בערבית; הלוגו הוא תמונה.
    // מתג השפה מציג "עברית" בעברית במכוון (שם השפה בשפה עצמה) — מסירים אותו.
    const stripped = html.replace(/<button[^>]*lang="he"[^>]*>.*?<\/button>/g, "");
    expect(stripped, name).not.toMatch(HEBREW_RE);
  });

  it("client render with default store: h1 is Arabic", () => {
    render(<Hero />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent?.trim()).toBe(landingAr.hero.title);
  });
});

describe("25.6 — Hebrew equals the previous strings", () => {
  it("Hero", () => {
    renderWithLang(<Hero />, "he");
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe(HE.title);
    expect(screen.getByText(HE.promise)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(HE.cta) })).toHaveAttribute("href", "#booking");
    expect(screen.getByAltText(HE.heroAlt)).toBeInTheDocument();
  });

  it("AboutSection", () => {
    const { container } = renderWithLang(<AboutSection />, "he");
    const h2 = screen.getByRole("heading", { level: 2 });
    expect(h2.textContent).toBe("אודות המרפאה");
    expect(h2.querySelector("em")?.textContent).toBe("המרפאה");
    expect(screen.getByText(HE.aboutBody)).toBeInTheDocument();
    expect(screen.getByAltText(HE.aboutAlt)).toBeInTheDocument();
    expect(container.querySelector("#about-heading")).not.toBeNull();
  });

  it("WhatsApp label", () => {
    renderWithLang(<WhatsAppFloatingButton />, "he");
    const a = screen.getByRole("link", { name: HE.whatsapp });
    expect(a).toHaveAttribute("title", HE.whatsapp);
  });

  it("Footer", () => {
    const { container } = renderWithLang(<Footer />, "he");
    expect(screen.getByRole("navigation", { name: HE.legalNav })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: HE.privacy })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: HE.accessibility })).toHaveAttribute("href", "/accessibility");
    expect(screen.getByRole("link", { name: HE.terms })).toHaveAttribute("href", "/terms");
    expect(container.querySelector("p")?.textContent).toBe(`© 2026 MAJIDA Beauté Center. ${HE.rights}.`);
  });

  it("dictionary files carry the exact previous Hebrew", () => {
    expect(landingHe.hero.title).toBe(HE.title);
    expect(landingHe.hero.promise).toBe(HE.promise);
    expect(landingHe.hero.ctaLabel).toBe(HE.cta);
    expect(landingHe.hero.imageAlt).toBe(HE.heroAlt);
    expect(landingHe.about.body).toBe(HE.aboutBody);
    expect(commonHe.whatsappFloatLabel).toBe(HE.whatsapp);
  });
});

describe("25.6 — Arabic strings, aria-labels and alt", () => {
  it("Hero: h1, promise, CTA and image alt in Arabic; no Hebrew in hero DOM except language switch", () => {
    const { container } = renderWithLang(<Hero />, "ar");
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe(landingAr.hero.title);
    expect(screen.getByText(landingAr.hero.promise)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(landingAr.hero.ctaLabel) })).toHaveAttribute(
      "href",
      "#booking",
    );
    expect(screen.getByAltText(landingAr.hero.imageAlt)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: commonAr.languageSwitch.groupLabel })).toBeInTheDocument();
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelector("[data-language-switch]")?.remove();
    expect(clone.textContent).not.toMatch(HEBREW_RE);
    for (const el of clone.querySelectorAll("[alt],[aria-label],[title]")) {
      for (const attr of ["alt", "aria-label", "title"]) {
        expect(el.getAttribute(attr) ?? "").not.toMatch(HEBREW_RE);
      }
    }
  });

  it("AboutSection: Arabic heading/body/alt, no Hebrew", () => {
    const { container } = renderWithLang(<AboutSection />, "ar");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      `${landingAr.about.headingLead} ${landingAr.about.headingEmphasis}`,
    );
    expect(screen.getByText(landingAr.about.body)).toBeInTheDocument();
    expect(screen.getByAltText(landingAr.about.imageAlt)).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(HEBREW_RE);
  });

  it("WhatsApp: Arabic aria-label and title", () => {
    renderWithLang(<WhatsAppFloatingButton />, "ar");
    const a = screen.getByRole("link", { name: commonAr.whatsappFloatLabel });
    expect(a).toHaveAttribute("title", commonAr.whatsappFloatLabel);
    expect(a.getAttribute("aria-label")).not.toMatch(HEBREW_RE);
  });

  it("Footer: Arabic nav label, links and copyright; no Hebrew besides language switch", () => {
    const { container } = renderWithLang(<Footer />, "ar");
    const f = commonAr.footer;
    expect(screen.getByRole("navigation", { name: f.legalNavLabel })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: f.privacy })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: f.accessibility })).toHaveAttribute("href", "/accessibility");
    expect(screen.getByRole("link", { name: f.terms })).toHaveAttribute("href", "/terms");
    expect(container.querySelector("p")?.textContent).toBe(`© 2026 MAJIDA Beauté Center. ${f.allRightsReserved}.`);
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelector("[data-language-switch]")?.remove();
    expect(clone.textContent).not.toMatch(HEBREW_RE);
  });
});

describe("25.6 — live language switching", () => {
  it("Hero text toggles via the language switch button", async () => {
    const user = userEvent.setup();
    renderWithLang(<Hero />, "ar");
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe(landingAr.hero.title);
    await user.click(screen.getByRole("button", { name: "עברית" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe(HE.title);
    expect(screen.getByAltText(HE.heroAlt)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "العربية" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe(landingAr.hero.title);
  });

  it("all four components update together on setLanguage", () => {
    render(
      <>
        <Hero />
        <AboutSection />
        <WhatsAppFloatingButton />
        <Footer />
      </>,
    );
    expect(screen.getByRole("link", { name: commonAr.whatsappFloatLabel })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: commonAr.footer.legalNavLabel })).toBeInTheDocument();
    act(() => setLanguage("he"));
    expect(screen.getByRole("link", { name: HE.whatsapp })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: HE.legalNav })).toBeInTheDocument();
    expect(screen.getByText(HE.aboutBody)).toBeInTheDocument();
    expect(screen.getByText(HE.promise)).toBeInTheDocument();
    expect(screen.queryByText(landingAr.about.body)).toBeNull();
    act(() => setLanguage("ar"));
    expect(screen.getByText(landingAr.about.body)).toBeInTheDocument();
    expect(screen.queryByText(HE.aboutBody)).toBeNull();
  });
});

describe("25.6 — WhatsApp href/data attributes unchanged", () => {
  it.each(["ar", "he"] as const)("href/target/rel identical in %s", (lang) => {
    renderWithLang(<WhatsAppFloatingButton />, lang);
    const a = screen.getByRole("link");
    expect(a).toHaveAttribute("href", "https://wa.me/972507880006");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
    expect(a.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it.each(["ar", "he"] as const)("Hero/About data attributes identical in %s", (lang) => {
    const { container } = renderWithLang(
      <>
        <Hero />
        <AboutSection />
      </>,
      lang,
    );
    for (const sel of [
      "[data-hero]",
      "[data-hero-title]",
      "[data-hero-promise]",
      "[data-hero-cta]",
      "[data-hero-image]",
      "[data-hero-word]",
      "[data-about]",
      "[data-about-copy]",
      "[data-landing-image='about']",
      "[data-landing-image='hero']",
    ]) {
      expect(container.querySelector(sel), sel).not.toBeNull();
    }
    const words = container.querySelectorAll("[data-hero-word]").length;
    expect(words).toBe(
      (lang === "ar" ? landingAr : landingHe).hero.title.split(" ").length,
    );
  });
});

describe("25.6 — axe in both languages", () => {
  for (const lang of ["ar", "he"] as const) {
    for (const [name, make] of COMPONENTS) {
      it(`${name} has no axe violations in ${lang}`, async () => {
        const { container } = renderWithLang(make(), lang);
        expect(await axe(container)).toHaveNoViolations();
      });
    }
  }
});

describe("25.6 — no hardcoded Hebrew in component sources", () => {
  it("Hero/About/WhatsApp/Footer have no Hebrew in code (comments excluded)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    for (const f of ["Hero", "AboutSection", "WhatsAppFloatingButton", "Footer"]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), `components/landing/${f}.tsx`), "utf8");
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(code, f).not.toMatch(HEBREW_RE);
    }
  });
});

// שימוש ב-within כדי לא להשאיר ייבוא לא בשימוש
void within;
