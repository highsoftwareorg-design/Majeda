/**
 * משימה 25.16 (tester) — זהות עובדות משפטיות בין השפות.
 * שלושת העמודים (/privacy, /terms, /accessibility) מרונדרים ב-ar וב-he; כל עובדה מ-`lib/legal/facts.ts`
 * חייבת להופיע מילה במילה בשתי השפות, ללא עובדות מוקשחות במילונים, `facts.ts` ללא שינוי,
 * הערת טיוטה בשתי השפות, וללא טענות אסורות בערבית.
 */
import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";

import PrivacyPolicyPage from "@/app/privacy/page";
import TermsOfUsePage from "@/app/terms/page";
import AccessibilityStatementPage from "@/app/accessibility/page";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { privacyAr } from "@/lib/i18n/ar/legal-privacy";
import { privacyHe } from "@/lib/i18n/he/legal-privacy";
import { termsAr } from "@/lib/i18n/ar/legal-terms";
import { termsHe } from "@/lib/i18n/he/legal-terms";
import { accessibilityAr } from "@/lib/i18n/ar/legal-accessibility";
import { accessibilityHe } from "@/lib/i18n/he/legal-accessibility";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";
import * as facts from "@/lib/legal/facts";
import {
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_ID,
  LEGAL_BUSINESS_NAME,
  LEGAL_CANCELLATION_FEE_ILS,
  LEGAL_CANCELLATION_FREE_HOURS,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_JURISDICTION_CITY,
  LEGAL_RETENTION_TEXT,
} from "@/lib/legal/facts";

type Lang = "ar" | "he";
const LANGS: Lang[] = ["ar", "he"];

const PAGES: Record<"privacy" | "terms" | "accessibility", () => ReactElement> = {
  privacy: () => <PrivacyPolicyPage />,
  terms: () => <TermsOfUsePage />,
  accessibility: () => <AccessibilityStatementPage />,
};

/** עובדות שכל עמוד חייב להציג (בשתי השפות) מילה במילה. */
const EXPECTED: Record<keyof typeof PAGES, string[]> = {
  privacy: [
    LEGAL_BUSINESS_NAME,
    LEGAL_BUSINESS_ID,
    LEGAL_ADDRESS,
    LEGAL_CONTACT_NAME,
    LEGAL_CONTACT_PHONE_DISPLAY,
    LEGAL_EFFECTIVE_DATE,
    LEGAL_RETENTION_TEXT,
  ],
  terms: [
    LEGAL_BUSINESS_NAME,
    LEGAL_BUSINESS_ID,
    LEGAL_ADDRESS,
    LEGAL_CONTACT_NAME,
    LEGAL_CONTACT_PHONE_DISPLAY,
    LEGAL_EFFECTIVE_DATE,
    LEGAL_JURISDICTION_CITY,
    `${LEGAL_CANCELLATION_FREE_HOURS}`,
    `${LEGAL_CANCELLATION_FEE_ILS} ₪`,
  ],
  accessibility: [LEGAL_CONTACT_NAME, LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_ADDRESS, LEGAL_EFFECTIVE_DATE],
};

function mainText(page: keyof typeof PAGES, lang: Lang) {
  const { container, unmount } = renderWithLang(PAGES[page](), lang);
  const main = container.querySelector("main")!;
  const text = main.textContent ?? "";
  const tel = Array.from(main.querySelectorAll("a[href^='tel:']")).map((a) => ({
    href: a.getAttribute("href"),
    text: a.textContent,
  }));
  const html = main.innerHTML;
  unmount();
  return { text, tel, html };
}

describe.each(Object.keys(PAGES) as (keyof typeof PAGES)[])("עובדות משפטיות — /%s", (page) => {
  for (const lang of LANGS) {
    it(`[${lang}] כל העובדות מופיעות מילה במילה`, () => {
      const { text } = mainText(page, lang);
      for (const fact of EXPECTED[page]) {
        expect(text, `${page}/${lang}: "${fact}"`).toContain(fact);
      }
    });

    it(`[${lang}] קישור tel: עם מספר התצוגה המדויק`, () => {
      const { tel } = mainText(page, lang);
      expect(tel.length).toBeGreaterThan(0);
      for (const t of tel) {
        expect(t.href).toBe(`tel:${LEGAL_CONTACT_PHONE_TEL}`);
        expect(t.text).toBe(LEGAL_CONTACT_PHONE_DISPLAY);
      }
    });
  }

  it("אותם קישורי tel ואותן עובדות בשתי השפות (ar == he)", () => {
    const ar = mainText(page, "ar");
    const he = mainText(page, "he");
    expect(ar.tel).toEqual(he.tel);
    for (const fact of EXPECTED[page]) {
      expect(ar.text.includes(fact), `ar ${fact}`).toBe(true);
      expect(he.text.includes(fact), `he ${fact}`).toBe(true);
    }
  });

  it("הערת טיוטה (aside role=note) בשתי השפות", () => {
    for (const lang of LANGS) {
      const common = lang === "ar" ? commonAr : commonHe;
      const { unmount } = renderWithLang(PAGES[page](), lang);
      const note = screen.getByRole("note", { name: common.legalDraft[page].ariaLabel });
      expect(note.tagName).toBe("ASIDE");
      expect(note).toHaveTextContent(common.draft);
      expect(note).toHaveTextContent(common.legalDraft[page].text);
      unmount();
    }
  });
});

describe("עובדות לא מוקשחות במילונים", () => {
  const dicts = {
    "privacy.ar": privacyAr,
    "privacy.he": privacyHe,
    "terms.ar": termsAr,
    "terms.he": termsHe,
    "accessibility.ar": accessibilityAr,
    "accessibility.he": accessibilityHe,
    "common.ar": commonAr.legalDraft,
    "common.he": commonHe.legalDraft,
  };
  const stringFacts = Object.entries(facts).filter(([, v]) => typeof v === "string") as [string, string][];

  it("כל ערך מחרוזתי מ-facts.ts אינו מופיע ב-literal במילונים הלגליים", () => {
    for (const [name, json] of Object.entries(dicts).map(([n, d]) => [n, JSON.stringify(d)] as const)) {
      for (const [factName, value] of stringFacts) {
        // LEGAL_ACCESS_PHYSICAL_TEXT: חריג מתועד — בערבית יש תרגום (לא הנוסח העברי)
        expect(json, `${name} contains ${factName}`).not.toContain(value);
      }
    }
  });

  it("אין ספרות 24 / 100 / ₪ / מספרי טלפון ועוסק כתובים במילונים (פרט לסכומים שבמצייני מקום)", () => {
    for (const [name, d] of Object.entries(dicts)) {
      const json = JSON.stringify(d);
      expect(json, `${name} 24`).not.toMatch(/(^|\D)24(\D|$)/);
      expect(json, `${name} 100`).not.toMatch(/(^|\D)100(\D|$)/);
      expect(json, `${name} phone`).not.toMatch(/050-?\d{3}-?\d{4}/);
      expect(json, `${name} id`).not.toMatch(/\d{9}/);
    }
    expect(LEGAL_CANCELLATION_FREE_HOURS).toBe(24);
    expect(LEGAL_CANCELLATION_FEE_ILS).toBe(100);
  });
});

describe("facts.ts ללא שינוי", () => {
  it("snapshot של ערכי הקבועים", () => {
    expect({ ...facts }).toEqual({
      LEGAL_CONTACT_NAME: "מג'ידה",
      LEGAL_CONTACT_PHONE_DISPLAY: "050-788-0006",
      LEGAL_CONTACT_PHONE_TEL: "0507880006",
      LEGAL_RETENTION_TEXT: "המידע נשמר עד בקשתך למחיקה. ייתכן שעותקים מוגבלים יישארו זמנית בגיבויים.",
      LEGAL_EFFECTIVE_DATE: "04/12/2026",
      LEGAL_BUSINESS_NAME: "תאג' אלערוס",
      LEGAL_BUSINESS_ID: "031718554",
      LEGAL_ADDRESS: "אלופאא 2, אום אל-פחם",
      LEGAL_JURISDICTION_CITY: "אום אל-פחם",
      LEGAL_ACCESS_PHYSICAL_TEXT: "הגישה לקליניקה היא באמצעות מדרגות",
      LEGAL_CANCELLATION_FREE_HOURS: 24,
      LEGAL_CANCELLATION_FEE_ILS: 100,
    });
  });

  it("git: אין שינוי לא-מוגש ב-lib/legal/facts.ts מול HEAD", () => {
    let out = "";
    try {
      out = execSync("git diff HEAD --stat -- lib/legal/facts.ts", { cwd: process.cwd(), encoding: "utf8" });
    } catch {
      return; // אין git זמין — snapshot למעלה מכסה
    }
    expect(out.trim()).toBe("");
  });
});

describe("ביטויים אסורים בעמוד הערבי", () => {
  const AR_FORBIDDEN_PRIVACY =
    /بريد إلكتروني|البريد الإلكتروني|مشفّر|مشفر|مُشفَّر|تشفير|إخفاء الهوية|إخفاء هوية|قبل وبعد|ضريبة القيمة المضافة|حذف تلقائي|الحذف التلقائي|إزالة/;

  it("/privacy (ar): ללא דוא\"ל, הצפנה, אנונימיזציה, לפני/אחרי, מע\"מ, מחיקה אוטומטית, הסרה", () => {
    const { text } = mainText("privacy", "ar");
    expect(text).not.toMatch(AR_FORBIDDEN_PRIVACY);
    expect(text).not.toContain("@");
  });

  it("/terms (ar): ללא מע\"מ, אמצעי תשלום, מחירון, דוא\"ל", () => {
    const { text } = mainText("terms", "ar");
    expect(text).not.toMatch(
      /ضريبة القيمة المضافة|بريد إلكتروني|البريد الإلكتروني|وسائل الدفع|طرق الدفع|بطاقة ائتمان|قائمة الأسعار|قائمة أسعار|حجز موعد عبر الموقع/,
    );
    expect(text).not.toContain("@");
  });

  it("/accessibility (ar): ללא טענות על מעלית/רמפה/חניה/דוא\"ל", () => {
    const { text } = mainText("accessibility", "ar");
    expect(text).not.toMatch(/مصعد|منحدر|موقف سيارات|مواقف|بريد إلكتروني|البريد الإلكتروني/);
    expect(text).not.toContain("@");
  });

  it("/privacy ו-/terms (ar): ללא עברית מחוץ לעובדות המשפטיות", () => {
    const stripFacts = (t: string) =>
      [LEGAL_BUSINESS_NAME, LEGAL_ADDRESS, LEGAL_CONTACT_NAME, LEGAL_JURISDICTION_CITY, LEGAL_RETENTION_TEXT, "עוסק", "התשמ״א", "עברית" /* endonym של מתג השפה */].reduce(
        (acc, f) => acc.split(f).join(""),
        t,
      );
    // accessibility מוחרג: שמות התקן/התקנות הישראליים (ת״י 5568, תקנות שוויון זכויות...) מצוטטים בעברית בכוונה.
    for (const page of ["privacy", "terms"] as const) {
      const { text } = mainText(page, "ar");
      const leaked = stripFacts(text).match(/[֐-׿][֐-׿\s"״'׳-]*/g) ?? [];
      expect(leaked, `${page} ar leaks Hebrew`).toEqual([]);
    }
  });
});
