import { describe, it, expect } from "vitest";
import type { ReactElement } from "react";
import { screen } from "@testing-library/react";
import { axe } from "jest-axe";
import PrivacyPolicyPage, { metadata } from "@/app/privacy/page";
import { renderWithLang } from "@/lib/i18n/test-utils";
import {
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_ID,
  LEGAL_BUSINESS_NAME,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_RETENTION_TEXT,
} from "@/lib/legal/facts";

/** משימה 25.12 — הבדיקות הקיימות רצות תחת `he` (הנוסח העברי נשאר ללא שינוי בשלב זה). */
const render = (ui: ReactElement) => renderWithLang(ui, "he");

/** מדיניות פרטיות — דף סטטי (מודל: app/accessibility/page.tsx). */
describe("/privacy page", () => {
  it("renders with no axe violations", async () => {
    const { container } = render(<PrivacyPolicyPage />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("is RTL with a single h1 carrying the Hebrew title and matching metadata", () => {
    render(<PrivacyPolicyPage />);
    expect(screen.getByRole("main")).toHaveAttribute("dir", "rtl");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("מדיניות פרטיות");
    // משימה 25.13 — המטא-דאטה סטטית בערבית (הגוף בעברית תחת `he`).
    expect(metadata.title).toEqual({ absolute: "سياسة الخصوصية | MAJIDA Beauté Center" });
  });

  it("renders the draft-notice aside", () => {
    render(<PrivacyPolicyPage />);
    expect(screen.getByRole("note", { name: "סטטוס המדיניות" })).toHaveTextContent("טיוטה");
  });

  it("renders a back link to the home page", () => {
    render(<PrivacyPolicyPage />);
    expect(screen.getByRole("link", { name: "חזרה לעמוד הבית" })).toHaveAttribute("href", "/");
  });

  it("cross-links to the terms of use", () => {
    render(<PrivacyPolicyPage />);
    expect(screen.getByRole("link", { name: "תקנון ותנאי השימוש" })).toHaveAttribute("href", "/terms");
  });

  it("has no placeholders left and shows the legal business facts", () => {
    const { container } = render(<PrivacyPolicyPage />);
    expect(container.querySelectorAll("[data-placeholder]")).toHaveLength(0);
    expect(container.textContent).not.toContain("[למילוי");
    expect(container.textContent).toContain(LEGAL_BUSINESS_NAME);
    expect(container.textContent).toContain(LEGAL_BUSINESS_ID);
    expect(container.textContent).toContain(LEGAL_ADDRESS);
  });

  it("names the privacy contact and links the phone as tel:", () => {
    const { container } = render(<PrivacyPolicyPage />);
    expect(container.textContent).toContain("מג'ידה");
    expect(container.textContent).toContain("050-788-0006");
    const telLink = container.querySelector('a[href="tel:0507880006"]');
    expect(telLink).not.toBeNull();
    expect(telLink).toHaveTextContent("050-788-0006");
  });

  it("states the retention text exactly and the effective date", () => {
    const { container } = render(<PrivacyPolicyPage />);
    expect(container.textContent).toContain(LEGAL_RETENTION_TEXT);
    expect(container.textContent).toContain("ייתכן שעותקים מוגבלים יישארו זמנית בגיבויים.");
    expect(container.textContent).toContain(LEGAL_EFFECTIVE_DATE);
  });

  it("has no mailto link and no email address", () => {
    const { container } = render(<PrivacyPolicyPage />);
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container.textContent).not.toContain("@");
  });

  it("avoids forbidden claims (email service, encryption, anonymisation, VAT, before/after)", () => {
    const { container } = render(<PrivacyPolicyPage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/דוא״ל|מוצפן|הצפנה|אנונימיזציה|לפני ואחרי|מע״מ/);
  });

  it("makes no claim about automatic deletion or removing PDFs", () => {
    const { container } = render(<PrivacyPolicyPage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/מחיקה אוטומטית|הסרת/);
  });
});
