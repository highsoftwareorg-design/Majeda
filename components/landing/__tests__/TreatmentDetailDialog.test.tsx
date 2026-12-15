import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { renderWithLang } from "@/lib/i18n/test-utils";
import userEvent from "@testing-library/user-event";
import { TreatmentCard } from "@/components/landing/TreatmentCard";
import { TreatmentDetailDialog } from "@/components/landing/TreatmentDetailDialog";
import {
  TREATMENT_MENU,
  type TreatmentMenuCategory,
  type TreatmentMenuItem,
} from "@/lib/landing/treatment-menu";

/**
 * 20.18: דיאלוג פרטי טיפול + אינטגרציה מול הכרטיס. טיימרים מדומים (fake timers) בלבד:
 * Radix מחזיר פוקוס ב-setTimeout(0) וה-CTA גולל אחרי rAF + setTimeout(0).
 */

type CategoryRef = Pick<TreatmentMenuCategory, "id" | "title">;

const CATEGORY: CategoryRef = TREATMENT_MENU[0];
const ITEM_WITH_DEVICE = TREATMENT_MENU[0].items.find((i) => i.device)!;
const ITEM_NO_DEVICE: TreatmentMenuItem = {
  name: "טיפול בדיקה ללא מכשיר",
  description: "תיאור בדיקה מלא של טיפול ללא מכשיר.",
};

function Harness({ items = [ITEM_WITH_DEVICE, ITEM_NO_DEVICE] }: { items?: TreatmentMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<TreatmentMenuItem | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());

  return (
    <div>
      <button type="button">אלמנט מחוץ לדיאלוג</button>
      <ul>
        {items.map((item) => (
          <TreatmentCard
            key={item.name}
            item={item}
            category={CATEGORY}
            ref={(el) => {
              if (el) cardRefs.current.set(item.name, el);
              else cardRefs.current.delete(item.name);
            }}
            onSelect={(it) => {
              returnFocusRef.current = cardRefs.current.get(it.name) ?? null;
              setSelected(it);
              setOpen(true);
            }}
          />
        ))}
      </ul>
      <section id="booking" data-testid="booking">
        <h2>טופס</h2>
        <input aria-label="שם מלא" />
      </section>
      <TreatmentDetailDialog
        open={open}
        onOpenChange={setOpen}
        item={selected}
        category={selected ? CATEGORY : null}
        returnFocusRef={returnFocusRef}
      />
    </div>
  );
}

const originalMatchMedia = window.matchMedia;
const originalScrollIntoView = Element.prototype.scrollIntoView;
let scrollCalls: Element[];
let scrollIntoViewMock: ReturnType<typeof vi.fn>;

function setup() {
  return userEvent.setup({ delay: null });
}

function cardButton(item: TreatmentMenuItem) {
  return screen.getByText(item.name).closest("button") as HTMLButtonElement;
}

beforeEach(() => {
  scrollCalls = [];
  scrollIntoViewMock = vi.fn(function (this: Element) {
    scrollCalls.push(this);
  });
  Element.prototype.scrollIntoView = scrollIntoViewMock as unknown as typeof Element.prototype.scrollIntoView;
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
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

describe("TreatmentDetailDialog — rendering", () => {
  it("renders nothing when there is no item/category", () => {
    renderWithLang(
      <TreatmentDetailDialog open onOpenChange={() => {}} item={null} category={null} />,
      "he",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is closed until a card is clicked", () => {
    renderWithLang(<Harness />, "he");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("TreatmentDetailDialog — opened from a card", () => {
  it("opens a dialog labelled by the treatment name and described by the full description", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));

    const dialog = screen.getByRole("dialog");
    const labelledBy = dialog.getAttribute("aria-labelledby");
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveTextContent(ITEM_WITH_DEVICE.name);
    expect(document.getElementById(describedBy!)?.textContent).toBe(ITEM_WITH_DEVICE.description);
    expect(screen.getByRole("dialog", { name: ITEM_WITH_DEVICE.name })).toBe(dialog);
  });

  it("is modal: aria-modal=true and the rest of the page is hidden from assistive tech", async () => {
    const user = setup();
    const { container } = renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));

    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    // Radix מסתיר את שאר הדף (aria-hidden על האחים של הפורטל)
    expect(container).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: /אלמנט מחוץ לדיאלוג/ })).not.toBeInTheDocument();
  });

  it("sets dir=rtl and lang=he on the portalled content, with the category as eyebrow", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("dir", "rtl");
    expect(dialog).toHaveAttribute("lang", "he");
    expect(within(dialog).getByText(CATEGORY.title)).toBeInTheDocument();
  });

  it("shows the device inside a <bdi>", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    const dialog = screen.getByRole("dialog");
    const bdi = dialog.querySelector("bdi");
    expect(bdi).not.toBeNull();
    expect(bdi).toHaveTextContent(ITEM_WITH_DEVICE.device!);
  });

  it("renders no device eyebrow (no <bdi>, no empty paragraph) when the item has no device", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_NO_DEVICE));
    const dialog = screen.getByRole("dialog", { name: ITEM_NO_DEVICE.name });
    expect(dialog.querySelectorAll("bdi")).toHaveLength(0);
    dialog.querySelectorAll("p").forEach((p) => expect(p.textContent?.trim()).not.toBe(""));
  });

  it("has a booking CTA link to #booking with a 44px touch target", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    const cta = within(screen.getByRole("dialog")).getByRole("link", { name: "לקביעת תור" });
    expect(cta).toHaveAttribute("href", "#booking");
    expect(cta.className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });

  it("has a labelled close button with a 44px target", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    const close = within(screen.getByRole("dialog")).getByRole("button", { name: "סגירה" });
    expect(close).toHaveAttribute("aria-label", "סגירה");
    expect(close.className).toMatch(/(^|\s)(size-11|min-h-11)(\s|$)/);
  });

  it("uses no physical direction classes on its own markup", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    const physical = /(^|\s)(?:[a-z0-9-]+:)*(?:ml|mr|pl|pr|left|right|text-left|text-right)-/;
    screen
      .getByRole("dialog")
      .querySelectorAll("[class]")
      .forEach((el) => expect(el.getAttribute("class") ?? "").not.toMatch(physical));
  });
});

describe("TreatmentDetailDialog — closing and focus", () => {
  it("Escape closes the dialog and returns focus to the opening card", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    const card = cardButton(ITEM_WITH_DEVICE);
    await user.click(card);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(card).toHaveFocus());
  });

  it("the close button closes the dialog and returns focus to the opening card", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    const card = cardButton(ITEM_NO_DEVICE);
    await user.click(card);

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "סגירה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(card).toHaveFocus());
  });

  it("clicking the overlay closes the dialog and returns focus to the opening card", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    const card = cardButton(ITEM_WITH_DEVICE);
    await user.click(card);

    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    expect(overlay).not.toBeNull();
    await user.click(overlay!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(card).toHaveFocus());
  });

  it("returns focus to the right card when several cards exist", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    const second = cardButton(ITEM_NO_DEVICE);
    await user.click(second);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(second).toHaveFocus());
    expect(cardButton(ITEM_WITH_DEVICE)).not.toHaveFocus();
  });

  it("traps focus: Tab and Shift+Tab stay inside the dialog", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    const dialog = screen.getByRole("dialog");

    for (let i = 0; i < 5; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement), `forward step ${i}`).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement), `backward step ${i}`).toBe(true);
    }
  });
});

describe("TreatmentDetailDialog — CTA", () => {
  it("closes the dialog, scrolls #booking into view, updates the hash and does not return focus to the card", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    const card = cardButton(ITEM_WITH_DEVICE);
    await user.click(card);

    await user.click(within(screen.getByRole("dialog")).getByRole("link", { name: "לקביעת תור" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    expect(scrollCalls[0]).toBe(screen.getByTestId("booking"));
    expect(scrollIntoViewMock).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "smooth", block: "start" }),
    );
    expect(window.location.hash).toBe("#booking");
    expect(card).not.toHaveFocus();
    // הפוקוס עבר לשדה הראשון בטופס
    await waitFor(() => expect(screen.getByRole("textbox", { name: "שם מלא" })).toHaveFocus());
  });

  it("uses instant scroll when prefers-reduced-motion is set", async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    await user.click(within(screen.getByRole("dialog")).getByRole("link", { name: "לקביעת תור" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(scrollIntoViewMock).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" })),
    );
  });

  it("a normal close after a CTA close returns focus to the card again (CTA flag is reset)", async () => {
    const user = setup();
    renderWithLang(<Harness />, "he");
    await user.click(cardButton(ITEM_WITH_DEVICE));
    await user.click(within(screen.getByRole("dialog")).getByRole("link", { name: "לקביעת תור" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const second = cardButton(ITEM_NO_DEVICE);
    await user.click(second);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(second).toHaveFocus());
  });
});

describe("TreatmentDetailDialog — every TREATMENT_MENU item", () => {
  it("each item opens a dialog with its name and full description (aria-describedby)", async () => {
    const user = setup();
    for (const category of TREATMENT_MENU) {
      for (const item of category.items) {
        const { unmount } = renderWithLang(<Harness items={[item]} />, "he");
        await user.click(cardButton(item));
        const dialog = screen.getByRole("dialog", { name: item.name });
        const desc = document.getElementById(dialog.getAttribute("aria-describedby")!);
        expect(desc?.textContent, item.name).toBe(item.description);
        if (item.device) expect(dialog.querySelector("bdi")).toHaveTextContent(item.device);
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        unmount();
      }
    }
  });
});
