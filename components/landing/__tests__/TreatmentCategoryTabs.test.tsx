import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithLang } from "@/lib/i18n/test-utils";
import userEvent from "@testing-library/user-event";
import { Tabs } from "radix-ui";
import { TreatmentCategoryTabs } from "@/components/landing/TreatmentCategoryTabs";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";

/**
 * 20.17: לשוניות קטגוריות הטיפולים (RTL, roving tabindex, aria-controls, סמן, reduced-motion).
 * אין תלות בזמן אמת: מדידת הסמן מדומה דרך offsetLeft/offsetWidth, ו-matchMedia מדומה.
 */

const TAB_WIDTH = 120;

function Harness({ initial = TREATMENT_MENU[0].id }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <TreatmentCategoryTabs categories={TREATMENT_MENU} value={value} onValueChange={setValue}>
      {TREATMENT_MENU.map((category) => (
        <Tabs.Content key={category.id} value={category.id} data-testid={`panel-${category.id}`}>
          <p>{`תוכן ${category.id}`}</p>
        </Tabs.Content>
      ))}
    </TreatmentCategoryTabs>
  );
}

/** Radix מרנדר פאנל לא פעיל עם `hidden` (או לא מרנדר כלל); בשני המקרים הוא אינו גלוי. */
function expectPanelHidden(id: string) {
  const panel = screen.queryByTestId(`panel-${id}`);
  if (panel) expect(panel).not.toBeVisible();
}

function mockMatchMedia(reduced: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

const originalMatchMedia = window.matchMedia;
const originalScrollIntoView = Element.prototype.scrollIntoView;
let scrollIntoViewMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // jsdom אינו מודד פריסה: כל לשונית מקבלת מיקום לפי האינדקס שלה.
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    const id = this.dataset.treatmentTab;
    const index = TREATMENT_MENU.findIndex((c) => c.id === id);
    return index < 0 ? 0 : index * TAB_WIDTH;
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.treatmentTab ? TAB_WIDTH : 0;
  });
  scrollIntoViewMock = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoViewMock as unknown as typeof Element.prototype.scrollIntoView;
  mockMatchMedia(false);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.matchMedia = originalMatchMedia;
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

describe("TreatmentCategoryTabs", () => {
  it("renders a labelled tablist with one tab per category", () => {
    renderWithLang(<Harness />, "he");
    const tablist = screen.getByRole("tablist", { name: "קטגוריות טיפולים" });
    expect(tablist).toBeInTheDocument();
    expect(within(tablist).getAllByRole("tab")).toHaveLength(TREATMENT_MENU.length);
  });

  it("names each tab by the category title only (the item count is aria-hidden)", () => {
    renderWithLang(<Harness />, "he");
    for (const category of TREATMENT_MENU) {
      const tab = screen.getByRole("tab", { name: category.title });
      const count = within(tab).getByText(String(category.items.length), { selector: "span" });
      expect(count).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("selects the first tab by default and Tab key lands on the selected tab (roving tabindex)", async () => {
    const user = userEvent.setup();
    renderWithLang(<Harness />, "he");
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    tabs.slice(1).forEach((tab) => expect(tab).toHaveAttribute("aria-selected", "false"));

    // Radix מציב tabindex=0 על לשונית אחת בלבד לאחר כניסת פוקוס לקבוצה; Tab מגיע ללשונית הנבחרת.
    await user.tab();
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    tabs.slice(1).forEach((tab) => expect(tab).toHaveAttribute("tabindex", "-1"));
  });

  it("clicking a tab changes the selection and swaps the visible panel", async () => {
    const user = userEvent.setup();
    renderWithLang(<Harness />, "he");
    const second = TREATMENT_MENU[1];

    expect(screen.getByTestId(`panel-${TREATMENT_MENU[0].id}`)).toBeVisible();
    // Radix מרנדר פאנל לא פעיל עם hidden (לא מוצג)
    expectPanelHidden(second.id);

    await user.click(screen.getByRole("tab", { name: second.title }));

    expect(screen.getByRole("tab", { name: second.title })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId(`panel-${second.id}`)).toBeVisible();
    expectPanelHidden(TREATMENT_MENU[0].id);
  });

  it("RTL keyboard: ArrowLeft moves to the next tab, ArrowRight to the previous", async () => {
    const user = userEvent.setup();
    renderWithLang(<Harness />, "he");
    const tabs = screen.getAllByRole("tab");

    tabs[0].focus();
    await user.keyboard("{ArrowLeft}");
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveAttribute("tabindex", "0");
    expect(tabs[0]).toHaveAttribute("tabindex", "-1");

    await user.keyboard("{ArrowLeft}");
    expect(tabs[2]).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
  });

  it("Home and End jump to the first and last tab", async () => {
    const user = userEvent.setup();
    renderWithLang(<Harness />, "he");
    const tabs = screen.getAllByRole("tab");

    tabs[0].focus();
    await user.keyboard("{End}");
    expect(tabs[tabs.length - 1]).toHaveFocus();
    expect(tabs[tabs.length - 1]).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Home}");
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });

  it("every tab's aria-controls points at an existing tabpanel labelled by that tab", () => {
    renderWithLang(<Harness />, "he");
    // רק הפאנל הפעיל מרונדר בהרכבה זו; לכן עוברים על כל לשונית אחרי בחירתה בנפרד.
    const active = screen.getAllByRole("tab")[0];
    const controls = active.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    const panel = document.getElementById(controls!);
    expect(panel).not.toBeNull();
    expect(panel).toHaveAttribute("role", "tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", active.id);
  });

  it("aria-controls resolves to an existing panel for each tab once it is selected", async () => {
    const user = userEvent.setup();
    renderWithLang(<Harness />, "he");
    for (const category of TREATMENT_MENU) {
      const tab = screen.getByRole("tab", { name: category.title });
      await user.click(tab);
      const panel = document.getElementById(tab.getAttribute("aria-controls")!);
      expect(panel, category.id).not.toBeNull();
      expect(panel).toHaveAttribute("role", "tabpanel");
      expect(panel).toBe(screen.getByTestId(`panel-${category.id}`));
    }
  });

  it("the tab row scrolls horizontally (overflow-x-auto) and sets RTL on the root", () => {
    const { container } = renderWithLang(<Harness />, "he");
    expect(screen.getByRole("tablist").className).toMatch(/(^|\s)overflow-x-auto(\s|$)/);
    expect(container.querySelector('[dir="rtl"]')).not.toBeNull();
  });

  it("tabs meet the 44px touch target class", () => {
    renderWithLang(<Harness />, "he");
    screen.getAllByRole("tab").forEach((tab) => expect(tab.className).toMatch(/(^|\s)min-h-11(\s|$)/));
  });

  describe("indicator", () => {
    it("is a single aria-hidden decorative element", () => {
      const { container } = renderWithLang(<Harness />, "he");
      const indicators = container.querySelectorAll("[data-treatment-indicator]");
      expect(indicators).toHaveLength(1);
      expect(indicators[0]).toHaveAttribute("aria-hidden", "true");
    });

    it("is positioned over the active tab via transform (translateX + scaleX from measurements)", () => {
      const { container } = renderWithLang(<Harness />, "he");
      const indicator = container.querySelector<HTMLElement>("[data-treatment-indicator]")!;
      expect(indicator.style.transform).toBe(`translateX(0px) scaleX(${TAB_WIDTH})`);
      expect(indicator.className).toMatch(/(^|\s)opacity-100(\s|$)/);
    });

    it("moves to the newly active tab on selection", async () => {
      const user = userEvent.setup();
      const { container } = renderWithLang(<Harness />, "he");
      await user.click(screen.getByRole("tab", { name: TREATMENT_MENU[2].title }));
      const indicator = container.querySelector<HTMLElement>("[data-treatment-indicator]")!;
      expect(indicator.style.transform).toBe(`translateX(${2 * TAB_WIDTH}px) scaleX(${TAB_WIDTH})`);
    });

    it("has a transition normally and none under motion-reduce, with no inline transition", () => {
      const { container } = renderWithLang(<Harness />, "he");
      const indicator = container.querySelector<HTMLElement>("[data-treatment-indicator]")!;
      expect(indicator.className).toMatch(/(^|\s)transition-transform(\s|$)/);
      expect(indicator.className).toMatch(/motion-reduce:transition-none/);
      expect(indicator.style.transition).toBe("");
    });
  });

  describe("scrolling the active tab into view", () => {
    it("does not scroll on the first render", () => {
      renderWithLang(<Harness />, "he");
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    });

    it("scrolls smoothly after a selection change by default", async () => {
      const user = userEvent.setup();
      renderWithLang(<Harness />, "he");
      await user.click(screen.getByRole("tab", { name: TREATMENT_MENU[1].title }));
      expect(scrollIntoViewMock).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: "smooth", inline: "center", block: "nearest" }),
      );
    });

    it("uses behavior auto (instant) when prefers-reduced-motion is set", async () => {
      mockMatchMedia(true);
      const user = userEvent.setup();
      renderWithLang(<Harness />, "he");
      await user.click(screen.getByRole("tab", { name: TREATMENT_MENU[1].title }));
      expect(scrollIntoViewMock).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
      expect(scrollIntoViewMock).not.toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    });
  });
});
