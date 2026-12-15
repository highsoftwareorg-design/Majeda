import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildLangInlineScript, LANG_PENDING_ATTR, LANG_PENDING_TIMEOUT_MS } from "../inline-script";
import { LANG_COOKIE, PUBLIC_I18N_PATHS } from "../types";

function clearCookie() {
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

function resetHtml() {
  const root = document.documentElement;
  for (const a of ["data-lang", "lang", "dir", LANG_PENDING_ATTR]) root.removeAttribute(a);
  root.setAttribute("lang", "he");
  root.setAttribute("dir", "rtl");
}

function run(path: string) {
  window.history.pushState({}, "", path);
  // eslint-disable-next-line no-new-func
  new Function(buildLangInlineScript())();
}

const html = () => document.documentElement;

beforeEach(() => {
  vi.useFakeTimers();
  clearCookie();
  resetHtml();
});
afterEach(() => {
  vi.useRealTimers();
  clearCookie();
  window.history.pushState({}, "", "/");
});

describe("buildLangInlineScript", () => {
  it("is a static string with no unresolved interpolation", () => {
    const s = buildLangInlineScript();
    expect(typeof s).toBe("string");
    expect(s).not.toMatch(/undefined|\[object/);
    expect(s).toContain(LANG_COOKIE);
    expect(buildLangInlineScript()).toBe(s);
  });

  it("exports sane constants", () => {
    expect(LANG_PENDING_ATTR).toBe("data-lang-pending");
    expect(LANG_PENDING_TIMEOUT_MS).toBeGreaterThan(0);
  });

  describe("public paths", () => {
    for (const p of PUBLIC_I18N_PATHS) {
      it(`no cookie => ar rtl on ${p}`, () => {
        run(p);
        expect(html().lang).toBe("ar");
        expect(html().dir).toBe("rtl");
        expect(html().getAttribute("data-lang")).toBe("ar");
        expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
      });
    }

    it("cookie ar => ar, no pending", () => {
      document.cookie = `${LANG_COOKIE}=ar; Path=/`;
      run("/");
      expect(html().lang).toBe("ar");
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    });

    it("cookie he => he + pending attribute", () => {
      document.cookie = `${LANG_COOKIE}=he; Path=/`;
      run("/privacy");
      expect(html().lang).toBe("he");
      expect(html().dir).toBe("rtl");
      expect(html().getAttribute("data-lang")).toBe("he");
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(true);
    });

    it("invalid cookie value => ar", () => {
      document.cookie = `${LANG_COOKIE}=fr; Path=/`;
      run("/terms");
      expect(html().lang).toBe("ar");
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    });

    it("finds the cookie among others", () => {
      document.cookie = "a=1; Path=/";
      document.cookie = `${LANG_COOKIE}=he; Path=/`;
      document.cookie = "z=2; Path=/";
      run("/accessibility");
      expect(html().lang).toBe("he");
      document.cookie = "a=; Path=/; Max-Age=0";
      document.cookie = "z=; Path=/; Max-Age=0";
    });

    it("trailing slash is normalized", () => {
      run("/privacy/");
      expect(html().lang).toBe("ar");
    });

    it("pending attribute removed by safety timeout", () => {
      document.cookie = `${LANG_COOKIE}=he; Path=/`;
      run("/");
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(true);
      vi.advanceTimersByTime(LANG_PENDING_TIMEOUT_MS - 1);
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    });

    it("no timer scheduled for ar", () => {
      run("/");
      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not touch data-a11y-* attributes", () => {
      html().setAttribute("data-a11y-contrast", "high");
      html().setAttribute("data-reduce-motion", "true");
      document.cookie = `${LANG_COOKIE}=he; Path=/`;
      run("/");
      expect(html().getAttribute("data-a11y-contrast")).toBe("high");
      expect(html().getAttribute("data-reduce-motion")).toBe("true");
      html().removeAttribute("data-a11y-contrast");
      html().removeAttribute("data-reduce-motion");
    });
  });

  describe("non-public paths", () => {
    for (const p of ["/dashboard", "/login", "/sign/abc", "/dashboard/clients", "/privacy-x"]) {
      for (const cookie of ["ar", "he", ""]) {
        it(`${p} with cookie "${cookie}" changes nothing`, () => {
          if (cookie) document.cookie = `${LANG_COOKIE}=${cookie}; Path=/`;
          run(p);
          expect(html().lang).toBe("he");
          expect(html().dir).toBe("rtl");
          expect(html().hasAttribute("data-lang")).toBe(false);
          expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
          expect(vi.getTimerCount()).toBe(0);
        });
      }
    }
  });
});
