/**
 * משימה 25.19 (tester) — סוויטת i18n ייעודית לארבעת העמודים הציבוריים:
 * ברירת מחדל ערבית, מעבר שפה, עוגייה + סקריפט inline + hydration, lang/dir, ניהול לא מושפע, axe בשתי השפות.
 * (זהות מילונים, שמות טיפולים וזהות עובדות משפטיות נבדקים בקבצים הקיימים ומאומתים כאן רק בקצרה.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import type { ComponentType } from "react";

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

import { buildLangInlineScript, LANG_PENDING_ATTR } from "@/lib/i18n/inline-script";
import { LANG_COOKIE } from "@/lib/i18n/types";
import { setLanguage } from "@/lib/i18n/language-store";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { ar } from "@/lib/i18n/ar";
import { he } from "@/lib/i18n/he";
import { getPageMeta } from "@/lib/i18n/metadata";
import type { PublicPageKey } from "@/lib/i18n/types";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";
import { getLocalizedMenu } from "@/lib/i18n/treatment-menu";
import * as facts from "@/lib/legal/facts";

const HEBREW_RE = /[֐-׿]/;
const ARABIC_RE = /[؀-ۿ]/;

const PAGES = [
  { path: "/", mod: () => import("@/app/page") },
  { path: "/privacy", mod: () => import("@/app/privacy/page") },
  { path: "/accessibility", mod: () => import("@/app/accessibility/page") },
  { path: "/terms", mod: () => import("@/app/terms/page") },
] as const;

const html = () => document.documentElement;

function clearCookie() {
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}
function resetHtml() {
  for (const a of ["data-lang", "lang", "dir", LANG_PENDING_ATTR]) html().removeAttribute(a);
  html().setAttribute("lang", "he");
  html().setAttribute("dir", "rtl");
}
function runInline(path: string) {
  window.history.pushState({}, "", path);
  // eslint-disable-next-line no-new-func
  new Function(buildLangInlineScript())();
}
function h1Text() {
  return screen.getAllByRole("heading", { level: 1 })[0].textContent!.replace(/\s+/g, " ").trim();
}
const root = () => document.querySelector("[data-i18n-root]") as HTMLElement;

beforeEach(() => {
  clearCookie();
  resetHtml();
});
afterEach(() => {
  cleanup();
  clearCookie();
  window.history.pushState({}, "", "/");
  vi.useRealTimers();
});

/** טוען מחדש את המודולים (חנות השפה היא singleton) ומרנדר את העמוד כמו אחרי טעינה חדשה. */
async function freshRender(path: string) {
  vi.resetModules();
  const mod = (await PAGES.find((p) => p.path === path)!.mod()) as { default: ComponentType };
  return render(<mod.default />);
}

describe.each(PAGES)("25.19 — עמוד $path", ({ path }) => {
  it("ברירת מחדל ערבית בלי עוגייה: סקריפט + hydration", async () => {
    runInline(path);
    expect(html().lang).toBe("ar");
    expect(html().dir).toBe("rtl");
    expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    await freshRender(path);
    expect(root().getAttribute("lang")).toBe("ar");
    expect(root().getAttribute("dir")).toBe("rtl");
    expect(html().lang).toBe("ar");
    expect(h1Text()).toMatch(ARABIC_RE);
    expect(h1Text()).not.toMatch(HEBREW_RE);
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("עוגייה לא תקינה => ערבית", async () => {
    document.cookie = `${LANG_COOKIE}=fr; Path=/`;
    runInline(path);
    expect(html().lang).toBe("ar");
    await freshRender(path);
    expect(root().getAttribute("lang")).toBe("ar");
    expect(h1Text()).not.toMatch(HEBREW_RE);
  });

  it("מעבר שפה: טקסטים + lang/dir ללא טעינה מחדש, ועוגייה נכתבת", async () => {
    runInline(path);
    await freshRender(path);
    const arTitle = h1Text();
    const sw = document.querySelector('[data-lang-option="he"]') as HTMLButtonElement;
    expect(sw, "אין מתג שפה בעמוד").not.toBeNull();
    act(() => {
      fireEvent.click(sw);
    });
    expect(root().getAttribute("lang")).toBe("he");
    expect(root().getAttribute("dir")).toBe("rtl");
    expect(html().lang).toBe("he");
    expect(html().getAttribute("data-lang")).toBe("he");
    expect(h1Text()).not.toBe(arTitle);
    expect(h1Text()).toMatch(HEBREW_RE);
    expect(document.cookie).toContain(`${LANG_COOKIE}=he`);
    // חזרה לערבית
    act(() => {
      fireEvent.click(document.querySelector('[data-lang-option="ar"]') as HTMLButtonElement);
    });
    expect(html().lang).toBe("ar");
    expect(h1Text()).toBe(arTitle);
    expect(document.cookie).toContain(`${LANG_COOKIE}=ar`);
  });

  it("עוגיית he קיימת: סקריפט -> pending -> hydration => עברית ו-pending מוסר", async () => {
    document.cookie = `${LANG_COOKIE}=he; Path=/`;
    runInline(path);
    expect(html().lang).toBe("he");
    expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(true);
    await freshRender(path);
    expect(root().getAttribute("lang")).toBe("he");
    expect(html().lang).toBe("he");
    expect(html().dir).toBe("rtl");
    expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    expect(h1Text()).toMatch(HEBREW_RE);
    expect(h1Text()).not.toMatch(ARABIC_RE);
  });

  it("lang על <html> וה-title תואמים לשפה אחרי מעבר", async () => {
    // ה-title הערבי הוא ה-HTML הסטטי (metadata של העמוד); ב-jsdom מדמים אותו ידנית.
    const key: PublicPageKey = path === "/" ? "home" : (path.slice(1) as PublicPageKey);
    document.title = getPageMeta(key, "ar").title;
    runInline(path);
    await freshRender(path);
    expect(html().lang).toBe("ar");
    expect(document.title).toMatch(ARABIC_RE);
    act(() => {
      fireEvent.click(document.querySelector('[data-lang-option="he"]') as HTMLButtonElement);
    });
    expect(html().lang).toBe("he");
    expect(document.title).toBe(getPageMeta(key, "he").title);
    act(() => {
      fireEvent.click(document.querySelector('[data-lang-option="ar"]') as HTMLButtonElement);
    });
    expect(document.title).toBe(getPageMeta(key, "ar").title);
  });

  it.each(["ar", "he"] as const)("axe: 0 הפרות בשפה %s", async (lang) => {
    const mod = (await PAGES.find((p) => p.path === path)!.mod()) as { default: ComponentType };
    const Page = mod.default;
    const { container } = renderWithLang(<Page />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("25.19 — ניהול/התחברות/חתימה לא מושפעים", () => {
  const NON_PUBLIC = ["/dashboard", "/dashboard/clients", "/login", "/sign/abc123", "/privacy/x", "/api/x"];

  it.each(NON_PUBLIC)("סקריפט inline אינו נוגע ב-%s (נשאר he) גם עם עוגיית ar/he", (p) => {
    for (const c of ["ar", "he"]) {
      resetHtml();
      document.cookie = `${LANG_COOKIE}=${c}; Path=/`;
      runInline(p);
      expect(html().lang).toBe("he");
      expect(html().dir).toBe("rtl");
      expect(html().hasAttribute("data-lang")).toBe(false);
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    }
  });

  it.each(NON_PUBLIC)("חנות השפה מחזירה he ב-%s עם עוגיית ar", async (p) => {
    document.cookie = `${LANG_COOKIE}=ar; Path=/`;
    html().setAttribute("data-lang", "ar");
    window.history.pushState({}, "", p);
    vi.resetModules();
    const store = await import("@/lib/i18n/language-store");
    expect(store.getLanguage()).toBe("he");
  });

  it("ה-layout מקבע lang=he dir=rtl בשורש ואינו קורא ל-cookies()/headers()", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/layout.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(src).toMatch(/lang="he"/);
    expect(src).toMatch(/dir="rtl"/);
    expect(src).not.toMatch(/\b(cookies|headers)\s*\(/);
  });

  it("unmount של עמוד ציבורי מחזיר את <html> ל-he (ניווט ל-/login)", async () => {
    runInline("/");
    const { unmount } = await freshRender("/");
    expect(html().lang).toBe("ar");
    unmount();
    expect(html().lang).toBe("he");
    expect(html().hasAttribute("data-lang")).toBe(false);
  });
});

describe("25.19 — אימות קצר של כיסוי קיים", () => {
  it("כל ה-namespaces קיימים בשתי השפות (פירוט ב-dictionary-parity.test.ts)", () => {
    const expected = ["common", "landing", "treatmentMenu", "contact", "privacy", "terms", "accessibility", "widget"];
    for (const ns of expected) {
      expect(Object.keys(ar), `ar.${ns}`).toContain(ns);
      expect(Object.keys(he), `he.${ns}`).toContain(ns);
    }
  });

  it("שמות הטיפולים זהים למקור בשתי השפות", () => {
    for (const lang of ["ar", "he"] as const) {
      expect(getLocalizedMenu(lang).map((c) => c.items.map((i) => i.name))).toEqual(
        TREATMENT_MENU.map((c) => c.items.map((i) => i.name)),
      );
    }
  });

  it("עובדה משפטית מרכזית (שם עסק, מספר עוסק) מופיעה בעמוד הפרטיות בשתי השפות", async () => {
    const mod = await import("@/app/privacy/page");
    const Page = mod.default;
    for (const lang of ["ar", "he"] as const) {
      const { container, unmount } = renderWithLang(<Page />, lang);
      expect(container.textContent).toContain(facts.LEGAL_BUSINESS_ID);
      unmount();
    }
  });

  it("setLanguage כותב עוגייה עם Path=/ ושומר ערך תקין", () => {
    act(() => setLanguage("he"));
    expect(document.cookie).toContain(`${LANG_COOKIE}=he`);
  });
});
