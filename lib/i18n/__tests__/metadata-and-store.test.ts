import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ar } from "../ar";
import { he } from "../he";
import { getLanguage, NON_PUBLIC_LANG, setLanguage } from "../language-store";
import { getPageMeta } from "../metadata";
import { LANG_COOKIE, PUBLIC_PAGE_KEYS, type Lang } from "../types";

function clearCookie() {
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

describe("getPageMeta", () => {
  for (const page of PUBLIC_PAGE_KEYS) {
    it(`${page}: returns dictionary values per language`, () => {
      const a = getPageMeta(page, "ar");
      const h = getPageMeta(page, "he");
      expect(a.title).toBe(ar.common.meta[page].title);
      expect(h.title).toBe(he.common.meta[page].title);
      expect(a.title).not.toBe(h.title);
      expect(a.description.length).toBeGreaterThan(0);
      expect(h.openGraph).toEqual({
        title: h.title,
        description: h.description,
        locale: he.common.meta[page].ogLocale,
      });
    });
  }

  it("invalid language falls back to ar", () => {
    expect(getPageMeta("home", "xx" as Lang)).toEqual(getPageMeta("home", "ar"));
  });
});

describe("language-store non-public => he", () => {
  beforeEach(() => {
    clearCookie();
    window.history.pushState({}, "", "/");
  });
  afterEach(() => {
    clearCookie();
    window.history.pushState({}, "", "/");
  });

  it("NON_PUBLIC_LANG is he", () => {
    expect(NON_PUBLIC_LANG).toBe("he");
  });

  it("returns he on /dashboard and /login even when stored language is ar", () => {
    setLanguage("ar");
    expect(getLanguage()).toBe("ar");
    for (const p of ["/dashboard", "/login", "/sign/x"]) {
      window.history.pushState({}, "", p);
      expect(getLanguage()).toBe("he");
    }
  });

  it("returns stored language on public path, and he after client navigation away and back", () => {
    setLanguage("ar");
    window.history.pushState({}, "", "/login");
    expect(getLanguage()).toBe("he");
    window.history.pushState({}, "", "/terms");
    expect(getLanguage()).toBe("ar");
  });
});

describe("root layout + globals.css wiring (source checks)", () => {
  const root = path.resolve(__dirname, "../../..");
  const layout = readFileSync(path.join(root, "app/layout.tsx"), "utf8");
  const css = readFileSync(path.join(root, "app/globals.css"), "utf8");

  it("layout injects the lang script before the a11y script, inside <head>", () => {
    expect(layout).toContain("buildLangInlineScript");
    const head = layout.slice(layout.indexOf("<head>"), layout.indexOf("</head>"));
    const iLang = head.indexOf("LANG_INLINE_SCRIPT");
    const iA11y = head.indexOf("A11Y_INLINE_SCRIPT");
    expect(iLang).toBeGreaterThan(-1);
    expect(iA11y).toBeGreaterThan(-1);
    expect(iLang).toBeLessThan(iA11y);
  });

  it("layout keeps default lang=he dir=rtl and suppressHydrationWarning", () => {
    expect(layout).toMatch(/lang="he"/);
    expect(layout).toMatch(/dir="rtl"/);
    expect(layout).toContain("suppressHydrationWarning");
  });

  it("globals.css hides [data-i18n-root] while data-lang-pending", () => {
    expect(css).toMatch(/html\[data-lang-pending\]\s+\[data-i18n-root\]\s*\{\s*visibility:\s*hidden;?\s*\}/);
  });
});
