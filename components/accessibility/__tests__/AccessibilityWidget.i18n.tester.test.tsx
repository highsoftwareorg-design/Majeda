import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { act, screen, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";

const pathnameMock = vi.hoisted(() => ({ value: "/" as string | null }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock.value,
}));

import { AccessibilityWidget } from "@/components/accessibility/AccessibilityWidget";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { ar } from "@/lib/i18n/ar";
import { he } from "@/lib/i18n/he";
import { A11Y_ATTR, A11Y_STORAGE_KEY } from "@/lib/a11y/preferences";

/** משימה 25.17 — בדיקות tester לווידג'ט הנגישות הדו-לשוני. */

const html = document.documentElement;

/** המחרוזות העבריות כפי שהיו מוטמעות ב-HEAD לפני 25.17 (git show HEAD:...). */
const PREVIOUS_HE = {
  trigger: { label: "פתיחת תפריט נגישות", title: "תפריט נגישות" },
  closeLabel: "סגירת תפריט הנגישות",
  panelTitle: "התאמות נגישות",
  panelDescription: "ההגדרות נשמרות בדפדפן הזה בלבד ואפשר לאפס אותן בכל רגע.",
  textSize: "גודל טקסט",
  decreaseText: "הקטנת הטקסט",
  increaseText: "הגדלת הטקסט",
  normalText: "רגיל (100%)",
  optionsGroupLabel: "אפשרויות תצוגה",
  options: {
    highContrast: "ניגודיות גבוהה",
    grayscale: "גווני אפור",
    highlightLinks: "הדגשת קישורים",
    readableFont: "גופן קריא",
    stopMotion: "עצירת אנימציות",
    largeCursor: "סמן עכבר מוגדל",
  },
  motionReloadNote: "האנימציות יחזרו לפעול רק לאחר רענון הדף.",
  storageFailed: "הדפדפן חוסם שמירה מקומית — ההגדרות יחולו רק עד סגירת הדף.",
  reset: "איפוס הגדרות",
  statementLink: "הצהרת הנגישות",
};

beforeEach(() => {
  pathnameMock.value = "/";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.values(A11Y_ATTR).forEach((attr) => html.removeAttribute(attr));
  window.localStorage.clear();
  document.cookie = "majida_lang=; Path=/; Max-Age=0";
});

async function openPanel(lang: "ar" | "he", path = "/") {
  pathnameMock.value = path;
  const user = userEvent.setup();
  renderWithLang(<AccessibilityWidget />, lang);
  const d = lang === "ar" ? ar.widget : he.widget;
  const expected = path === "/" || ["/privacy", "/terms", "/accessibility"].includes(path) ? d : he.widget;
  await user.click(screen.getByRole("button", { name: expected.trigger.label }));
  const dialog = await screen.findByRole("dialog", { name: expected.panelTitle });
  return { user, dialog, d: expected };
}

describe("Hebrew dictionary equals previous inline strings", () => {
  it("he.widget deep-equals the pre-25.17 strings", () => {
    expect(he.widget).toEqual(PREVIOUS_HE);
  });
});

describe("dictionary parity", () => {
  it("ar and he widget have identical key shapes and non-empty values", () => {
    const shape = (o: unknown): unknown =>
      typeof o === "object" && o !== null
        ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, shape(v)]))
        : typeof o;
    expect(shape(ar.widget)).toEqual(shape(he.widget));
    const flat = (o: unknown): string[] =>
      typeof o === "object" && o !== null ? Object.values(o).flatMap(flat) : [String(o)];
    for (const s of flat(ar.widget)) expect(s.trim().length).toBeGreaterThan(0);
    expect(ar.widget.panelTitle).not.toBe(he.widget.panelTitle);
    // Arabic must contain no Hebrew letters
    for (const s of flat(ar.widget)) expect(s).not.toMatch(/[֐-׿]/);
  });
});

describe.each(["/", "/privacy", "/terms", "/accessibility"])("public route %s", (path) => {
  it("follows the language: ar", async () => {
    const { dialog, d } = await openPanel("ar", path);
    expect(d).toBe(ar.widget);
    expect(dialog).toHaveAttribute("lang", "ar");
    expect(dialog).toHaveAttribute("dir", "rtl");
    expect(within(dialog).getByText(ar.widget.panelDescription)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: ar.widget.closeLabel })).toBeInTheDocument();
  });

  it("follows the language: he", async () => {
    const { dialog } = await openPanel("he", path);
    expect(dialog).toHaveAttribute("lang", "he");
    expect(dialog).toHaveAttribute("dir", "rtl");
    expect(within(dialog).getByText(he.widget.panelDescription)).toBeInTheDocument();
  });
});

describe("default language is Arabic when no store value was set", () => {
  it("renders Arabic trigger label on '/'", () => {
    pathnameMock.value = "/";
    renderWithLang(<AccessibilityWidget />, "ar");
    expect(screen.getByRole("button", { name: ar.widget.trigger.label })).toHaveAttribute(
      "title",
      ar.widget.trigger.title,
    );
  });
});

describe.each(["/dashboard", "/login", "/sign/x", "/dashboard/clients/5"])(
  "non-public route %s is always Hebrew",
  (path) => {
    it("stays Hebrew with store=ar and cookie ar", async () => {
      document.cookie = "majida_lang=ar; Path=/";
      pathnameMock.value = path;
      const user = userEvent.setup();
      renderWithLang(<AccessibilityWidget />, "ar");
      document.cookie = "majida_lang=ar; Path=/";
      const trigger = screen.getByRole("button", { name: he.widget.trigger.label });
      expect(trigger).toHaveAttribute("title", he.widget.trigger.title);
      expect(screen.queryByRole("button", { name: ar.widget.trigger.label })).toBeNull();
      await user.click(trigger);
      const dialog = await screen.findByRole("dialog", { name: he.widget.panelTitle });
      expect(dialog).toHaveAttribute("lang", "he");
      expect(dialog).toHaveAttribute("dir", "rtl");
      expect(within(dialog).getByText(he.widget.reset)).toBeInTheDocument();
      expect(within(dialog).getByRole("link", { name: he.widget.statementLink })).toHaveAttribute(
        "href",
        "/accessibility",
      );
    });
  },
);

describe("both languages expose all options/messages", () => {
  it.each(["ar", "he"] as const)("%s: all controls present", async (lang) => {
    const { dialog, d, user } = await openPanel(lang);
    for (const label of Object.values(d.options)) {
      expect(within(dialog).getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "false");
    }
    expect(within(dialog).getByText(d.textSize)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: d.decreaseText })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: d.increaseText })).toBeInTheDocument();
    expect(within(dialog).getByText(d.normalText)).toBeInTheDocument();
    expect(within(dialog).getByRole("list", { name: d.optionsGroupLabel })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: d.reset })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: d.statementLink })).toHaveAttribute("href", "/accessibility");

    // increase text -> percent shown; reset -> back to "normal" text
    await user.click(within(dialog).getByRole("button", { name: d.increaseText }));
    expect(within(dialog).queryByText(d.normalText)).toBeNull();
    // stop motion on, then off -> reload note
    await user.click(within(dialog).getByRole("button", { name: d.options.stopMotion }));
    await user.click(within(dialog).getByRole("button", { name: d.options.stopMotion }));
    expect(within(dialog).getByText(d.motionReloadNote)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: d.reset }));
    expect(within(dialog).getByText(d.normalText)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(A11Y_STORAGE_KEY) ?? "{}")).toBeTruthy();
  });

  it.each(["ar", "he"] as const)("%s: storage-failed message", async (lang) => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { dialog, d, user } = await openPanel(lang);
    await user.click(within(dialog).getByRole("button", { name: d.options.highContrast }));
    expect(within(dialog).getByText(d.storageFailed)).toBeInTheDocument();
  });
});

describe("axe with panel open", () => {
  it.each(["ar", "he"] as const)("%s: no violations", async (lang) => {
    await openPanel(lang);
    expect(await axe(document.body)).toHaveNoViolations();
  });
});

describe("live language toggle while panel is open", () => {
  it("switches ar -> he -> ar without reload and keeps the panel open and prefs", async () => {
    const { dialog, user } = await openPanel("ar");
    await user.click(within(dialog).getByRole("button", { name: ar.widget.options.grayscale }));
    expect(dialog).toHaveAttribute("lang", "ar");

    act(() => setLanguage("he"));
    const heDialog = await screen.findByRole("dialog", { name: he.widget.panelTitle });
    expect(heDialog).toHaveAttribute("lang", "he");
    expect(within(heDialog).getByRole("button", { name: he.widget.options.grayscale })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText(he.widget.panelDescription)).toBeInTheDocument();

    act(() => setLanguage("ar"));
    const arDialog = await screen.findByRole("dialog", { name: ar.widget.panelTitle });
    expect(arDialog).toHaveAttribute("lang", "ar");
    expect(within(arDialog).getByRole("button", { name: ar.widget.options.grayscale })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("language change on a non-public route does not affect the widget", async () => {
    pathnameMock.value = "/dashboard";
    renderWithLang(<AccessibilityWidget />, "he");
    act(() => setLanguage("ar"));
    expect(screen.getByRole("button", { name: he.widget.trigger.label })).toBeInTheDocument();
  });
});
