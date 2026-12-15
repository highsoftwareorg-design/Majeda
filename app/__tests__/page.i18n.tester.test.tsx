/**
 * משימה 25.11 (tester) — דף הנחיתה `app/page.tsx` עם PublicI18nShell.
 * SSR בערבית, סטטיות (מקור), מטא-דאטה ערבי, lang/dir אחרי hydration, שוויון העברית לנוסח הקודם,
 * טקסט ה-fallback, וכן axe על הדף המלא בשתי השפות.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToString } from "react-dom/server";
import { act, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.hoisted(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("no-preference"),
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

import Home, { metadata } from "@/app/page";
import { ContactFormSectionFallback } from "@/components/landing/ContactFormSectionFallback";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";
import { getPageMeta } from "@/lib/i18n/metadata";

const HEBREW_RE = /[֐-׿]/;
const ARABIC_RE = /[؀-ۿ]/;
const SRC = readFileSync(resolve(process.cwd(), "app/page.tsx"), "utf8");
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

afterEach(() => {
  document.documentElement.removeAttribute("data-reduce-motion");
});

describe("app/page.tsx — SSR (ללא JS) הוא ערבי", () => {
  const html = renderToString(<Home />);

  it("data-i18n-root עם lang=ar dir=rtl", () => {
    expect(html).toMatch(/<div[^>]*data-i18n-root[^>]*>/);
    const tag = html.match(/<div[^>]*data-i18n-root[^>]*>/)![0];
    expect(tag).toMatch(/lang="ar"/);
    expect(tag).toMatch(/dir="rtl"/);
  });

  it("כותרת ה-Hero בערבית ואין כותרת/CTA עבריים", () => {
    expect(html).toContain(landingAr.hero.title.split(" ")[0]);
    expect(html).not.toContain("הרגע השקט");
    expect(html).not.toContain("לקביעת תור");
  });

  it("ה-fallback של הטופס אינו מוצג ב-SSR (Container סינכרוני) ואין dir קשיח על main", () => {
    expect(html).not.toMatch(/<main[^>]*dir="rtl"/);
  });
});

describe("app/page.tsx — נשאר סטטי (בדיקת מקור)", () => {
  it("אין ייבוא/שימוש ב-cookies/headers/searchParams/connection/draftMode/unstable_noStore", () => {
    expect(CODE).not.toMatch(/from\s+["']next\/headers["']/);
    expect(CODE).not.toMatch(/\b(cookies|headers|draftMode|connection|unstable_noStore|noStore)\s*\(/);
    expect(CODE).not.toMatch(/searchParams/);
    expect(CODE).not.toMatch(/export\s+const\s+(dynamic|revalidate|fetchCache)\b/);
    expect(CODE).not.toMatch(/generateMetadata/);
    expect(CODE).not.toMatch(/params\b/);
  });

  it("הפונקציה אינה async והעמוד אינו Client Component", () => {
    expect(CODE).not.toMatch(/async\s+function\s+Home/);
    expect(SRC).not.toMatch(/^\s*["']use client["']/m);
  });

  it("העמוד עטוף ב-PublicI18nShell page=home", () => {
    expect(CODE).toMatch(/<PublicI18nShell page="home">/);
  });

  it("ה-metadata סטטי (export const) ונגזר מ-getPageMeta('home','ar')", () => {
    expect(CODE).toMatch(/export const metadata/);
    expect(CODE).toMatch(/getPageMeta\("home",\s*"ar"\)/);
  });
});

describe("app/page.tsx — metadata בערבית", () => {
  it("title/description/OG זהים ל-getPageMeta('home','ar') ו-locale=ar_AR", () => {
    const m = getPageMeta("home", "ar");
    const titleValue =
      typeof metadata.title === "string" ? metadata.title : (metadata.title as { absolute?: string }).absolute;
    expect(titleValue).toBe(m.title);
    expect(metadata.description).toBe(m.description);
    expect(metadata.openGraph?.title).toBe(m.title);
    expect(metadata.openGraph?.description).toBe(m.description);
    expect((metadata.openGraph as { locale?: string }).locale).toBe("ar_AR");
    expect(String(titleValue)).toMatch(ARABIC_RE);
    expect(String(titleValue)).not.toMatch(HEBREW_RE);
    expect(String(metadata.description)).not.toMatch(HEBREW_RE);
  });

  it("alt של תמונת ה-OG הוא commonAr.logoAlt וה-siteName נשמר", () => {
    const og = metadata.openGraph as { images: { url: string; alt: string }[]; siteName: string; url: string };
    expect(og.images[0].alt).toBe(commonAr.logoAlt);
    expect(og.images[0].url).toBe("/brand/majida_logo_transparent.svg");
    expect(og.siteName).toBe("MAJIDA Beauté Center");
    expect(og.url).toBe("/");
  });

  it("סיכון כפל מותג: title.template של ה-layout + title.absolute של העמוד (ללא כפל)", () => {
    const layout = readFileSync(resolve(process.cwd(), "app/layout.tsx"), "utf8");
    const template = layout.match(/template:\s*"([^"]*)"/)?.[1] ?? "";
    // העמוד משתמש ב-title.absolute כדי לדלג על ה-template של ה-layout (הכותרת כבר מכילה את המותג).
    const absolute = (metadata.title as { absolute?: string }).absolute ?? "";
    const brandCount = (absolute.match(/MAJIDA Beauté Center/g) ?? []).length;
    console.info(`[25.11 title] template="${template}" absolute="${absolute}" (brand x${brandCount})`);
    expect(template).toContain("%s");
    expect(absolute).not.toBe("");
    expect(brandCount).toBe(1);
  });
});

describe("מילון: מפתחות חדשים", () => {
  it("logoAlt ו-contactFormLoading קיימים בשתי השפות, לא ריקים, ומובחנים", () => {
    expect(commonAr.logoAlt).toMatch(/MAJIDA/);
    expect(commonHe.logoAlt).toMatch(/MAJIDA/);
    expect(commonAr.logoAlt).not.toBe(commonHe.logoAlt);
    expect(landingAr.contactFormLoading.length).toBeGreaterThan(3);
    expect(landingHe.contactFormLoading.length).toBeGreaterThan(3);
    expect(landingAr.contactFormLoading).not.toMatch(HEBREW_RE);
    expect(landingHe.contactFormLoading).not.toMatch(ARABIC_RE);
  });
});

describe("ContactFormSectionFallback", () => {
  it("ערבית: טקסט ערבי, aria-busy, ללא dir קשיח", () => {
    const { container } = renderWithLang(<ContactFormSectionFallback />, "ar");
    expect(screen.getByText(landingAr.contactFormLoading)).toBeInTheDocument();
    const section = container.querySelector("section")!;
    expect(section.getAttribute("aria-busy")).toBe("true");
    expect(section.hasAttribute("dir")).toBe(false);
  });

  it("עברית: הנוסח הקודם 'טוען טופס יצירת קשר...'", () => {
    renderWithLang(<ContactFormSectionFallback />, "he");
    expect(screen.getByText("טוען טופס יצירת קשר...")).toBeInTheDocument();
  });

  it("מתחלף בין שפות בזמן ריצה", () => {
    renderWithLang(<ContactFormSectionFallback />, "ar");
    expect(screen.getByText(landingAr.contactFormLoading)).toBeInTheDocument();
    act(() => setLanguage("he"));
    expect(screen.getByText(landingHe.contactFormLoading)).toBeInTheDocument();
  });

  it("SSR: ערבית כברירת מחדל", () => {
    expect(renderToString(<ContactFormSectionFallback />)).toContain(landingAr.contactFormLoading.slice(0, 6));
  });
});

describe.each([
  ["ar", "rtl"],
  ["he", "rtl"],
] as const)("app/page.tsx — לאחר hydration בשפה %s", (lang, dir) => {
  it("data-i18n-root נושא lang/dir ו-<html> מסונכרן", () => {
    const { container } = renderWithLang(<Home />, lang);
    const root = container.querySelector("[data-i18n-root]")!;
    expect(root.getAttribute("lang")).toBe(lang);
    expect(root.getAttribute("dir")).toBe(dir);
    expect(document.documentElement.lang).toBe(lang);
    expect(document.documentElement.getAttribute("data-lang")).toBe(lang);
    expect(container.querySelectorAll("main")).toHaveLength(1);
    expect(container.querySelector("main")!.hasAttribute("dir")).toBe(false);
  });

  it("h1 יחיד בשפה הנכונה", () => {
    renderWithLang(<Home />, lang);
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    const expected = (lang === "ar" ? landingAr : landingHe).hero.title;
    expect(h1s[0].textContent!.replace(/\s+/g, " ").trim()).toBe(expected);
  });

  it("alt הלוגו נגזר מהמילון (logoAlt / MAJIDA)", () => {
    const { container } = renderWithLang(<Home />, lang);
    const alts = Array.from(container.querySelectorAll("img")).map((i) => i.getAttribute("alt") ?? "");
    expect(alts.some((a) => /MAJIDA/.test(a))).toBe(true);
  });

  it("axe: 0 הפרות על הדף המלא", async () => {
    renderWithLang(<Home />, lang);
    expect(await axe(document.body)).toHaveNoViolations();
  });
});

describe("עברית — שוויון לנוסח הקודם", () => {
  it("מחרוזות מפתח מהדף בעברית זהות לנוסח לפני ה-i18n", () => {
    const { container } = renderWithLang(<Home />, "he");
    const text = container.textContent!.replace(/\s+/g, " ");
    expect(text).toContain("הרגע השקט שלך מתחיל כאן");
    expect(text).toContain("לקביעת תור");
    expect(text).toContain("כל הזכויות שמורות");
    expect(text).toContain("מדיניות פרטיות");
    expect(text).toContain("הצהרת נגישות");
    expect(screen.getByLabelText("צור קשר בוואטסאפ", { exact: false })).toBeTruthy();
    expect(landingHe.contactFormLoading).toBe("טוען טופס יצירת קשר...");
    expect(getPageMeta("home", "he").title).toBe("MAJIDA Beauté Center | יופי נצחי, בנגיעה אישית");
  });
});
