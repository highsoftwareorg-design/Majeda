/**
 * משימה 25.15 (tester) — /terms דו-לשוני.
 * ערבית כברירת מחדל, שוויון הנוסח העברי לנוסח הקודם (סטייה ידועה אחת: רווח משוחזר בסעיף 4),
 * ביטול 24 שעות / 100 ₪, עיר שיפוט, קישור tel, איש קשר, ללא מצייני מקום/דוא"ל, הערת טיוטה,
 * החלפה חיה, axe בשתי השפות, עמוד סטטי.
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { act, screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import TermsOfUsePage, { metadata } from "@/app/terms/page";
import { TermsContent } from "@/components/legal/TermsContent";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { termsAr } from "@/lib/i18n/ar/legal-terms";
import { termsHe } from "@/lib/i18n/he/legal-terms";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";
import { getPageMeta } from "@/lib/i18n/metadata";
import {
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
} from "@/lib/legal/facts";

const HEBREW_RE = /[֐-׿]/;
const ARABIC_RE = /[؀-ۿ]/;
const SECTION_IDS = ["general", "services", "appointments", "privacy", "ip", "liability", "accessibility", "law", "changes", "contact"];

const SRC = readFileSync(resolve(process.cwd(), "app/terms/page.tsx"), "utf8");
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const squash = (s: string) => s.replace(/\s+/g, "");
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** הנוסח העברי הקודם (git HEAD של app/terms/page.tsx) לפי סעיף, כשהעובדות כבר מוצבות. */
const PREV_HE: Record<string, string> = {
  general: `1. כללי אתר זה ("האתר") מופעל על ידי ${LEGAL_BUSINESS_NAME}, עוסק מספר ${LEGAL_BUSINESS_ID}, שכתובתו ${LEGAL_ADDRESS} ("הקליניקה"). "משתמש" — כל אדם הגולש באתר או עושה בו שימוש. בכל מקום בתקנון שבו נכתבת לשון זכר או נקבה, הכוונה לכל המגדרים כאחד. תנאי התקנון מנוסחים בלשון כללית לנוחות הקריאה בלבד, ואינם גורעים מזכויות המוקנות לצרכן/ית לפי דין.`,
  services:
    "2. השירותים והתוכן באתר האתר מציג מידע כללי על הקליניקה ועל הטיפולים המוצעים בה, ומקבל פניות ליצירת קשר. האתר אינו מבצע הזמנת תור. המידע המוצג באתר הוא כללי ועשוי להתעדכן מעת לעת, ואינו מהווה הצעה מחייבת. תמונות להמחשה בלבד. אין במידע המוצג משום התחייבות לתוצאה טיפולית, והוא אינו מהווה ייעוץ רפואי או אסתטי; כל טיפול כפוף לאבחון ולהתאמה אישית במעמד הפגישה.",
  appointments: `3. תורים וביטולים תורים נקבעים בפנייה לקליניקה בטלפון, בכפוף לזמינות. הקליניקה רשאית לדחות או לבטל תור במקרים חריגים, תוך מתן הודעה סבירה למטופל/ת. ביטול תור שנעשה לפחות ${LEGAL_CANCELLATION_FREE_HOURS} שעות לפני מועד התור — ללא עלות. ביטול שנעשה מאוחר יותר יחויב בדמי ביטול בסך ${LEGAL_CANCELLATION_FEE_ILS} ₪. האמור כפוף להוראות הדין, לרבות חוק הגנת הצרכן, התשמ״א–1981, ואין בו כדי לגרוע מזכויות הצרכן/ית לפיו.`,
  privacy:
    "4. פרטיות ומידע אישי השימוש במידע אישי הנמסר באתר כפוף למדיניות הפרטיות של הקליניקה, המהווה חלק בלתי נפרד מתקנון זה. מסירת פרטים אישיים נעשית מרצון, ונתונה להסכמתך; ניתן לעיין במידע, לתקנו או לבקש את מחיקתו בהתאם לחוק הגנת הפרטיות, התשמ״א–1981.",
  ip: "5. קניין רוחני כל הזכויות בתכני האתר — לרבות הטקסטים, העיצוב, הסמל (לוגו), התמונות והסימנים המסחריים — שייכות לקליניקה או לבעלי הזכויות מטעמה, ואין לעשות בהם שימוש, להעתיקם או להפיצם ללא אישור מראש ובכתב.",
  liability:
    "6. אחריות והגבלתה הקליניקה פועלת לשמירה על תקינות האתר ועל דיוק המידע, אך אינה מתחייבת שהשירות יהיה נקי מתקלות או מטעויות, ואינה אחראית לנזק עקיף שנגרם משימוש באתר או מהסתמכות על מידע כללי המוצג בו. אין באמור כדי להגביל אחריות שלא ניתן להגבילה לפי דין, לרבות אחריות לנזק גוף או לנזק שנגרם בזדון או ברשלנות חמורה.",
  accessibility: "7. נגישות הקליניקה פועלת להנגשת האתר. פירוט ההתאמות, המגבלות הידועות ודרכי הפנייה מופיעים בהצהרת הנגישות.",
  law: `8. דין וסמכות שיפוט על תקנון זה ועל השימוש באתר יחולו דיני מדינת ישראל בלבד. סמכות השיפוט הבלעדית בכל מחלוקת תהיה נתונה לבתי המשפט המוסמכים ב${LEGAL_JURISDICTION_CITY}, ואין בכך כדי לגרוע מהוראות כופות לטובת צרכן/ית לפי דין.`,
  changes: `9. שינויים בתקנון הקליניקה רשאית לעדכן תקנון זה מעת לעת. הנוסח המחייב הוא הנוסח המתפרסם בעמוד זה. במקרה של שינוי מהותי תינתן הודעה סבירה, ולגבי התקשרות חדשה תידרש הסכמה מחודשת. בתוקף מיום: ${LEGAL_EFFECTIVE_DATE}`,
  contact: `10. יצירת קשר איש קשר ${LEGAL_CONTACT_NAME} טלפון ${LEGAL_CONTACT_PHONE_DISPLAY} כתובת ${LEGAL_ADDRESS}`,
};

function sectionText(container: HTMLElement, id: string): string {
  const h = container.querySelector(`h2#${id}`);
  expect(h, `heading ${id}`).not.toBeNull();
  return h!.closest("section")!.textContent ?? "";
}

describe("/terms — ערבית כברירת מחדל", () => {
  it("SSR: ערבית, ללא עברית בגוף העמוד (מחוץ לעובדות המשפטיות)", () => {
    const html = renderToString(<TermsOfUsePage />);
    expect(html).toContain("الشروط والأحكام");
    expect(html).toMatch(/lang="ar"/);
    expect(html).not.toContain("תקנון ותנאי שימוש");
    expect(html).not.toContain("טיוטה");
  });

  it("רינדור ב-ar: h1 ערבי, main lang=ar dir=rtl", () => {
    renderWithLang(<TermsContent />, "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(termsAr.title);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("lang", "ar");
    expect(main).toHaveAttribute("dir", "rtl");
  });
});

describe("/terms — metadata", () => {
  it("title.absolute ערבי מ-getPageMeta('terms','ar'), description ו-OG ערביים, locale ar_AR", () => {
    const m = getPageMeta("terms", "ar");
    expect(metadata.title).toEqual({ absolute: m.title });
    expect(metadata.description).toBe(m.description);
    expect(metadata.openGraph?.title).toBe(m.title);
    expect(metadata.openGraph?.description).toBe(m.description);
    expect((metadata.openGraph as { locale?: string }).locale).toBe("ar_AR");
    const abs = (metadata.title as { absolute: string }).absolute;
    expect(abs).toMatch(ARABIC_RE);
    expect(abs).not.toMatch(HEBREW_RE);
    expect((abs.match(/MAJIDA Beauté Center/g) ?? []).length).toBe(1);
  });
});

describe("/terms — עברית זהה לנוסח הקודם", () => {
  it("כותרת h1, פתיח וכל 10 הסעיפים זהים מילה במילה (בהתעלמות מרווחים)", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, "he");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("תקנון ותנאי שימוש");
    const intro = container.querySelector("header p")!.textContent!;
    expect(squash(intro)).toBe(
      squash(
        "תקנון זה מסדיר את השימוש באתר MAJIDA Beauté Center ואת ההתקשרות בין הקליניקה לבין המשתמשות והמשתמשים בו. המשך הגלישה והשימוש בשירותי האתר מהווים הסכמה לתנאים שלהלן.",
      ),
    );
    for (const [id, expected] of Object.entries(PREV_HE)) {
      expect(squash(sectionText(container, id)), `section ${id}`).toBe(squash(expected));
    }
  });

  it("הסטייה היחידה: בסעיף 4 הרווח סביב קישור הפרטיות הוחזר", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, "he");
    const t = norm(sectionText(container, "privacy"));
    expect(t).toContain("כפוף למדיניות הפרטיות של הקליניקה");
    expect(t).not.toContain("הפרטיותשל");
  });

  it("הערת הטיוטה והקישורים נשמרו", () => {
    renderWithLang(<TermsOfUsePage />, "he");
    const note = screen.getByRole("note", { name: "סטטוס התקנון" });
    expect(note).toHaveTextContent("טיוטה: תקנון זה אינו מהווה ייעוץ משפטי.");
    expect(screen.getByRole("link", { name: "חזרה לעמוד הבית" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "מדיניות הפרטיות" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "הצהרת הנגישות" })).toHaveAttribute("href", "/accessibility");
  });
});

describe.each([
  ["ar", termsAr, commonAr],
  ["he", termsHe, commonHe],
] as const)("/terms — שפה %s", (lang, dict, common) => {
  it("עובדות משפטיות מילה במילה: שם, עוסק, כתובת, שם איש קשר, טלפון, תאריך, עיר שיפוט", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    const text = container.querySelector("main")!.textContent!;
    for (const fact of [
      LEGAL_BUSINESS_NAME,
      LEGAL_BUSINESS_ID,
      LEGAL_ADDRESS,
      LEGAL_CONTACT_NAME,
      LEGAL_CONTACT_PHONE_DISPLAY,
      LEGAL_EFFECTIVE_DATE,
      LEGAL_JURISDICTION_CITY,
    ]) {
      expect(text, `fact "${fact}"`).toContain(fact);
    }
  });

  it("ביטול: 24 (ספרות מערביות) ללא עלות ו-100 ₪ דמי ביטול, בתוך סעיף 3", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    const t = sectionText(container, "appointments");
    expect(t).toContain(String(LEGAL_CANCELLATION_FREE_HOURS));
    expect(t).toContain("24");
    expect(t).toContain(`${LEGAL_CANCELLATION_FEE_ILS} ₪`);
    expect(t).toContain("100 ₪");
    expect(t).not.toMatch(/[٠-٩]/);
  });

  it("עיר השיפוט בסעיף 8", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    expect(sectionText(container, "law")).toContain(LEGAL_JURISDICTION_CITY);
  });

  it("סעיף 10: איש קשר מילה במילה, קישור tel יחיד, ללא שורת דוא\"ל", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    const sec = container.querySelector("h2#contact")!.closest("section")!;
    expect(within(sec as HTMLElement).getByText(LEGAL_CONTACT_NAME)).toBeInTheDocument();
    const links = within(sec as HTMLElement).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", `tel:${LEGAL_CONTACT_PHONE_TEL}`);
    expect(links[0].textContent).toBe(LEGAL_CONTACT_PHONE_DISPLAY);
    expect(within(sec as HTMLElement).getByText(LEGAL_ADDRESS)).toBeInTheDocument();
    expect(sec.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("כל 10 הסעיפים: h2 וגוף לא ריק, aria-labelledby תקין", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    const h2s = Array.from(container.querySelectorAll("main h2"));
    expect(h2s.map((h) => h.id)).toEqual(SECTION_IDS);
    for (const id of SECTION_IDS) {
      const section = container.querySelector(`h2#${id}`)!.closest("section")!;
      expect(section.getAttribute("aria-labelledby")).toBe(id);
      const title = container.querySelector(`h2#${id}`)!.textContent!.trim();
      expect(section.textContent!.replace(title, "").trim().length, `body of ${id}`).toBeGreaterThan(20);
    }
  });

  it("אין מצייני מקום שלא נפתרו, undefined, מייל או [data-placeholder]", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    const text = container.textContent!;
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(text).not.toMatch(/\{[A-Za-z_]+\}/);
    expect(text).not.toMatch(/undefined|\[object Object\]|NaN/);
    expect(text).not.toContain("@");
    expect(container.querySelectorAll("[data-placeholder]")).toHaveLength(0);
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(JSON.stringify(dict).match(/\{\{(\w+)\}\}/g)!.length).toBeGreaterThan(5);
  });

  it("הערת טיוטה (aside role=note) מהמילון המשותף", () => {
    renderWithLang(<TermsOfUsePage />, lang);
    const note = screen.getByRole("note", { name: common.legalDraft.terms.ariaLabel });
    expect(note.tagName).toBe("ASIDE");
    expect(note).toHaveTextContent(common.legalDraft.terms.text);
    expect(note).toHaveTextContent(common.draft);
  });

  it("main נושא lang/dir, h1 יחיד, כותרות סעיפים ללא ערבוב שפות, קישורים פנימיים", () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("lang", lang);
    expect(main).toHaveAttribute("dir", "rtl");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const other = lang === "ar" ? HEBREW_RE : ARABIC_RE;
    Array.from(container.querySelectorAll("main h2")).forEach((h) => expect(h.textContent!).not.toMatch(other));
    expect(within(main).getByRole("link", { name: dict.privacyLinkLabel })).toHaveAttribute("href", "/privacy");
    expect(within(main).getByRole("link", { name: dict.accessibilityLinkLabel })).toHaveAttribute("href", "/accessibility");
    expect(within(main).getByRole("link", { name: common.backToHome })).toHaveAttribute("href", "/");
  });

  it("axe: 0 הפרות", async () => {
    const { container } = renderWithLang(<TermsOfUsePage />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("/terms — שוויון בין השפות", () => {
  it("אותם מצייני מקום בכל סעיף במילונים", () => {
    const slots = (s: unknown) => (JSON.stringify(s).match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const id of SECTION_IDS) {
      const k = id as keyof typeof termsHe.sections;
      expect(slots(termsAr.sections[k]), id).toEqual(slots(termsHe.sections[k]));
    }
    expect(slots(termsAr.intro)).toEqual(slots(termsHe.intro));
  });

  it("העובדות אינן מוקשחות במילונים (שם/עוסק/כתובת/עיר/תאריך/טלפון)", () => {
    for (const d of [JSON.stringify(termsAr), JSON.stringify(termsHe)]) {
      for (const f of [LEGAL_BUSINESS_NAME, LEGAL_BUSINESS_ID, LEGAL_ADDRESS, LEGAL_JURISDICTION_CITY, LEGAL_EFFECTIVE_DATE, LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_CONTACT_NAME]) {
        expect(d).not.toContain(f);
      }
    }
  });

  it("ללא טענות אסורות בשתי השפות: מחירון, מע״מ, אמצעי תשלום, הזמנת תור באתר", () => {
    const heText = renderWithLang(<TermsOfUsePage />, "he").container.textContent!;
    expect(heText).not.toMatch(/מע״מ|דוא״ל|אמצעי תשלום|כרטיס אשראי|מחירון|רשימת מחירים/);
    const { container } = renderWithLang(<TermsOfUsePage />, "ar");
    expect(container.textContent!).not.toMatch(/ضريبة القيمة المضافة|بريد إلكتروني|وسائل الدفع|بطاقة ائتمان|قائمة الأسعار|قائمة أسعار/);
  });
});

describe("/terms — החלפת שפה חיה", () => {
  it("ar -> he -> ar מחליף h1, סעיפים, lang וטיוטה ללא רענון", () => {
    renderWithLang(<TermsOfUsePage />, "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(termsAr.title);
    expect(document.documentElement.lang).toBe("ar");
    act(() => setLanguage("he"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(termsHe.title);
    expect(screen.getByRole("heading", { level: 2, name: termsHe.sections.law.title })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("lang", "he");
    expect(document.documentElement.lang).toBe("he");
    expect(screen.getByRole("note", { name: commonHe.legalDraft.terms.ariaLabel })).toBeInTheDocument();
    act(() => setLanguage("ar"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(termsAr.title);
    expect(screen.getByRole("main")).toHaveAttribute("lang", "ar");
  });
});

describe("/terms — העמוד נשאר סטטי (בדיקת מקור)", () => {
  it("אין cookies()/headers()/searchParams/dynamic/async/generateMetadata/use client", () => {
    expect(CODE).not.toMatch(/from\s+["']next\/headers["']/);
    expect(CODE).not.toMatch(/\b(cookies|headers|draftMode|connection|unstable_noStore|noStore)\s*\(/);
    expect(CODE).not.toMatch(/searchParams|params\b/);
    expect(CODE).not.toMatch(/export\s+const\s+(dynamic|revalidate|fetchCache)\b/);
    expect(CODE).not.toMatch(/generateMetadata/);
    expect(CODE).not.toMatch(/async\s+function/);
    expect(SRC).not.toMatch(/^\s*["']use client["']/m);
    expect(CODE).toMatch(/getPageMeta\("terms",\s*"ar"\)/);
  });
});
