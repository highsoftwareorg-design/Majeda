/**
 * משימה 25.7 (tester) — דו-לשוניות של ContactInfoSection.
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render, screen } from "@testing-library/react";
import { axe } from "jest-axe";

import { ContactInfoSection } from "@/components/landing/ContactInfoSection";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { LEGAL_ADDRESS } from "@/lib/legal/facts";

const HEBREW_RE = /[֐-׿]/;

function linkSnapshot(container: HTMLElement) {
  return [...container.querySelectorAll("a")].map((a) => [
    a.getAttribute("href"),
    a.getAttribute("target"),
    a.getAttribute("rel"),
  ]);
}

describe("25.7 — Arabic by default", () => {
  it("SSR output is Arabic with no Hebrew letters (address excepted)", () => {
    const html = renderToString(<ContactInfoSection />);
    expect(html).toContain(landingAr.contact.headingEmphasis);
    expect(html).toContain(landingAr.contact.wazeLinkLabel);
    expect(html.replace(LEGAL_ADDRESS, "")).not.toMatch(HEBREW_RE);
    expect(html).not.toContain(landingHe.contact.headingEmphasis);
  });

  it("client render with default store shows the Arabic h2", () => {
    render(<ContactInfoSection />);
    expect(screen.getByRole("heading", { level: 2 }).textContent?.trim()).toBe(
      `${landingAr.contact.headingLead} ${landingAr.contact.headingEmphasis}`,
    );
  });
});

describe("25.7 — hrefs and address identical in both languages", () => {
  it("links (href/target/rel) are identical", () => {
    const ar = linkSnapshot(renderWithLang(<ContactInfoSection />, "ar").container);
    document.body.innerHTML = "";
    const he = linkSnapshot(renderWithLang(<ContactInfoSection />, "he").container);
    expect(ar).toEqual(he);
    expect(ar.map((l) => l[0])).toEqual([
      "tel:+972507880006",
      "https://waze.com/ul/hsvbcpfw2h",
      "https://instagram.com/majidabcenter",
    ]);
  });

  it.each(["ar", "he"] as const)("address paragraph equals LEGAL_ADDRESS in %s", (lang) => {
    const { container } = renderWithLang(<ContactInfoSection />, lang);
    expect(container.querySelector("p[data-reveal='text']")?.textContent).toBe(LEGAL_ADDRESS);
  });

  it.each(["ar", "he"] as const)("phone text and data-* anchors unchanged in %s", (lang) => {
    const { container } = renderWithLang(<ContactInfoSection />, lang);
    expect(screen.getByRole("link", { name: "050-788-0006" })).toBeInTheDocument();
    expect(container.querySelectorAll("[data-contact-item]")).toHaveLength(3);
    for (const sel of ["[data-contact]", "[data-section-heading]", "[data-social-links]"]) {
      expect(container.querySelector(sel), sel).not.toBeNull();
    }
    expect(container.querySelector("section#contact-info")?.getAttribute("aria-labelledby")).toBe(
      "contact-info-heading",
    );
  });

  it("Hebrew strings equal the previous text", () => {
    expect(landingHe.contact.headingLead + " " + landingHe.contact.headingEmphasis).toBe("פרטי קשר");
    expect(landingHe.contact.phoneHeading).toBe("טלפון");
    expect(landingHe.contact.addressHeading).toBe("כתובת");
    expect(landingHe.contact.wazeLinkLabel).toBe("ניווט ב-Waze");
    expect(landingHe.contact.socialHeading).toBe("עקבו אחרינו");
    expect(landingHe.contact.social.instagram).toBe("אינסטגרם");
  });
});

describe("25.7 — live language toggle", () => {
  it("texts and aria-labels switch on setLanguage", () => {
    render(<ContactInfoSection />);
    expect(screen.getByRole("link", { name: landingAr.contact.social.instagram })).toBeInTheDocument();
    act(() => setLanguage("he"));
    expect(screen.getByRole("heading", { level: 2, name: "פרטי קשר" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "אינסטגרם" })).toHaveAttribute("title", "אינסטגרם");
    expect(screen.getByRole("link", { name: "ניווט ב-Waze" })).toBeInTheDocument();
    expect(screen.queryByText(landingAr.contact.phoneHeading)).toBeNull();
    act(() => setLanguage("ar"));
    expect(screen.getByRole("link", { name: landingAr.contact.wazeLinkLabel })).toBeInTheDocument();
    expect(screen.queryByText("טלפון")).toBeNull();
  });
});

describe("25.7 — axe in both languages", () => {
  it.each(["ar", "he"] as const)("no violations in %s", async (lang) => {
    const { container } = renderWithLang(<ContactInfoSection />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("25.7 — dictionary parity and source", () => {
  const keys = (o: unknown, p = ""): string[] =>
    Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
      v && typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`],
    );

  it("contact block has identical key sets, all non-empty", () => {
    expect(keys(landingAr.contact).sort()).toEqual(keys(landingHe.contact).sort());
    for (const d of [landingAr.contact, landingHe.contact]) {
      for (const k of keys(d)) {
        const v = k.split(".").reduce<any>((a, s) => a[s], d);
        expect(typeof v === "string" && v.trim().length > 0, k).toBe(true);
      }
    }
  });

  it("Arabic contact strings contain no Hebrew; Hebrew ones contain no Arabic", () => {
    expect(JSON.stringify(landingAr.contact)).not.toMatch(HEBREW_RE);
    expect(JSON.stringify(landingHe.contact)).not.toMatch(/[؀-ۿ]/);
  });

  it("component source has no hardcoded Hebrew in code", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(path.resolve(process.cwd(), "components/landing/ContactInfoSection.tsx"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(HEBREW_RE);
  });
});
