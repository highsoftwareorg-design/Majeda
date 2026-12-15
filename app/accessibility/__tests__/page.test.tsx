import { describe, it, expect } from "vitest";
import type { ReactElement } from "react";
import { screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import { renderWithLang } from "@/lib/i18n/test-utils";
import AccessibilityStatementPage, { metadata } from "@/app/accessibility/page";
import {
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_ADDRESS,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
} from "@/lib/legal/facts";

/** משימה 25.12 — הבדיקות הקיימות רצות תחת `he` (הנוסח העברי נשאר ללא שינוי בשלב זה). */
const render = (ui: ReactElement) => renderWithLang(ui, "he");

/** משימה 2.18 — דף הצהרת הנגישות. */
describe("/accessibility statement page", () => {
  it("has no axe violations", async () => {
    const { container } = render(<AccessibilityStatementPage />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("is RTL with a single h1 and the Hebrew title in metadata", () => {
    render(<AccessibilityStatementPage />);
    expect(screen.getByRole("main")).toHaveAttribute("dir", "rtl");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("הצהרת נגישות");
    // משימה 25.14: המטא-דאטה בערבית (title.absolute); הכותרת העברית נשארת ב-h1.
    expect(metadata.title).toEqual({ absolute: "بيان إمكانية الوصول | MAJIDA Beauté Center" });
  });

  it("states the standard as a target and requires consultant review (not a compliance claim)", () => {
    render(<AccessibilityStatementPage />);
    const main = screen.getByRole("main");
    expect(main).toHaveTextContent("ת״י 5568");
    expect(main).toHaveTextContent("WCAG 2.1");
    expect(main).toHaveTextContent("זהו יעד ולא אישור עמידה");
    expect(screen.getByRole("note", { name: "סטטוס ההצהרה" })).toHaveTextContent(
      "יועץ/ת נגישות מורשה/ית",
    );
  });

  it("covers adjustments, limitations and contact sections", () => {
    render(<AccessibilityStatementPage />);
    for (const title of [
      "תקן ורמת הנגישות",
      "התאמות הנגישות שבוצעו באתר",
      "מגבלות ידועות",
      "פנייה בנושא נגישות",
      "עדכון ההצהרה",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeInTheDocument();
    }
  });

  it("shows no placeholders and fills coordinator contact, address and review date from facts", () => {
    const { container } = render(<AccessibilityStatementPage />);
    expect(container.querySelectorAll("[data-placeholder]")).toHaveLength(0);

    const main = screen.getByRole("main");
    expect(main).toHaveTextContent(LEGAL_ACCESS_PHYSICAL_TEXT);
    expect(main).toHaveTextContent(LEGAL_ADDRESS);
    expect(main).not.toHaveTextContent(/מעלית|רמפה|חניה/);
    expect(main).not.toHaveTextContent(/לפני\/אחרי|לפני ואחרי/);
    expect(main).not.toHaveTextContent("דיוקנאות הצוות");

    const contact = screen.getByRole("region", { name: "פנייה בנושא נגישות" });
    for (const label of ["רכז/ת הנגישות", "טלפון", "כתובת"]) {
      expect(within(contact).getByText(label)).toBeInTheDocument();
    }
    expect(within(contact).getByText(LEGAL_CONTACT_NAME)).toBeInTheDocument();
    expect(within(contact).queryByText("דוא״ל")).toBeNull();
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(contact.querySelector(`a[href="tel:${LEGAL_CONTACT_PHONE_TEL}"]`)).toHaveTextContent(
      LEGAL_CONTACT_PHONE_DISPLAY,
    );

    expect(screen.getByRole("heading", { level: 2, name: "עדכון ההצהרה" }).parentElement).toHaveTextContent(
      LEGAL_EFFECTIVE_DATE,
    );
  });

  it("keeps the footer link to /accessibility", () => {
    // משימה 25.6: ה-Footer מתורגם; הבדיקה מאמתת את התווית העברית ולכן מרונדרת ב-he.
    renderWithLang(<AccessibilityStatementPage />, "he");
    expect(screen.getByRole("link", { name: "הצהרת נגישות" })).toHaveAttribute("href", "/accessibility");
  });
});
