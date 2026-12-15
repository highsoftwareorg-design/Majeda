import { describe, it, expect } from "vitest";
import { screen } from "@testing-library/react";
import { ContactInfoSection } from "@/components/landing/ContactInfoSection";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { LEGAL_ADDRESS } from "@/lib/legal/facts";

describe("ContactInfoSection", () => {
  it("renders a clear Hebrew heading", () => {
    renderWithLang(<ContactInfoSection />, "he");
    const heading = screen.getByRole("heading", { name: "פרטי קשר" });
    expect(heading).toBeInTheDocument();
  });

  it("does not render the eyebrow label '05 / בואו לבקר' (removed in 22.4)", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "he");
    expect(screen.queryByText(/05 \//)).not.toBeInTheDocument();
    expect(screen.queryByText("בואו לבקר")).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/בואו לבקר/);
  });

  it("renders address text", () => {
    renderWithLang(<ContactInfoSection />, "he");
    expect(screen.getByText("כתובת")).toBeInTheDocument();
    expect(screen.getByText("אלופאא 2, אום אל-פחם")).toBeInTheDocument();
  });

  it("renders a Waze navigation link that opens safely in a new tab", () => {
    renderWithLang(<ContactInfoSection />, "he");
    const link = screen.getByRole("link", { name: "ניווט ב-Waze" });
    expect(link).toHaveAttribute("href", "https://waze.com/ul/hsvbcpfw2h");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("does not render the opening-hours block (hidden by owner request)", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "he");
    expect(screen.queryByText("שעות פעילות")).not.toBeInTheDocument();
    expect(screen.queryByText(/09:00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/20:00|14:00/)).not.toBeInTheDocument();
    expect(screen.queryByText("שבת")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/שעות פעילות|סגור/);
  });

  it("renders the Instagram link and no Facebook link", () => {
    renderWithLang(<ContactInfoSection />, "he");
    const instagramLink = screen.getByRole("link", { name: "אינסטגרם" });

    expect(instagramLink).toHaveAttribute("href", "https://instagram.com/majidabcenter");
    expect(screen.queryByRole("link", { name: "פייסבוק" })).not.toBeInTheDocument();
  });
});

// משימה 2.14 — התוכן הטקסטואלי והקישורים זהים לפני/אחרי (p→h3 לכותרות המשנה בלבד)
describe("ContactInfoSection — 2.14 redesign regression", () => {
  it("keeps the exact address line", () => {
    renderWithLang(<ContactInfoSection />, "he");
    expect(screen.getByText("אלופאא 2, אום אל-פחם").tagName).toBe("P");
  });

  it("has a valid heading outline: one h2, then the three h3 sub-headings", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "he");
    const section = container.querySelector("section#contact-info")!;
    const h2s = section.querySelectorAll("h2");
    expect(h2s).toHaveLength(1);
    expect(section.getAttribute("aria-labelledby")).toBe(h2s[0].id);
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.trim())
    ).toEqual(["טלפון", "כתובת", "עקבו אחרינו"]);
    expect(section.querySelectorAll("h1, h4, h5, h6")).toHaveLength(0);
  });

  it("renders the clinic phone as a tel: link", () => {
    renderWithLang(<ContactInfoSection />, "he");
    const phone = screen.getByRole("link", { name: "050-788-0006" });
    expect(phone).toHaveAttribute("href", "tel:+972507880006");
  });

  it("keeps exactly one social link (Instagram) with the expected href/aria-label/target/rel", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "he");
    const links = [...container.querySelector("[data-social-links]")!.querySelectorAll("a")];
    expect(
      links.map((a) => [
        a.getAttribute("href"),
        a.getAttribute("aria-label"),
        a.getAttribute("target"),
        a.getAttribute("rel"),
      ])
    ).toEqual([
      ["https://instagram.com/majidabcenter", "אינסטגרם", "_blank", "noopener noreferrer"],
    ]);
    links.forEach((a) => expect(a).toHaveClass("size-11"));
  });

  it("hides heading icons from assistive tech", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "he");
    container.querySelectorAll("svg").forEach((svg) =>
      expect(svg).toHaveAttribute("aria-hidden", "true")
    );
  });
});

// משימה 25.7 — תחת ערבית: אותם hrefs, תוויות בערבית, והכתובת/הטלפון ללא שינוי.
describe("ContactInfoSection — 25.7 Arabic (ar)", () => {
  it("renders the Arabic heading when rendered in ar", () => {
    renderWithLang(<ContactInfoSection />, "ar");
    expect(screen.getByRole("heading", { level: 2, name: "معلومات التواصل" })).toBeInTheDocument();
  });

  it("renders Arabic sub-headings and keeps the same heading outline", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "ar");
    const section = container.querySelector("section#contact-info")!;
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.trim())
    ).toEqual(["الهاتف", "العنوان", "تابعونا"]);
    expect(section.querySelectorAll("h2")).toHaveLength(1);
  });

  it("keeps the same hrefs for the phone, Waze and Instagram links", () => {
    renderWithLang(<ContactInfoSection />, "ar");
    expect(screen.getByRole("link", { name: "050-788-0006" })).toHaveAttribute(
      "href",
      "tel:+972507880006"
    );
    const waze = screen.getByRole("link", { name: "التنقل عبر Waze" });
    expect(waze).toHaveAttribute("href", "https://waze.com/ul/hsvbcpfw2h");
    expect(waze).toHaveAttribute("target", "_blank");
    expect(waze).toHaveAttribute("rel", expect.stringContaining("noopener"));
    const instagram = screen.getByRole("link", { name: "إنستغرام" });
    expect(instagram).toHaveAttribute("href", "https://instagram.com/majidabcenter");
    expect(instagram).toHaveAttribute("title", "إنستغرام");
  });

  it("keeps the legal address as-is and leaves no other Hebrew text in the DOM", () => {
    const { container } = renderWithLang(<ContactInfoSection />, "ar");
    expect(screen.getByText(LEGAL_ADDRESS)).toBeInTheDocument();
    const textWithoutAddress = (container.textContent ?? "").replace(LEGAL_ADDRESS, "");
    expect(textWithoutAddress).not.toMatch(/[֐-׿]/);
  });
});
