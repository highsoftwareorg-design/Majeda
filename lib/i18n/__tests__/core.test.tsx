import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildLangCookie,
  LANG_COOKIE_MAX_AGE,
  parseLangFromCookieString,
} from "../cookie";
import { DEFAULT_LANG, isLang, isPublicI18nPath, LANG_COOKIE, langAttrs, LANGS } from "../types";

function clearCookie() {
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

function resetHtml() {
  const root = document.documentElement;
  root.removeAttribute("data-lang");
  root.removeAttribute("lang");
  root.removeAttribute("dir");
}

describe("types", () => {
  it("default is ar and LANGS has ar, he", () => {
    expect(DEFAULT_LANG).toBe("ar");
    expect([...LANGS]).toEqual(["ar", "he"]);
    expect(LANG_COOKIE).toBe("majida_lang");
  });

  it("isLang validates", () => {
    expect(isLang("ar")).toBe(true);
    expect(isLang("he")).toBe(true);
    for (const v of ["en", "", "AR", null, undefined, 1, {}]) expect(isLang(v)).toBe(false);
  });

  it("langAttrs is rtl for both", () => {
    expect(langAttrs("ar")).toEqual({ lang: "ar", dir: "rtl" });
    expect(langAttrs("he")).toEqual({ lang: "he", dir: "rtl" });
  });

  it("isPublicI18nPath: exact public paths only", () => {
    for (const p of ["/", "/privacy", "/accessibility", "/terms", "/privacy/", "/terms?x=1", "/#top"]) {
      expect(isPublicI18nPath(p), p).toBe(true);
    }
    for (const p of ["/dashboard", "/login", "/privacy/x", "/sign/abc", "/privacyx", "/clients", ""]) {
      expect(isPublicI18nPath(p), p).toBe(false);
    }
    expect(isPublicI18nPath(null)).toBe(false);
    expect(isPublicI18nPath(undefined)).toBe(false);
  });
});

describe("cookie", () => {
  it("parse: defaults to ar for empty/missing/invalid", () => {
    expect(parseLangFromCookieString(undefined)).toBe("ar");
    expect(parseLangFromCookieString(null)).toBe("ar");
    expect(parseLangFromCookieString("")).toBe("ar");
    expect(parseLangFromCookieString("a=b; c=d")).toBe("ar");
    expect(parseLangFromCookieString("majida_lang=en")).toBe("ar");
    expect(parseLangFromCookieString("majida_lang=")).toBe("ar");
    expect(parseLangFromCookieString("garbage")).toBe("ar");
  });

  it("parse: reads he/ar among other cookies with whitespace", () => {
    expect(parseLangFromCookieString("majida_lang=he")).toBe("he");
    expect(parseLangFromCookieString("a=1; majida_lang=he; b=2")).toBe("he");
    expect(parseLangFromCookieString("  majida_lang = he ")).toBe("he");
    expect(parseLangFromCookieString("x=1;majida_lang=ar")).toBe("ar");
  });

  it("parse: does not match cookie names that merely contain the name", () => {
    expect(parseLangFromCookieString("not_majida_lang=he")).toBe("ar");
    expect(parseLangFromCookieString("majida_lang2=he")).toBe("ar");
  });

  it("build: required attributes, no HttpOnly", () => {
    const c = buildLangCookie("he", { secure: false });
    expect(c).toContain("majida_lang=he");
    expect(c).toContain("Path=/");
    expect(c).toContain("SameSite=Lax");
    expect(c).toContain("Max-Age=31536000");
    expect(LANG_COOKIE_MAX_AGE).toBe(31536000);
    expect(c).not.toMatch(/HttpOnly/i);
    expect(c).not.toMatch(/Secure/i);
  });

  it("build: Secure only when secure=true", () => {
    expect(buildLangCookie("ar", { secure: true })).toMatch(/; Secure$/);
  });

  it("round trip", () => {
    const c = buildLangCookie("he", { secure: false });
    expect(parseLangFromCookieString(c.split(";")[0])).toBe("he");
  });
});

describe("language-store", () => {
  beforeEach(() => {
    vi.resetModules();
    clearCookie();
    resetHtml();
  });
  afterEach(() => {
    clearCookie();
    resetHtml();
  });

  it("default ar without cookie or attribute", async () => {
    const s = await import("../language-store");
    expect(s.getLanguage()).toBe("ar");
    expect(s.getServerLanguage()).toBe("ar");
  });

  it("initial value from data-lang attribute wins over cookie", async () => {
    document.cookie = "majida_lang=ar; Path=/";
    document.documentElement.setAttribute("data-lang", "he");
    const s = await import("../language-store");
    expect(s.getLanguage()).toBe("he");
  });

  it("initial value from cookie when no attribute; invalid attr falls to cookie", async () => {
    document.cookie = "majida_lang=he; Path=/";
    document.documentElement.setAttribute("data-lang", "zz");
    const s = await import("../language-store");
    expect(s.getLanguage()).toBe("he");
  });

  it("invalid cookie value gives ar", async () => {
    document.cookie = "majida_lang=fr; Path=/";
    const s = await import("../language-store");
    expect(s.getLanguage()).toBe("ar");
  });

  it("setLanguage writes cookie and updates html lang/dir/data-lang", async () => {
    const s = await import("../language-store");
    s.setLanguage("he");
    expect(s.getLanguage()).toBe("he");
    expect(document.cookie).toContain("majida_lang=he");
    const root = document.documentElement;
    expect(root.lang).toBe("he");
    expect(root.dir).toBe("rtl");
    expect(root.getAttribute("data-lang")).toBe("he");
    s.setLanguage("ar");
    expect(document.cookie).toContain("majida_lang=ar");
    expect(root.lang).toBe("ar");
    expect(root.getAttribute("data-lang")).toBe("ar");
  });

  it("notifies subscribers only on change; unsubscribe works", async () => {
    const s = await import("../language-store");
    const fn = vi.fn();
    const unsub = s.subscribeLanguage(fn);
    s.setLanguage("ar"); // no change (default ar)
    expect(fn).not.toHaveBeenCalled();
    s.setLanguage("he");
    expect(fn).toHaveBeenCalledTimes(1);
    s.setLanguage("he");
    expect(fn).toHaveBeenCalledTimes(1);
    s.setLanguage("ar");
    expect(fn).toHaveBeenCalledTimes(2);
    unsub();
    s.setLanguage("he");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("setLanguage with no-change still rewrites html and cookie", async () => {
    const s = await import("../language-store");
    s.setLanguage("ar");
    expect(document.cookie).toContain("majida_lang=ar");
    expect(document.documentElement.getAttribute("data-lang")).toBe("ar");
  });

  it("invalid language falls back to ar", async () => {
    const s = await import("../language-store");
    s.setLanguage("he");
    s.setLanguage("xx" as never);
    expect(s.getLanguage()).toBe("ar");
  });
});

describe("useLanguage", () => {
  beforeEach(() => {
    vi.resetModules();
    clearCookie();
    resetHtml();
  });
  afterEach(() => {
    clearCookie();
    resetHtml();
  });

  it("SSR snapshot is ar even when client store is he", async () => {
    document.cookie = "majida_lang=he; Path=/";
    const s = await import("../language-store");
    expect(s.getLanguage()).toBe("he");
    const { useLanguage, useDictionary } = await import("../use-language");
    function Probe() {
      return createElement("span", null, useLanguage());
    }
    expect(renderToString(createElement(Probe))).toContain("ar");
    expect(renderToString(createElement(Probe))).not.toContain(">he<");
    function Dict() {
      const d = useDictionary({ ar: "AR-TEXT", he: "HE-TEXT" });
      return createElement("span", null, d);
    }
    expect(renderToString(createElement(Dict))).toContain("AR-TEXT");
  });

  it("client render reflects store and updates on setLanguage", async () => {
    const { render, screen, act } = await import("@testing-library/react");
    const s = await import("../language-store");
    const { useLanguage } = await import("../use-language");
    function Probe() {
      return createElement("span", { "data-testid": "l" }, useLanguage());
    }
    render(createElement(Probe));
    expect(screen.getByTestId("l").textContent).toBe("ar");
    act(() => s.setLanguage("he"));
    expect(screen.getByTestId("l").textContent).toBe("he");
  });
});

describe("format (dev)", () => {
  it("formatMessage replaces all occurrences", async () => {
    const { formatMessage } = await import("../format");
    expect(formatMessage("{a}-{a}-{b}", { a: "x", b: 2 })).toBe("x-x-2");
    expect(formatMessage("no params")).toBe("no params");
    expect(formatMessage("{n}", { n: 0 })).toBe("0");
  });

  it("formatMessage leaves {{slot}} untouched", async () => {
    const { formatMessage } = await import("../format");
    expect(formatMessage("a {{link}} {x}", { x: 1 })).toBe("a {{link}} 1");
  });

  it("formatMessage throws on missing placeholder in dev", async () => {
    const { formatMessage } = await import("../format");
    expect(() => formatMessage("hi {name}", {})).toThrow(/name/);
  });

  it("renderRich substitutes slots and keeps text", async () => {
    const { renderRich } = await import("../format");
    const html = renderToStaticMarkup(
      createElement("p", null, renderRich("לפני {{link}} אחרי {{link}}", { link: createElement("a", { href: "/x" }, "L") })),
    );
    expect(html).toBe('<p>לפני <a href="/x">L</a> אחרי <a href="/x">L</a></p>');
  });

  it("renderRich throws clear error on missing slot in dev", async () => {
    const { renderRich } = await import("../format");
    expect(() => renderRich("a {{missing}} b", {})).toThrow(/missing/);
  });
});

describe("format (production)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("formatMessage gives empty string for missing placeholder", async () => {
    const { formatMessage } = await import("../format");
    expect(formatMessage("hi {name}!", {})).toBe("hi !");
  });

  it("renderRich drops missing slot without throwing", async () => {
    const { renderRich } = await import("../format");
    const html = renderToStaticMarkup(createElement("p", null, renderRich("a {{missing}} b", {})));
    expect(html).toBe("<p>a  b</p>");
    expect(html).not.toContain("{");
  });
});

describe("index barrel", () => {
  it("re-exports the public API", async () => {
    const m = await import("../index");
    for (const k of [
      "LANGS", "DEFAULT_LANG", "isPublicI18nPath", "parseLangFromCookieString", "buildLangCookie",
      "getLanguage", "setLanguage", "subscribeLanguage", "useLanguage", "useDictionary",
      "formatMessage", "renderRich",
    ]) {
      expect(m, k).toHaveProperty(k);
    }
  });
});
