import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { renderWithLang } from "@/lib/i18n/test-utils";
import userEvent from "@testing-library/user-event";
import { TreatmentMenuSection } from "@/components/landing/TreatmentMenuSection";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";

/**
 * 20.19: סקשן "הטיפולים שלנו" המורכב מחדש (לשוניות + כרטיסים + דיאלוג יחיד).
 * הפאנלים הלא-פעילים נשארים ב-DOM אך `aria-hidden` + `inert`.
 */

const [firstCategory, secondCategory] = TREATMENT_MENU;

const originalMatchMedia = window.matchMedia;
const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

function setup() {
  return userEvent.setup({ delay: null });
}

function panelOf(categoryId: string, container: HTMLElement): HTMLElement {
  const tab = container.querySelector(`[data-treatment-tab="${categoryId}"]`)!;
  return document.getElementById(tab.getAttribute("aria-controls")!)!;
}

describe("TreatmentMenuSection — structure", () => {
  it("is the #treatments light champagne band with its data hooks and labelled by the h2", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const section = container.querySelector("section#treatments")!;
    expect(section).not.toBeNull();
    expect(section).toHaveAttribute("data-treatments");
    expect(section).toHaveAttribute("data-treatment-menu");
    expect(section).toHaveAttribute("data-band", "light");
    expect(section).toHaveAttribute("data-band-tone", "champagne");
    expect(section.className).toMatch(/(^|\s)bg-champagne-wash(\s|$)/);
    const h2 = section.querySelector("h2")!;
    expect(section.getAttribute("aria-labelledby")).toBe(h2.id);
    expect(h2.id).toBe("treatments-heading");
    expect(section.querySelector("[data-section-heading]")).not.toBeNull();
  });

  it("shows the h2 'הטיפולים שלנו' and no '01 / הטיפולים' eyebrow", () => {
    renderWithLang(<TreatmentMenuSection />, "he");
    expect(screen.getByRole("heading", { level: 2, name: /הטיפולים שלנו/ })).toBeInTheDocument();
    expect(screen.queryByText("01 / הטיפולים")).not.toBeInTheDocument();
  });

  it("has exactly one image: the atmosphere image; no <img> inside the cards", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    const wrapper = container.querySelector('[data-landing-image="treatments"]')!;
    expect(wrapper).toContainElement(imgs[0] as HTMLElement);
    expect(wrapper.querySelector("[data-landing-parallax]")).not.toBeNull();
    container
      .querySelectorAll("[data-treatment-card]")
      .forEach((card) => expect(card.querySelector("img")).toBeNull());
  });

  it("renders a tablist with one tab per category, first selected by default; no filter buttons", () => {
    renderWithLang(<TreatmentMenuSection />, "he");
    const tabs = within(screen.getByRole("tablist", { name: "קטגוריות טיפולים" })).getAllByRole("tab");
    expect(tabs).toHaveLength(TREATMENT_MENU.length);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: firstCategory.title })).toBeInTheDocument();
    expect(document.querySelector("[aria-pressed]")).toBeNull();
    expect(document.querySelector("[aria-expanded]")).toBeNull();
  });

  it("renders every category panel in the DOM, with a <ul data-treatment-cards> of <li data-treatment-card>", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const lists = container.querySelectorAll("ul[data-treatment-cards]");
    expect(lists).toHaveLength(TREATMENT_MENU.length);
    TREATMENT_MENU.forEach((category, i) => {
      const lis = lists[i].querySelectorAll(":scope > li[data-treatment-card]");
      expect(lis).toHaveLength(category.items.length);
    });
  });

  it("has no prices anywhere in the DOM (₪, ש\"ח, מחיר)", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const text = container.textContent ?? "";
    expect(text).not.toContain("₪");
    expect(text).not.toContain('ש"ח');
    expect(text).not.toContain("ש״ח");
    expect(text).not.toContain("מחיר");
  });

  it("uses light-band text tokens only and no physical direction classes (indicator anchor excepted)", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const clone = container.querySelector("section#treatments")!.cloneNode(true) as HTMLElement;
    // החריג המתועד היחיד: עוגן הסמן (left-0 + origin-left), נמדד ב-offsetLeft.
    clone.querySelectorAll("[data-treatment-indicator]").forEach((el) => el.remove());
    const html = clone.outerHTML;
    expect(html).not.toMatch(/text-(gold-pale|champagne-muted|champagne|gold-light|gold)(?=[\s"])/);
    expect(html).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
    expect(html).not.toMatch(/text-left|text-right/);
  });
});

describe("TreatmentMenuSection — active category and panels", () => {
  it("shows every treatment of the active category as a button inside the visible panel", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const panel = screen.getByRole("tabpanel");
    expect(panel).toBe(panelOf(firstCategory.id, container));
    const buttons = within(panel).getAllByRole("button");
    expect(buttons).toHaveLength(firstCategory.items.length);
    for (const item of firstCategory.items) {
      const match = buttons.find((b) => (b.textContent ?? "").includes(item.name));
      expect(match, item.name).toBeDefined();
      expect(match).toHaveAttribute("aria-haspopup", "dialog");
    }
  });

  it("hides inactive panels from assistive tech and focus (aria-hidden + inert)", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const active = panelOf(firstCategory.id, container);
    expect(active).toHaveAttribute("aria-hidden", "false");
    expect(active).not.toHaveAttribute("inert");
    for (const category of TREATMENT_MENU.slice(1)) {
      const panel = panelOf(category.id, container);
      expect(panel, category.id).toHaveAttribute("aria-hidden", "true");
      expect(panel, category.id).toHaveAttribute("inert");
    }
    // לא נגישים דרך role
    for (const item of secondCategory.items) {
      expect(
        screen.queryAllByRole("button").some((b) => (b.textContent ?? "").includes(item.name)),
      ).toBe(false);
    }
  });

  it("switching category shows the new treatments and hides (inert/aria-hidden) the previous ones", async () => {
    const user = setup();
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");

    await user.click(screen.getByRole("tab", { name: secondCategory.title }));

    expect(screen.getByRole("tab", { name: secondCategory.title })).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    expect(panel).toBe(panelOf(secondCategory.id, container));
    expect(within(panel).getAllByRole("button")).toHaveLength(secondCategory.items.length);
    for (const item of secondCategory.items) {
      expect(
        within(panel)
          .getAllByRole("button")
          .some((b) => (b.textContent ?? "").includes(item.name)),
        item.name,
      ).toBe(true);
    }

    const previous = panelOf(firstCategory.id, container);
    expect(previous).toHaveAttribute("aria-hidden", "true");
    expect(previous).toHaveAttribute("inert");
    expect(previous.className).toMatch(/(^|\s)opacity-0(\s|$)/);
    expect(panel.className).toMatch(/(^|\s)opacity-100(\s|$)/);
  });

  it("reaches every treatment by selecting its category", async () => {
    const user = setup();
    renderWithLang(<TreatmentMenuSection />, "he");
    for (const category of TREATMENT_MENU) {
      await user.click(screen.getByRole("tab", { name: category.title }));
      const buttons = within(screen.getByRole("tabpanel")).getAllByRole("button");
      expect(buttons).toHaveLength(category.items.length);
    }
  });

  it("keeps cards free of descriptions (they live in the dialog only)", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    expect(container.textContent ?? "").not.toContain(firstCategory.items[0].description);
  });

  it("shows the Latin device name inside a <bdi> on the card", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    const panel = panelOf(firstCategory.id, container);
    const bdiText = [...panel.querySelectorAll("bdi")].map((b) => b.textContent);
    for (const item of firstCategory.items) {
      if (item.device) expect(bdiText).toContain(item.device);
    }
  });
});

describe("TreatmentMenuSection — detail dialog", () => {
  it("opens one dialog with the full description and closes it with Escape, restoring focus to the card", async () => {
    const user = setup();
    renderWithLang(<TreatmentMenuSection />, "he");
    const item = firstCategory.items[0];
    const card = within(screen.getByRole("tabpanel"))
      .getAllByRole("button")
      .find((b) => (b.textContent ?? "").includes(item.name))!;

    await user.click(card);
    const dialog = screen.getByRole("dialog", { name: item.name });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)?.textContent).toBe(
      item.description,
    );

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(card).toHaveFocus());
  });

  it("every TREATMENT_MENU item opens in the dialog with its full description", async () => {
    const user = setup();
    renderWithLang(<TreatmentMenuSection />, "he");
    for (const category of TREATMENT_MENU) {
      await user.click(screen.getByRole("tab", { name: category.title }));
      for (const item of category.items) {
        const card = within(screen.getByRole("tabpanel"))
          .getAllByRole("button")
          .find((b) => (b.textContent ?? "").includes(item.name))!;
        expect(card, item.name).toBeDefined();
        await user.click(card);

        const dialog = screen.getByRole("dialog", { name: item.name });
        const description = document.getElementById(dialog.getAttribute("aria-describedby")!);
        expect(description?.textContent, item.name).toBe(item.description);
        if (item.device) expect(dialog.querySelector("bdi")).toHaveTextContent(item.device);
        expect(within(dialog).getByText(category.title)).toBeInTheDocument();
        // אין מחיר גם בדיאלוג
        expect(dialog.textContent ?? "").not.toMatch(/₪|ש"ח|ש״ח|מחיר/);

        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await waitFor(() => expect(card).toHaveFocus());
      }
    }
  });
});

describe("TreatmentMenuSection — source guards (comments stripped)", () => {
  const root = path.resolve(__dirname, "../../..");
  const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
  /** מסיר הערות בלוק (כולל JSX) והערות שורה, כדי שהתיעוד לא יפעיל את הבדיקה. */
  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

  const files = {
    section: "components/landing/TreatmentMenuSection.tsx",
    tabs: "components/landing/TreatmentCategoryTabs.tsx",
    card: "components/landing/TreatmentCard.tsx",
    dialog: "components/landing/TreatmentDetailDialog.tsx",
  };

  it("has no ChevronDown / aria-expanded / aria-pressed in any of the new files", () => {
    for (const rel of Object.values(files)) {
      const code = stripComments(read(rel));
      expect(code, rel).not.toMatch(/ChevronDown/);
      expect(code, rel).not.toMatch(/aria-expanded/);
      expect(code, rel).not.toMatch(/aria-pressed/);
    }
  });

  it("uses next/image only in TreatmentMenuSection, exactly once (the atmosphere image)", () => {
    for (const rel of [files.tabs, files.card, files.dialog]) {
      const code = stripComments(read(rel));
      expect(code, rel).not.toMatch(/next\/image/);
      expect(code, rel).not.toMatch(/<img[\s>]/);
    }
    const section = stripComments(read(files.section));
    expect(section.match(/<Image[\s>]/g) ?? []).toHaveLength(1);
    expect(section).toMatch(/SECTION_IMAGES\.treatments/);
    expect(section).not.toMatch(/<img[\s>]/);
  });

  it("uses no physical direction classes in the new files (documented indicator anchor excepted)", () => {
    const physical =
      /^(?:[a-z0-9-]+:)*-?(?:ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|float-left|float-right|scroll-ml|scroll-mr)(?:-|$)/;
    for (const [name, rel] of Object.entries(files)) {
      const tokens = stripComments(read(rel)).split(/[\s"'`{}]+/);
      const offenders = tokens.filter((t) => {
        if (name === "tabs" && (t === "left-0" || t === "origin-left")) return false; // חריג מתועד
        return physical.test(t);
      });
      expect(offenders, rel).toEqual([]);
    }
    // החריג קיים רק בקובץ הלשוניות ומתועד בהערת הקובץ
    const tabsRaw = read(files.tabs);
    expect(tabsRaw).toMatch(/left-0/);
    expect(tabsRaw).toMatch(/חריג מכלל "מאפיינים לוגיים בלבד"/);
    for (const rel of [files.section, files.card, files.dialog]) {
      expect(stripComments(read(rel)), rel).not.toMatch(/(^|[\s"'`:])left-0/);
    }
  });

  it("contains no price strings in the new files or the menu data", () => {
    for (const rel of [...Object.values(files), "lib/landing/treatment-menu.ts"]) {
      const code = stripComments(read(rel));
      expect(code, rel).not.toMatch(/₪|ש"ח|ש״ח|מחיר/);
    }
  });
});

describe("TREATMENT_MENU data", () => {
  it("has four non-empty categories", () => {
    expect(TREATMENT_MENU).toHaveLength(4);
    for (const category of TREATMENT_MENU) {
      expect(category.items.length).toBeGreaterThan(0);
    }
  });

  it("has unique category ids and unique item names", () => {
    const ids = TREATMENT_MENU.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names = TREATMENT_MENU.flatMap((c) => c.items.map((i) => i.name));
    expect(new Set(names).size).toBe(names.length);
  });

  it("every item has a Hebrew name and a non-empty description", () => {
    const hebrew = /[֐-׿]/;
    for (const category of TREATMENT_MENU) {
      for (const item of category.items) {
        expect(hebrew.test(item.name), item.name).toBe(true);
        expect(item.description.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
