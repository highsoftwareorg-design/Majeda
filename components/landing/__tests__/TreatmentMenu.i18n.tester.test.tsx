/**
 * משימה 25.8 (tester) — דו-לשוניות של TreatmentMenuSection / Tabs / Card / DetailDialog + closeLabel.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";

import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { TreatmentMenuSection } from "@/components/landing/TreatmentMenuSection";
import { TreatmentCard } from "@/components/landing/TreatmentCard";
import { TreatmentDetailDialog } from "@/components/landing/TreatmentDetailDialog";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";
import { getLocalizedMenu } from "@/lib/i18n/treatment-menu";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";

const HEBREW_RE = /[֐-׿]/;
const first = TREATMENT_MENU[0];
const firstItem = first.items[0];
const arMenu = getLocalizedMenu("ar");

const originalMatchMedia = window.matchMedia;
const originalScroll = Element.prototype.scrollIntoView;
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
  Element.prototype.scrollIntoView = originalScroll;
});

describe("25.8 — TreatmentMenuSection in Arabic", () => {
  it("tab labels are the Arabic category titles; heading/intro/tablist label from the Arabic dictionary", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "ar");
    for (const c of arMenu) {
      const tab = container.querySelector(`[data-treatment-tab="${c.id}"]`)!;
      expect(tab.textContent).toContain(c.title);
    }
    expect(screen.getByRole("tablist", { name: landingAr.treatments.tabsLabel })).toBeInTheDocument();
    expect(screen.getByText(landingAr.treatments.intro)).toBeInTheDocument();
  });

  it("cards show the untranslated Hebrew name and the Latin device, with Arabic link text", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "ar");
    const card = within(container.querySelector("[data-treatment-card]") as HTMLElement);
    expect(card.getByText(firstItem.name)).toBeInTheDocument();
    expect(card.getByText(firstItem.device!)).toBeInTheDocument();
    expect(card.getByText(landingAr.treatments.cardLink)).toBeInTheDocument();
  });

  it("no Hebrew in the section besides treatment names and the language switch", () => {
    const { container } = renderWithLang(<TreatmentMenuSection />, "ar");
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelector("[data-language-switch]")?.remove();
    for (const el of clone.querySelectorAll("[data-treatment-card] span.font-heading")) el.remove();
    for (const el of clone.querySelectorAll("[alt],[aria-label],[title]")) {
      for (const a of ["alt", "aria-label", "title"]) expect(el.getAttribute(a) ?? "").not.toMatch(HEBREW_RE);
    }
    expect(clone.textContent).not.toMatch(HEBREW_RE);
  });
});

describe("25.8 — TreatmentMenuSection in Hebrew equals previous Hebrew", () => {
  it("tabs show source titles; dialog shows source description and Hebrew labels", async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = renderWithLang(<TreatmentMenuSection />, "he");
    for (const c of TREATMENT_MENU) {
      expect(container.querySelector(`[data-treatment-tab="${c.id}"]`)!.textContent).toContain(c.title);
    }
    await user.click(screen.getAllByRole("button", { name: new RegExp(firstItem.name.replace(/[()]/g, "\\$&")) })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(firstItem.description)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "סגירה" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "לקביעת תור" })).toBeInTheDocument();
  });
});

describe("25.8 — DetailDialog language", () => {
  it.each(["ar", "he"] as const)("dialog content has lang=%s and dir=rtl", async (lang) => {
    const menu = getLocalizedMenu(lang);
    renderWithLang(
      <TreatmentDetailDialog
        open
        onOpenChange={() => {}}
        item={menu[0].items[0]}
        category={{ id: menu[0].id, title: menu[0].title }}
      />,
      lang,
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("lang", lang);
    expect(dialog).toHaveAttribute("dir", "rtl");
  });

  it("close button and CTA are Arabic in ar and Hebrew in he; name untranslated, description translated", async () => {
    const m = arMenu[0];
    renderWithLang(
      <TreatmentDetailDialog open onOpenChange={() => {}} item={m.items[0]} category={{ id: m.id, title: m.title }} />,
      "ar",
    );
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: landingAr.treatments.dialogCloseLabel });
    expect(close).toHaveAttribute("aria-label", "إغلاق");
    expect(close.textContent).toContain("إغلاق");
    expect(within(dialog).getByRole("link", { name: landingAr.treatments.dialogCta })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: firstItem.name })).toBeInTheDocument();
    expect(within(dialog).getByText(m.items[0].description)).toBeInTheDocument();
    expect(dialog.textContent).not.toContain(firstItem.description);
  });

  it("live toggle while the dialog is open flips lang, close label and CTA", async () => {
    const m = arMenu[0];
    function Both() {
      return (
        <TreatmentDetailDialog open onOpenChange={() => {}} item={m.items[0]} category={{ id: m.id, title: m.title }} />
      );
    }
    renderWithLang(<Both />, "ar");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("lang", "ar");
    act(() => setLanguage("he"));
    expect(screen.getByRole("dialog")).toHaveAttribute("lang", "he");
    expect(screen.getByRole("button", { name: landingHe.treatments.dialogCloseLabel })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: landingHe.treatments.dialogCta })).toBeInTheDocument();
    act(() => setLanguage("ar"));
    expect(screen.getByRole("dialog")).toHaveAttribute("lang", "ar");
  });
});

describe("25.8 — live toggle of the whole section", () => {
  it("tabs, cards and the open dialog description follow setLanguage", async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = renderWithLang(<TreatmentMenuSection />, "ar");
    const tab = () => container.querySelector(`[data-treatment-tab="${first.id}"]`)!;
    expect(tab().textContent).toContain(arMenu[0].title);
    act(() => setLanguage("he"));
    expect(tab().textContent).toContain(first.title);
    expect(screen.getAllByText(landingHe.treatments.cardLink).length).toBeGreaterThan(0);
    act(() => setLanguage("ar"));
    expect(tab().textContent).toContain(arMenu[0].title);
    await user.click(screen.getAllByRole("button", { name: new RegExp(firstItem.name.replace(/[()]/g, "\\$&")) })[0]);
    expect(await screen.findByText(arMenu[0].items[0].description)).toBeInTheDocument();
    act(() => setLanguage("he"));
    expect(screen.getByText(firstItem.description)).toBeInTheDocument();
    expect(screen.queryByText(arMenu[0].items[0].description)).toBeNull();
  });
});

describe("25.8 — ui/dialog closeLabel", () => {
  function Admin(props: { closeLabel?: string }) {
    return (
      <Dialog open>
        <DialogContent {...props}>
          <DialogTitle>כותרת</DialogTitle>
          <DialogDescription>תיאור</DialogDescription>
        </DialogContent>
      </Dialog>
    );
  }

  it("default closeLabel stays 'סגירה' (aria-label + sr-only) for admin usage", () => {
    render(<Admin />);
    const close = screen.getByRole("button", { name: "סגירה" });
    expect(close).toHaveAttribute("aria-label", "סגירה");
    expect(close.querySelector(".sr-only")?.textContent).toBe("סגירה");
  });

  it("custom closeLabel applies to both aria-label and sr-only text", () => {
    render(<Admin closeLabel="إغلاق" />);
    const close = screen.getByRole("button", { name: "إغلاق" });
    expect(close.querySelector(".sr-only")?.textContent).toBe("إغلاق");
    expect(screen.queryByRole("button", { name: "סגירה" })).toBeNull();
  });

  it("closeLabel is not forwarded to the DOM as an attribute", () => {
    render(<Admin closeLabel="x" />);
    expect(screen.getByRole("dialog").hasAttribute("closelabel")).toBe(false);
  });
});

describe("25.8 — TreatmentCard link text", () => {
  it.each([
    ["ar", landingAr.treatments.cardLink],
    ["he", landingHe.treatments.cardLink],
  ] as const)("%s", (lang, text) => {
    renderWithLang(
      <TreatmentCard item={firstItem} category={{ id: first.id, title: first.title }} onSelect={() => {}} />,
      lang,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText(firstItem.name)).toBeInTheDocument();
  });
});

describe("25.8 — axe in both languages", () => {
  it.each(["ar", "he"] as const)("TreatmentMenuSection (%s)", async (lang) => {
    const { container } = renderWithLang(<TreatmentMenuSection />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each(["ar", "he"] as const)("open TreatmentDetailDialog (%s)", async (lang) => {
    const menu = getLocalizedMenu(lang);
    renderWithLang(
      <TreatmentDetailDialog
        open
        onOpenChange={() => {}}
        item={menu[0].items[0]}
        category={{ id: menu[0].id, title: menu[0].title }}
      />,
      lang,
    );
    const dialog = await screen.findByRole("dialog");
    expect(await axe(dialog)).toHaveNoViolations();
  });
});
