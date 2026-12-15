/**
 * משימה 25.14 (tester) — /accessibility דו-לשוני.
 * ערבית כברירת מחדל, עברית זהה לנוסח הקודם (git HEAD), עובדות מ-facts.ts מילה במילה בשתי השפות,
 * עקביות משפט הנגישות הפיזית (ar) מול LEGAL_ACCESS_PHYSICAL_TEXT, ללא placeholders, טיוטה, החלפה חיה, axe, סטטיות.
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { act, screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import AccessibilityPage, { metadata } from "@/app/accessibility/page";
import { AccessibilityPolicyContent } from "@/components/legal/AccessibilityPolicyContent";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { accessibilityAr, ACCESSIBILITY_PHYSICAL_ACCESS_AR } from "@/lib/i18n/ar/legal-accessibility";
import { accessibilityHe } from "@/lib/i18n/he/legal-accessibility";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";
import { getPageMeta } from "@/lib/i18n/metadata";
import {
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_ADDRESS,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
} from "@/lib/legal/facts";

const HEBREW_RE = /[֐-׿]/;
const ARABIC_RE = /[؀-ۿ]/;
const SECTION_IDS = ["standard", "adjustments", "limitations", "physical", "contact", "updated"];

const SRC = readFileSync(resolve(process.cwd(), "app/accessibility/page.tsx"), "utf8");
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const squash = (s: string) => s.replace(/\s+/g, "");

/** הנוסח העברי הקודם (git HEAD של app/accessibility/page.tsx) לפי סעיף, עם העובדות מוצבות. */
const PREV_HE: Record<string, string> = {
  standard:
    'תקן ורמת הנגישות היעד שהצבנו לאתר הוא עמידה בדרישות התקן הישראלי ת״י 5568 ברמה AA, המבוסס על הנחיות הנגישות לתוכן אינטרנט (WCAG) של ארגון W3C, ובהנחיות WCAG 2.1 ברמה AA, בהתאם לתקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע״ג–2013. זהו יעד ולא אישור עמידה: האתר טרם נבדק על ידי מורשה/ית נגישות (ראו "מגבלות ידועות").',
  adjustments:
    'התאמות הנגישות שבוצעו באתר האתר כתוב בעברית ומוגדר כמסמך מימין לשמאל (lang="he", dir="rtl"); מבנה סמנטי עם כותרות בהיררכיה, ניווט מלא במקלדת עם סימון פוקוס נראה לעין, וקישורים וכפתורים עם שמות נגישים בעברית. ניגודיות צבעים: צירופי טקסט ורקע נבדקו בחישוב לפי נוסחת WCAG ועומדים על יחס של 4.5:1 לפחות לטקסט רגיל. טופס יצירת הקשר: לכל שדה תווית טקסט קבועה, ושדה הטלפון מציג מקלדת מספרים בנייד; הודעות שגיאה מקושרות לשדה הרלוונטי ומוצגות כטקסט. תצוגה מותאמת לנייד ולטאבלט, ואזורי לחיצה בגודל 44 פיקסלים לפחות. אנימציות: כיבוד הגדרת "הפחתת תנועה" של מערכת ההפעלה, ואפשרות לעצור את כל האנימציות דרך תפריט הנגישות. תפריט נגישות פנימי (ללא תוסף חיצוני) הזמין בכל עמוד: הגדלה והקטנה של הטקסט, ניגודיות גבוהה, גווני אפור, הדגשת קישורים, גופן קריא, עצירת אנימציות, סמן עכבר מוגדל ואיפוס. ההגדרות נשמרות בדפדפן בלבד. תפריט הנגישות הוא כלי עזר בלבד ואינו מחליף את הנגישות המובנית של האתר. האתר אינו משתמש בתוסף נגישות חיצוני.',
  limitations:
    "מגבלות ידועות האתר טרם עבר בדיקת נגישות מלאה על ידי מורשה/ית נגישות, וטרם נבדק באופן ידני מלא עם קוראי מסך שונים. הפסקת האנימציות חלה מיד; ביטול ההפסקה ייכנס לתוקף רק לאחר רענון הדף. אנו ממשיכים לשפר את נגישות האתר, ונשמח לשמוע על כל קושי שנתקלתם בו.",
  physical: `הסדרי נגישות בקליניקה ${LEGAL_ACCESS_PHYSICAL_TEXT}.`,
  contact: `פנייה בנושא נגישות נתקלתם בבעיית נגישות באתר או בקליניקה? נשמח שתפנו אלינו ונטפל בפנייה בהקדם. כדי שנוכל לטפל ביעילות, מומלץ לציין את העמוד שבו נתקלתם בבעיה, תיאור קצר שלה ואת סוג הדפדפן או הטכנולוגיה המסייעת שבה השתמשתם. רכז/ת הנגישות ${LEGAL_CONTACT_NAME} טלפון ${LEGAL_CONTACT_PHONE_DISPLAY} כתובת ${LEGAL_ADDRESS}`,
  updated: `עדכון ההצהרה תאריך הסקירה האחרונה של הצהרה זו: ${LEGAL_EFFECTIVE_DATE}`,
};

function sectionText(container: HTMLElement, id: string): string {
  const h = container.querySelector(`h2#${id}`);
  expect(h, `heading ${id}`).not.toBeNull();
  return h!.closest("section")!.textContent ?? "";
}

describe("/accessibility — ערבית כברירת מחדל", () => {
  it("SSR: ערבית, lang=ar, ללא כותרת/טיוטה עבריות", () => {
    const html = renderToString(<AccessibilityPage />);
    expect(html).toContain("بيان إمكانية الوصول");
    expect(html).toMatch(/lang="ar"/);
    expect(html).not.toContain("הצהרת נגישות");
    expect(html).not.toContain("טיוטה");
  });

  it("רינדור ב-ar: h1 ערבי, main lang=ar dir=rtl", () => {
    renderWithLang(<AccessibilityPolicyContent />, "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(accessibilityAr.title);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("lang", "ar");
    expect(main).toHaveAttribute("dir", "rtl");
  });
});

describe("/accessibility — metadata", () => {
  it("title.absolute ערבי (מותג פעם אחת), description ו-OG ערביים, ar_AR", () => {
    const m = getPageMeta("accessibility", "ar");
    expect(metadata.title).toEqual({ absolute: m.title });
    expect(metadata.description).toBe(m.description);
    expect(metadata.openGraph?.title).toBe(m.openGraph.title);
    expect(metadata.openGraph?.description).toBe(m.openGraph.description);
    expect((metadata.openGraph as { locale?: string }).locale).toBe("ar_AR");
    const abs = (metadata.title as { absolute: string }).absolute;
    expect(abs).toMatch(ARABIC_RE);
    expect(abs).not.toMatch(HEBREW_RE);
    expect((abs.match(/MAJIDA Beauté Center/g) ?? []).length).toBe(1);
  });
});

describe("/accessibility — עברית זהה לנוסח הקודם", () => {
  it("h1, פתיח וכל 6 הסעיפים זהים מילה במילה (בהתעלמות מרווחים)", () => {
    const { container } = renderWithLang(<AccessibilityPage />, "he");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("הצהרת נגישות");
    const intro = container.querySelector("header p")!.textContent!;
    expect(squash(intro)).toBe(
      squash(
        "ב-MAJIDA Beauté Center אנו רואים חשיבות בכך שכל אחת ואחד יוכלו להשתמש באתר בנוחות. בעמוד זה מפורטות ההתאמות שבוצעו, המגבלות הידועות ודרכי הפנייה בנושא נגישות.",
      ),
    );
    for (const [id, expected] of Object.entries(PREV_HE)) {
      expect(squash(sectionText(container, id)), `section ${id}`).toBe(squash(expected));
    }
  });

  it("הערת הטיוטה והקישור חזרה זהים לקודם", () => {
    renderWithLang(<AccessibilityPage />, "he");
    const note = screen.getByRole("note", { name: "סטטוס ההצהרה" });
    expect(squash(note.textContent!)).toBe(
      squash("טיוטה: הצהרה זו היא תבנית ראשונית. היא טעונה סקירה ואישור של יועץ/ת נגישות מורשה/ית לפני פרסום רשמי."),
    );
    expect(screen.getByRole("link", { name: "חזרה לעמוד הבית" })).toHaveAttribute("href", "/");
  });

  it("הנוסח העברי של הנגישות הפיזית הוא הקבוע עצמו (ללא תרגום)", () => {
    const { container } = renderWithLang(<AccessibilityPage />, "he");
    expect(sectionText(container, "physical")).toContain(LEGAL_ACCESS_PHYSICAL_TEXT);
    expect(sectionText(container, "physical")).not.toMatch(ARABIC_RE);
  });
});

describe("/accessibility — עקביות משפט הנגישות הפיזית (ar)", () => {
  it("SNAPSHOT: הקבוע העברי LEGAL_ACCESS_PHYSICAL_TEXT לא השתנה — אם נכשל, יש לסקור מחדש את ACCESSIBILITY_PHYSICAL_ACCESS_AR", () => {
    expect(
      LEGAL_ACCESS_PHYSICAL_TEXT,
      "LEGAL_ACCESS_PHYSICAL_TEXT changed: re-review ACCESSIBILITY_PHYSICAL_ACCESS_AR in lib/i18n/ar/legal-accessibility.ts, then update this snapshot and the Arabic assertions below",
    ).toBe("הגישה לקליניקה היא באמצעות מדרגות");
    expect(ACCESSIBILITY_PHYSICAL_ACCESS_AR).toBe("الوصول إلى العيادة يتم عبر الدرج");
  });

  it("התרגום הערבי: מדרגות בלבד — ללא מעלית/רמפה/חניה, ללא עברית", () => {
    expect(ACCESSIBILITY_PHYSICAL_ACCESS_AR).toMatch(/الدرج/);
    expect(ACCESSIBILITY_PHYSICAL_ACCESS_AR).not.toMatch(/مصعد|منحدر|موقف/);
    expect(ACCESSIBILITY_PHYSICAL_ACCESS_AR).not.toMatch(HEBREW_RE);
    // העברית מזכירה מדרגות בלבד; אם יתווסף מעלית/רמפה/חניה — לעדכן את התרגום
    expect(LEGAL_ACCESS_PHYSICAL_TEXT).toMatch(/מדרגות/);
    expect(LEGAL_ACCESS_PHYSICAL_TEXT).not.toMatch(/מעלית|רמפה|חניה|חנייה/);
  });

  it("העמוד הערבי מציג את משפט התרגום בסעיף physical, ואינו מציג את הנוסח העברי", () => {
    const { container } = renderWithLang(<AccessibilityPage />, "ar");
    const t = sectionText(container, "physical");
    expect(t).toContain(`${ACCESSIBILITY_PHYSICAL_ACCESS_AR}.`);
    expect(t).not.toContain(LEGAL_ACCESS_PHYSICAL_TEXT);
    expect(container.querySelector("main")!.textContent).not.toMatch(/مصعد|منحدر|موقف/);
  });

  it("המילון הערבי לא מקשיח את המשפט (נכנס רק דרך {{physicalAccess}})", () => {
    expect(accessibilityAr.sections.physical.body).toBe("{{physicalAccess}}.");
    expect(JSON.stringify(accessibilityAr)).not.toContain(LEGAL_ACCESS_PHYSICAL_TEXT);
  });
});

describe.each([
  ["ar", accessibilityAr, commonAr],
  ["he", accessibilityHe, commonHe],
] as const)("/accessibility — שפה %s", (lang, dict, common) => {
  it("עובדות מ-facts.ts מילה במילה, קישור tel, תאריך סקירה", () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    const main = container.querySelector("main")!;
    const text = main.textContent!;
    for (const fact of [LEGAL_CONTACT_NAME, LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_ADDRESS, LEGAL_EFFECTIVE_DATE]) {
      expect(text, `fact "${fact}"`).toContain(fact);
    }
    const contact = sectionText(container, "contact");
    for (const fact of [LEGAL_CONTACT_NAME, LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_ADDRESS]) {
      expect(contact).toContain(fact);
    }
    expect(sectionText(container, "updated")).toContain(LEGAL_EFFECTIVE_DATE);
    const tel = main.querySelectorAll(`a[href="tel:${LEGAL_CONTACT_PHONE_TEL}"]`);
    expect(tel.length).toBeGreaterThanOrEqual(1);
    tel.forEach((a) => expect(a.textContent).toBe(LEGAL_CONTACT_PHONE_DISPLAY));
  });

  it("אין mailto / כתובת דוא״ל", () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    expect(container.querySelectorAll('a[href^="mailto:"]')).toHaveLength(0);
    expect(container.textContent).not.toMatch(/\S+@\S+\.\S+/);
  });

  it("6 סעיפים: h2 עם id, aria-labelledby וגוף לא ריק; h1 יחיד", () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    expect(container.querySelectorAll("main h2").length).toBe(SECTION_IDS.length);
    expect(Array.from(container.querySelectorAll("main h2")).map((h) => h.id)).toEqual(SECTION_IDS);
    for (const id of SECTION_IDS) {
      const h = container.querySelector(`h2#${id}`)!;
      const section = h.closest("section")!;
      expect(section.getAttribute("aria-labelledby")).toBe(id);
      expect(section.textContent!.replace(h.textContent!, "").trim().length, id).toBeGreaterThan(5);
    }
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const other = lang === "ar" ? HEBREW_RE : ARABIC_RE;
    container.querySelectorAll("main h2").forEach((h) => expect(h.textContent).not.toMatch(other));
  });

  it("אין placeholders שלא נפתרו ואין undefined", () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    const text = container.textContent!;
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(text).not.toMatch(/\{[A-Za-z_]+\}/);
    expect(text).not.toMatch(/undefined|\[object Object\]|NaN/);
    expect(container.querySelectorAll("[data-placeholder]")).toHaveLength(0);
    expect((JSON.stringify(dict).match(/\{\{(\w+)\}\}/g) ?? []).length).toBeGreaterThan(3);
  });

  it("הערת טיוטה (role=note) מהמילון המשותף", () => {
    renderWithLang(<AccessibilityPage />, lang);
    const note = screen.getByRole("note", { name: common.legalDraft.accessibility.ariaLabel });
    expect(note).toHaveTextContent(common.legalDraft.accessibility.text);
    expect(note).toHaveTextContent(common.draft);
  });

  it("פריט 'הפחתת תנועה' נשאר, ו'יעד ולא אישור עמידה' מופיע", () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    const adj = sectionText(container, "adjustments");
    expect(adj).toContain(lang === "ar" ? "تقليل الحركة" : "הפחתת תנועה");
    expect(sectionText(container, "standard")).toContain(lang === "ar" ? "هدف وليس شهادة" : "זהו יעד ולא אישור עמידה");
  });

  it("main lang/dir, קישור חזרה, מצייני brand/wcag21 נפתרו", () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("lang", lang);
    expect(main).toHaveAttribute("dir", "rtl");
    expect(within(main).getByRole("link", { name: common.backToHome })).toHaveAttribute("href", "/");
    expect(main.textContent).toContain("MAJIDA Beauté Center");
    expect(sectionText(container, "standard")).toContain("WCAG 2.1");
  });

  it("axe: 0 הפרות", async () => {
    const { container } = renderWithLang(<AccessibilityPage />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("/accessibility — שוויון בין השפות", () => {
  it("אותם מצייני מקום בכל סעיף, ואותם קישורי tel", () => {
    const slots = (s: unknown) => (JSON.stringify(s).match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const id of SECTION_IDS) {
      const k = id as keyof typeof accessibilityHe.sections;
      expect(slots(accessibilityAr.sections[k]), id).toEqual(slots(accessibilityHe.sections[k]));
    }
    expect(slots(accessibilityAr.intro)).toEqual(slots(accessibilityHe.intro));
    const tels = (lang: "ar" | "he") => {
      const { container, unmount } = renderWithLang(<AccessibilityPage />, lang);
      const r = Array.from(container.querySelectorAll("main a[href^='tel:']")).map((a) => a.getAttribute("href"));
      unmount();
      return r;
    };
    expect(tels("ar")).toEqual(tels("he"));
  });

  it("העובדות אינן מוקשחות במילונים", () => {
    for (const d of [JSON.stringify(accessibilityAr), JSON.stringify(accessibilityHe)]) {
      for (const f of [LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_ADDRESS, LEGAL_EFFECTIVE_DATE, LEGAL_CONTACT_PHONE_TEL]) {
        expect(d).not.toContain(f);
      }
    }
  });
});

describe("/accessibility — החלפת שפה חיה", () => {
  it("ar -> he -> ar מחליף כותרת, סעיף פיזי, lang וטיוטה ללא רענון", () => {
    renderWithLang(<AccessibilityPage />, "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(accessibilityAr.title);
    expect(document.documentElement.lang).toBe("ar");
    expect(screen.getByText(`${ACCESSIBILITY_PHYSICAL_ACCESS_AR}.`)).toBeInTheDocument();
    act(() => setLanguage("he"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(accessibilityHe.title);
    expect(screen.getByText(`${LEGAL_ACCESS_PHYSICAL_TEXT}.`)).toBeInTheDocument();
    expect(screen.queryByText(`${ACCESSIBILITY_PHYSICAL_ACCESS_AR}.`)).toBeNull();
    expect(screen.getByRole("main")).toHaveAttribute("lang", "he");
    expect(document.documentElement.lang).toBe("he");
    expect(screen.getByRole("note", { name: commonHe.legalDraft.accessibility.ariaLabel })).toBeInTheDocument();
    act(() => setLanguage("ar"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(accessibilityAr.title);
    expect(screen.getByRole("main")).toHaveAttribute("lang", "ar");
  });
});

describe("/accessibility — העמוד נשאר סטטי (בדיקת מקור)", () => {
  it("אין cookies()/headers()/searchParams/dynamic/async/generateMetadata/use client", () => {
    expect(CODE).not.toMatch(/from\s+["']next\/headers["']/);
    expect(CODE).not.toMatch(/\b(cookies|headers|draftMode|connection|unstable_noStore|noStore)\s*\(/);
    expect(CODE).not.toMatch(/searchParams|params\b/);
    expect(CODE).not.toMatch(/export\s+const\s+(dynamic|revalidate|fetchCache)\b/);
    expect(CODE).not.toMatch(/generateMetadata/);
    expect(CODE).not.toMatch(/async\s+function/);
    expect(SRC).not.toMatch(/^\s*["']use client["']/m);
    expect(CODE).toMatch(/getPageMeta\("accessibility",\s*"ar"\)/);
  });
});
