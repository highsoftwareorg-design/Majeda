import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { Footer } from "@/components/landing/Footer";
import { Hero } from "@/components/landing/Hero";
import { setLanguage } from "@/lib/i18n/language-store";
import { LANG_COOKIE } from "@/lib/i18n/types";
import AccessibilityPage from "@/app/accessibility/page";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";

const html = () => document.documentElement;

beforeEach(() => {
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0`;
  window.history.pushState({}, "", "/");
  act(() => setLanguage("ar"));
});
afterEach(() => {
  act(() => setLanguage("he"));
  html().lang = "he";
  html().dir = "rtl";
  html().removeAttribute("data-lang");
  document.cookie = `${LANG_COOKIE}=; Path=/; Max-Age=0`;
});

describe("LanguageSwitch", () => {
  it("group has role=group and Arabic aria-label under ar", () => {
    render(<LanguageSwitch />);
    expect(screen.getByRole("group", { name: "اختيار اللغة" })).toBeInTheDocument();
  });

  it("group aria-label switches to Hebrew under he", () => {
    render(<LanguageSwitch />);
    act(() => setLanguage("he"));
    expect(screen.getByRole("group", { name: "בחירת שפה" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "اختيار اللغة" })).toBeNull();
  });

  it("renders two buttons, each labelled in its own language with its own lang attr", () => {
    render(<LanguageSwitch />);
    const buttons = within(screen.getByRole("group")).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    const ar = screen.getByRole("button", { name: "العربية" });
    const he = screen.getByRole("button", { name: "עברית" });
    expect(ar).toHaveAttribute("lang", "ar");
    expect(he).toHaveAttribute("lang", "he");
    expect(ar).toHaveAttribute("type", "button");
    expect(he).toHaveAttribute("type", "button");
  });

  it("aria-pressed: exactly one true, following the active language", () => {
    render(<LanguageSwitch />);
    const ar = screen.getByRole("button", { name: "العربية" });
    const he = screen.getByRole("button", { name: "עברית" });
    expect(ar).toHaveAttribute("aria-pressed", "true");
    expect(he).toHaveAttribute("aria-pressed", "false");
    act(() => setLanguage("he"));
    expect(ar).toHaveAttribute("aria-pressed", "false");
    expect(he).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
  });

  it("clicking Hebrew writes the cookie and sets <html lang=he dir=rtl>", () => {
    render(<LanguageSwitch />);
    fireEvent.click(screen.getByRole("button", { name: "עברית" }));
    expect(document.cookie).toContain(`${LANG_COOKIE}=he`);
    expect(html().lang).toBe("he");
    expect(html().dir).toBe("rtl");
    expect(html().getAttribute("data-lang")).toBe("he");
    expect(screen.getByRole("button", { name: "עברית" })).toHaveAttribute("aria-pressed", "true");
  });

  it("clicking Arabic returns to ar (cookie + html)", () => {
    render(<LanguageSwitch />);
    fireEvent.click(screen.getByRole("button", { name: "עברית" }));
    fireEvent.click(screen.getByRole("button", { name: "العربية" }));
    expect(document.cookie).toContain(`${LANG_COOKIE}=ar`);
    expect(html().lang).toBe("ar");
    expect(html().getAttribute("data-lang")).toBe("ar");
  });

  it("does not navigate (no URL change, no history push, no anchor/form)", () => {
    const before = window.location.href;
    const len = window.history.length;
    const { container } = render(<LanguageSwitch />);
    expect(container.querySelector("a, form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "עברית" }));
    expect(window.location.href).toBe(before);
    expect(window.history.length).toBe(len);
  });

  it("click on the already-active language is harmless", () => {
    render(<LanguageSwitch />);
    fireEvent.click(screen.getByRole("button", { name: "العربية" }));
    expect(html().lang).toBe("ar");
    expect(screen.getByRole("button", { name: "العربية" })).toHaveAttribute("aria-pressed", "true");
  });

  it("buttons are keyboard-activatable natives and have 44px target classes", () => {
    render(<LanguageSwitch />);
    for (const b of screen.getAllByRole("button")) {
      expect(b.tagName).toBe("BUTTON");
      expect(b.className).toMatch(/\bmin-h-11\b/);
      expect(b.className).toMatch(/\bmin-w-11\b/);
      expect(b.className).toMatch(/focus-visible:outline/);
      expect(b).not.toHaveAttribute("tabindex", "-1");
    }
  });

  it("forwards className to the group", () => {
    render(<LanguageSwitch className="custom-x" />);
    expect(screen.getByRole("group").className).toContain("custom-x");
  });

  it("axe clean in ar and he", async () => {
    const { container } = render(<LanguageSwitch />);
    expect(await axe(container)).toHaveNoViolations();
    act(() => setLanguage("he"));
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("LanguageSwitch integration", () => {
  it("Hero contains one switch inside the top bar", () => {
    const { container } = render(<Hero />);
    const bar = container.querySelector("[data-hero-top-bar]")!;
    expect(bar).not.toBeNull();
    expect(bar.querySelectorAll("[data-language-switch]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-language-switch]")).toHaveLength(1);
  });

  it("Footer contains one switch", () => {
    const { container } = render(<Footer />);
    const f = container.querySelector("footer")!;
    expect(f.querySelectorAll("[data-language-switch]")).toHaveLength(1);
    expect(within(f).getAllByRole("button")).toHaveLength(2);
  });

  it.each([
    ["privacy", PrivacyPage],
    ["terms", TermsPage],
    ["accessibility", AccessibilityPage],
  ])("%s page has a header switch plus the Footer switch, and axe is clean", async (_n, Page) => {
    const { container } = render(<Page />);
    expect(container.querySelectorAll("[data-language-switch]")).toHaveLength(2);
    expect(container.querySelectorAll("header [data-language-switch]")).toHaveLength(1);
    expect(container.querySelectorAll("footer [data-language-switch]")).toHaveLength(1);
    expect(await axe(container)).toHaveNoViolations();
  });
});
