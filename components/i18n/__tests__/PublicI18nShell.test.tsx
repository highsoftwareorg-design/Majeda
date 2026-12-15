import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DocumentMetaSync } from "@/components/i18n/DocumentMetaSync";
import { PublicI18nShell } from "@/components/i18n/PublicI18nShell";
import { LANG_PENDING_ATTR } from "@/lib/i18n/inline-script";
import { setLanguage } from "@/lib/i18n/language-store";
import { getPageMeta } from "@/lib/i18n/metadata";
import { LANG_COOKIE } from "@/lib/i18n/types";

const html = () => document.documentElement;

function descMeta() {
  return document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
}

const ORIG_TITLE = "כותרת מקורית";
const ORIG_DESC = "תיאור מקורי";

beforeEach(() => {
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0`;
  window.history.pushState({}, "", "/");
  setLanguage("ar");
  html().lang = "ar";
  document.title = ORIG_TITLE;
  descMeta()?.remove();
  const m = document.createElement("meta");
  m.name = "description";
  m.content = ORIG_DESC;
  document.head.appendChild(m);
});
afterEach(() => {
  descMeta()?.remove();
  window.history.pushState({}, "", "/");
});

describe("PublicI18nShell", () => {
  it("renders root with lang/dir for ar and syncs <html>", () => {
    html().setAttribute(LANG_PENDING_ATTR, "");
    const { container } = render(
      <PublicI18nShell page="home">
        <p>child</p>
      </PublicI18nShell>,
    );
    const root = container.querySelector("[data-i18n-root]")!;
    expect(root.getAttribute("lang")).toBe("ar");
    expect(root.getAttribute("dir")).toBe("rtl");
    expect(root.textContent).toBe("child");
    expect(html().lang).toBe("ar");
    expect(html().getAttribute("data-lang")).toBe("ar");
    expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
  });

  it("removes pending attribute and switches to he after setLanguage('he')", () => {
    const { container } = render(
      <PublicI18nShell page="home">
        <p>x</p>
      </PublicI18nShell>,
    );
    html().setAttribute(LANG_PENDING_ATTR, "");
    act(() => setLanguage("he"));
    expect(html().lang).toBe("he");
    expect(html().getAttribute("data-lang")).toBe("he");
    expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
    expect(container.querySelector("[data-i18n-root]")!.getAttribute("lang")).toBe("he");
  });

  it("unmount restores he/rtl, clears data-lang and pending", () => {
    const { unmount } = render(
      <PublicI18nShell page="home">
        <p>x</p>
      </PublicI18nShell>,
    );
    expect(html().lang).toBe("ar");
    html().setAttribute(LANG_PENDING_ATTR, "");
    unmount();
    expect(html().lang).toBe("he");
    expect(html().dir).toBe("rtl");
    expect(html().hasAttribute("data-lang")).toBe(false);
    expect(html().hasAttribute(LANG_PENDING_ATTR)).toBe(false);
  });

  it("works under StrictMode (html stays in sync after double effects)", () => {
    render(
      <StrictMode>
        <PublicI18nShell page="home">
          <p>x</p>
        </PublicI18nShell>
      </StrictMode>,
    );
    expect(html().lang).toBe("ar");
    expect(html().getAttribute("data-lang")).toBe("ar");
  });

  it("client navigation to a non-public path leaves <html lang=he> after unmount", () => {
    const { unmount } = render(
      <PublicI18nShell page="home">
        <p>x</p>
      </PublicI18nShell>,
    );
    window.history.pushState({}, "", "/login");
    unmount();
    expect(html().lang).toBe("he");
    expect(html().dir).toBe("rtl");
  });
});

describe("DocumentMetaSync", () => {
  it("does not touch title/description under ar", () => {
    render(<DocumentMetaSync page="privacy" />);
    expect(document.title).toBe(ORIG_TITLE);
    expect(descMeta()!.content).toBe(ORIG_DESC);
  });

  it("updates title and description under he", () => {
    setLanguage("he");
    render(<DocumentMetaSync page="privacy" />);
    const m = getPageMeta("privacy", "he");
    expect(document.title).toBe(m.title);
    expect(descMeta()!.content).toBe(m.description);
  });

  it("restores original values when switching he -> ar", () => {
    setLanguage("he");
    render(<DocumentMetaSync page="terms" />);
    expect(document.title).toBe(getPageMeta("terms", "he").title);
    act(() => setLanguage("ar"));
    expect(document.title).toBe(ORIG_TITLE);
    expect(descMeta()!.content).toBe(ORIG_DESC);
  });

  it("creates the description meta when missing and removes it on return to ar", () => {
    descMeta()!.remove();
    setLanguage("he");
    render(<DocumentMetaSync page="home" />);
    expect(descMeta()!.content).toBe(getPageMeta("home", "he").description);
    act(() => setLanguage("ar"));
    expect(descMeta()).toBeNull();
  });

  it("updates when page prop changes under he", () => {
    setLanguage("he");
    const { rerender } = render(<DocumentMetaSync page="home" />);
    rerender(<DocumentMetaSync page="accessibility" />);
    expect(document.title).toBe(getPageMeta("accessibility", "he").title);
  });
});
