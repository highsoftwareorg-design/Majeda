import { describe, it, expect } from "vitest";
import type { ReactElement } from "react";
import { screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import TermsOfUsePage, { metadata } from "@/app/terms/page";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { getPageMeta } from "@/lib/i18n/metadata";
import {
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_ID,
  LEGAL_BUSINESS_NAME,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_JURISDICTION_CITY,
} from "@/lib/legal/facts";

/** משימה 25.12 — הבדיקות הקיימות רצות תחת `he` (הנוסח העברי נשאר ללא שינוי בשלב זה). */
const render = (ui: ReactElement) => renderWithLang(ui, "he");

/** תקנון ותנאי שימוש — דף סטטי (מודל: app/accessibility/page.tsx). משימה 22.17: עודכן לנוסח המקוצר. */
describe("/terms page", () => {
  it("renders with no axe violations", async () => {
    const { container } = render(<TermsOfUsePage />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("is RTL with a single h1 carrying the Hebrew title and matching metadata", () => {
    render(<TermsOfUsePage />);
    expect(screen.getByRole("main")).toHaveAttribute("dir", "rtl");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("תקנון ותנאי שימוש");
    expect(metadata.title).toEqual({ absolute: getPageMeta("terms", "ar").title });
  });

  it("renders the draft-notice aside", () => {
    render(<TermsOfUsePage />);
    const aside = screen.getByRole("note", { name: "סטטוס התקנון" });
    expect(aside.tagName).toBe("ASIDE");
    expect(aside).toHaveTextContent("טיוטה");
  });

  it("renders a back link to the home page", () => {
    render(<TermsOfUsePage />);
    expect(screen.getByRole("link", { name: "חזרה לעמוד הבית" })).toHaveAttribute("href", "/");
  });

  it("cross-links to the privacy policy and the accessibility statement", () => {
    render(<TermsOfUsePage />);
    expect(screen.getByRole("link", { name: "מדיניות הפרטיות" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "הצהרת הנגישות" })).toHaveAttribute("href", "/accessibility");
  });

  it("has zero placeholders (all clinic-fill values come from lib/legal/facts)", () => {
    const { container } = render(<TermsOfUsePage />);
    expect(container.querySelectorAll("[data-placeholder]")).toHaveLength(0);
    expect(container.textContent).not.toContain("למילוי ע״י הקליניקה");
  });

  it("contains the business identity, address, jurisdiction city and cancellation terms", () => {
    const { container } = render(<TermsOfUsePage />);
    const text = container.textContent ?? "";
    expect(text).toContain(LEGAL_BUSINESS_NAME);
    expect(text).toContain(LEGAL_BUSINESS_ID);
    expect(text).toContain(LEGAL_ADDRESS);
    expect(text).toContain(LEGAL_JURISDICTION_CITY);
    expect(text).toContain("24 שעות");
    expect(text).toContain("100 ₪");
  });

  it("omits price list, VAT, payment methods and email", () => {
    const { container } = render(<TermsOfUsePage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/מע״מ|דוא״ל|mailto|@|אמצעי תשלום|כרטיס אשראי|מחירון|רשימת מחירים/);
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("lists the manager as contact with a tel link and no email row", () => {
    render(<TermsOfUsePage />);
    const contact = screen.getByRole("region", { name: "10. יצירת קשר" });
    expect(within(contact).getByText(LEGAL_CONTACT_NAME)).toBeInTheDocument();
    expect(within(contact).getByRole("link")).toHaveAttribute("href", `tel:${LEGAL_CONTACT_PHONE_TEL}`);
    expect(within(contact).queryByText("דוא״ל")).toBeNull();
  });
});
