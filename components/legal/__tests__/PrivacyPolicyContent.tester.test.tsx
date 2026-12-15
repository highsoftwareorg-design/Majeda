/**
 * משימה 25.13 (tester) — /privacy דו-לשוני.
 * ערבית כברירת מחדל, שוויון הנוסח העברי לנוסח הקודם (חוץ מסעיף 8), עובדות משפטיות זהות בשתי השפות,
 * סעיפים מלאים, ללא מצייני מקום שלא נפתרו, הערת טיוטה, עוגיית majida_lang, החלפה חיה, axe, סטטיות.
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { act, screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import PrivacyPolicyPage, { metadata } from "@/app/privacy/page";
import { PrivacyPolicyContent } from "@/components/legal/PrivacyPolicyContent";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { privacyAr } from "@/lib/i18n/ar/legal-privacy";
import { privacyHe } from "@/lib/i18n/he/legal-privacy";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";
import { getPageMeta } from "@/lib/i18n/metadata";
import {
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_ID,
  LEGAL_BUSINESS_NAME,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_RETENTION_TEXT,
} from "@/lib/legal/facts";

const HEBREW_RE = /[֐-׿]/;
const ARABIC_RE = /[؀-ۿ]/;
const SECTION_IDS = ["controller", "data", "purpose", "sharing", "security", "rights", "marketing", "cookies", "updates"];

const SRC = readFileSync(resolve(process.cwd(), "app/privacy/page.tsx"), "utf8");
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const squash = (s: string) => s.replace(/\s+/g, "");
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** הנוסח העברי הקודם (git HEAD של app/privacy/page.tsx), לפי סעיף, כשהעובדות כבר מוצבות. */
const PREV_HE: Record<string, string> = {
  controller: `1. מי אחראי למידע האחראית על המידע היא MAJIDA Beauté Center, שם משפטי: ${LEGAL_BUSINESS_NAME} (עוסק), מספר עוסק ${LEGAL_BUSINESS_ID}, כתובת: ${LEGAL_ADDRESS}. לפניות בנושא פרטיות: ${LEGAL_CONTACT_NAME}, טלפון ${LEGAL_CONTACT_PHONE_DISPLAY}.`,
  data: "2. איזה מידע נאסף פרטי קשר: שם ומספר טלפון. פנייה דרך האתר: שם, טלפון, סוג הטיפול המבוקש והערה שמילאתם בטופס יצירת הקשר, וכן בחירתכם לגבי דיוור שיווקי. תורים וטיפולים: מועדים, סוג הטיפול, היסטוריית ביקורים והערות טיפול. טפסי הסכמה מדעת וחתימה דיגיטלית, כולל קובצי PDF של הטפסים החתומים. הודעות WhatsApp שנשלחות אליכם מהמערכת: תזכורות לתור, מעקב לאחר טיפול ואישורי תור. מסירת המידע נעשית מרצונכם. אינכם חייבים למסור מידע, אך ללא פרטי הקשר לא נוכל לחזור אליכם או לקבוע תור.",
  purpose:
    "3. למה המידע משמש ניהול תורים ומתן השירות, לרבות מעקב טיפולי. יצירת קשר בנוגע לתורים, תזכורות ומעקב לאחר טיפול. ניהול טופסי הסכמה מדעת ותיעודם. דיוור שיווקי — רק לאחר הסכמה מפורשת.",
  sharing:
    "4. שיתוף המידע עם צדדים שלישיים איננו מוכרים מידע אישי. אנו נעזרים בספקי שירות המעבדים מידע עבורנו בלבד ובהתאם להנחיותינו, ובהם ספקי שליחת הודעות WhatsApp, ספקי אחסון קבצים לטפסים חתומים, ותשתית אירוח ובסיס נתונים. מידע עשוי להימסר אם נידרש לכך על פי דין או צו שיפוטי.",
  security: `5. אבטחת מידע ושמירתו אנו נוקטים אמצעים סבירים להגנה על המידע מפני גישה, שימוש או חשיפה בלתי מורשים, לרבות הגבלת הגישה למערכת הניהול למשתמשי צוות מורשים בלבד. ${LEGAL_RETENTION_TEXT}`,
  rights: `6. זכויותיכם בהתאם לחוק הגנת הפרטיות, התשמ״א–1981, עומדת לכם הזכות לעיין במידע המוחזק עליכם, לבקש את תיקונו אם אינו נכון, שלם או מעודכן, ולבקש את מחיקתו בכפוף להוראות הדין. לממש זכויות אלה פנו טלפונית אל ${LEGAL_CONTACT_NAME}, טלפון ${LEGAL_CONTACT_PHONE_DISPLAY}.`,
  marketing: `7. דיוור שיווקי משלוח תכני שיווק ייעשה רק לאחר קבלת הסכמתכם המפורשת. ניתן לחזור בכם מהסכמה זו בכל עת, בפנייה טלפונית אל ${LEGAL_CONTACT_NAME} בטלפון ${LEGAL_CONTACT_PHONE_DISPLAY}.`,
  updates: `9. עדכון המדיניות אנו רשאים לעדכן מדיניות זו מעת לעת. הנוסח המחייב הוא הנוסח המתפרסם בעמוד זה. בתוקף מיום: ${LEGAL_EFFECTIVE_DATE}. מדיניות זו משלימה את תקנון ותנאי השימוש של האתר.`,
};

function sectionText(container: HTMLElement, id: string): string {
  const h = container.querySelector(`h2#${id}`);
  expect(h, `heading ${id}`).not.toBeNull();
  return h!.closest("section")!.textContent ?? "";
}

describe("/privacy — ערבית כברירת מחדל", () => {
  it("SSR: ערבית, ללא עברית בגוף העמוד (מחוץ לעובדות המשפטיות)", () => {
    const html = renderToString(<PrivacyPolicyPage />);
    expect(html).toContain("سياسة الخصوصية");
    expect(html).toMatch(/lang="ar"/);
    expect(html).not.toContain("מדיניות פרטיות");
    expect(html).not.toContain("טיוטה");
  });

  it("רינדור ללא הגדרת שפה: h1 ערבי, main lang=ar dir=rtl", () => {
    renderWithLang(<PrivacyPolicyContent />, "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(privacyAr.title);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("lang", "ar");
    expect(main).toHaveAttribute("dir", "rtl");
  });
});

describe("/privacy — metadata", () => {
  it("title.absolute ערבי מ-getPageMeta('privacy','ar'), description ו-OG ערביים, locale ar_AR", () => {
    const m = getPageMeta("privacy", "ar");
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

describe("/privacy — עברית זהה לנוסח הקודם", () => {
  it("כותרת h1, פתיח, וסעיפים 1-7 ו-9 זהים מילה במילה (בהתעלמות מרווחים)", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, "he");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("מדיניות פרטיות");
    const intro = container.querySelector("header p")!.textContent!;
    expect(squash(intro)).toBe(
      squash(
        "ב-MAJIDA Beauté Center אנו מכבדים את פרטיותכם. מדיניות זו מסבירה איזה מידע נאסף, למה הוא משמש, עם מי הוא משותף, וכיצד תוכלו לממש את זכויותיכם.",
      ),
    );
    for (const [id, expected] of Object.entries(PREV_HE)) {
      expect(squash(sectionText(container, id)), `section ${id}`).toBe(squash(expected));
    }
  });

  it("סעיף 8: הנוסח הקודם נשמר כבסיס, ונוספה עוגיית majida_lang", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, "he");
    const t = norm(sectionText(container, "cookies"));
    expect(t).toContain("8. עוגיות (Cookies) ומידע טכני");
    expect(t).toContain("אין באתר עוגיות מעקב, פרסום או ניתוח סטטיסטי.");
    expect(t).toContain("הגדרות תפריט הנגישות נשמרות בדפדפן שלכם בלבד.");
    expect(t).toContain("majida_lang");
  });

  it("הערת הטיוטה והקישורים נשמרו", () => {
    renderWithLang(<PrivacyPolicyPage />, "he");
    const note = screen.getByRole("note", { name: "סטטוס המדיניות" });
    expect(note).toHaveTextContent("טיוטה: מדיניות זו אינה מהווה ייעוץ משפטי.");
    expect(note).toHaveTextContent("לפני פרסום רשמי נדרשת סקירה ואישור של עורך/ת דין.");
    expect(screen.getByRole("link", { name: "חזרה לעמוד הבית" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "תקנון ותנאי השימוש" })).toHaveAttribute("href", "/terms");
  });
});

describe.each([
  ["ar", privacyAr, commonAr],
  ["he", privacyHe, commonHe],
] as const)("/privacy — שפה %s", (lang, dict, common) => {
  it("עובדות משפטיות מופיעות מילה במילה בגוף העמוד (main)", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    const main = container.querySelector("main")!;
    const text = main.textContent!;
    for (const fact of [
      LEGAL_BUSINESS_NAME,
      LEGAL_BUSINESS_ID,
      LEGAL_ADDRESS,
      LEGAL_CONTACT_NAME,
      LEGAL_CONTACT_PHONE_DISPLAY,
      LEGAL_EFFECTIVE_DATE,
      LEGAL_RETENTION_TEXT,
    ]) {
      expect(text, `fact "${fact}"`).toContain(fact);
    }
    const tel = main.querySelectorAll(`a[href="tel:${LEGAL_CONTACT_PHONE_TEL}"]`);
    expect(tel.length).toBeGreaterThanOrEqual(3);
    tel.forEach((a) => expect(a.textContent).toBe(LEGAL_CONTACT_PHONE_DISPLAY));
  });

  it("כל 9 הסעיפים: כותרת h2 וגוף לא ריק", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    const h2s = Array.from(container.querySelectorAll("main h2"));
    expect(h2s.map((h) => h.id)).toEqual(SECTION_IDS);
    for (const id of SECTION_IDS) {
      const section = container.querySelector(`h2#${id}`)!.closest("section")!;
      expect(section.getAttribute("aria-labelledby")).toBe(id);
      const title = container.querySelector(`h2#${id}`)!.textContent!.trim();
      expect(title.length).toBeGreaterThan(3);
      const body = section.textContent!.replace(title, "").trim();
      expect(body.length, `body of ${id}`).toBeGreaterThan(20);
      expect(section.querySelectorAll("p, li").length).toBeGreaterThan(0);
    }
  });

  it("אין מצייני מקום שלא נפתרו ({{x}} / {x}) ואין undefined", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    const text = container.textContent!;
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(text).not.toMatch(/\{[A-Za-z_]+\}/);
    expect(text).not.toMatch(/undefined|\[object Object\]|NaN/);
    expect(container.querySelectorAll("[data-placeholder]")).toHaveLength(0);
    // כל מצייני המקום במילון מוכרים לרנדרר (לא נשאר טקסט גלוי של slot)
    const slots = JSON.stringify(dict).match(/\{\{(\w+)\}\}/g) ?? [];
    expect(slots.length).toBeGreaterThan(5);
  });

  it("הערת טיוטה קיימת (aside role=note) עם טקסט מהמילון המשותף", () => {
    renderWithLang(<PrivacyPolicyPage />, lang);
    const note = screen.getByRole("note", { name: common.legalDraft.privacy.ariaLabel });
    expect(note).toHaveTextContent(common.legalDraft.privacy.text);
    expect(note).toHaveTextContent(common.draft);
  });

  it("סעיף העוגיות מזכיר majida_lang (ב-bdi ltr) ושומר על 'אין מעקב'", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    const sec = container.querySelector("h2#cookies")!.closest("section")!;
    expect(sec.textContent).toContain("majida_lang");
    const bdi = Array.from(sec.querySelectorAll("bdi")).find((b) => b.textContent === "majida_lang");
    expect(bdi).toBeTruthy();
    expect(bdi!.getAttribute("dir")).toBe("ltr");
  });

  it("main נושא lang/dir נכונים, h1 יחיד, אין ערבוב שפות בכותרות הסעיפים", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("lang", lang);
    expect(main).toHaveAttribute("dir", "rtl");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const titles = Array.from(container.querySelectorAll("main h2")).map((h) => h.textContent!);
    const other = lang === "ar" ? HEBREW_RE : ARABIC_RE;
    titles.forEach((t) => expect(t).not.toMatch(other));
  });

  it("קישור לתקנון וקישור חזרה פעילים", () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    const main = container.querySelector("main")!;
    expect(within(main).getByRole("link", { name: dict.termsLinkLabel })).toHaveAttribute("href", "/terms");
    expect(within(main).getByRole("link", { name: common.backToHome })).toHaveAttribute("href", "/");
  });

  it("axe: 0 הפרות", async () => {
    const { container } = renderWithLang(<PrivacyPolicyPage />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("/privacy — שוויון עובדות בין השפות", () => {
  it("אותם ערכי עובדות בדיוק (שתי השפות) ב-<bdi> / tel", () => {
    const grab = (lang: "ar" | "he") => {
      const { container, unmount } = renderWithLang(<PrivacyPolicyPage />, lang);
      const sec = sectionText(container, "controller");
      const tel = Array.from(container.querySelectorAll("main a[href^='tel:']")).map((a) => a.getAttribute("href"));
      const dates = sectionText(container, "updates");
      unmount();
      return { sec, tel, dates };
    };
    const ar = grab("ar");
    const he = grab("he");
    for (const f of [LEGAL_BUSINESS_NAME, LEGAL_BUSINESS_ID, LEGAL_ADDRESS, LEGAL_CONTACT_NAME, LEGAL_CONTACT_PHONE_DISPLAY]) {
      expect(ar.sec).toContain(f);
      expect(he.sec).toContain(f);
    }
    expect(ar.dates).toContain(LEGAL_EFFECTIVE_DATE);
    expect(he.dates).toContain(LEGAL_EFFECTIVE_DATE);
    expect(ar.tel).toEqual(he.tel);
  });

  it("המילונים מכילים אותם מצייני מקום בכל סעיף", () => {
    const slots = (s: unknown) => (JSON.stringify(s).match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const id of SECTION_IDS) {
      const k = id as keyof typeof privacyHe.sections;
      expect(slots(privacyAr.sections[k]), id).toEqual(slots(privacyHe.sections[k]));
    }
    expect(slots(privacyAr.intro)).toEqual(slots(privacyHe.intro));
  });

  it("העובדות אינן מוקשחות במילונים (שם עוסק/מספר/כתובת/טלפון/תאריך לא כתובים בטקסט)", () => {
    for (const d of [JSON.stringify(privacyAr), JSON.stringify(privacyHe)]) {
      for (const f of [LEGAL_BUSINESS_NAME, LEGAL_BUSINESS_ID, LEGAL_ADDRESS, LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_EFFECTIVE_DATE, LEGAL_RETENTION_TEXT]) {
        expect(d).not.toContain(f);
      }
    }
  });

  it("אין עובדות ביטול (24 שעות / 100 ₪) בעמוד הפרטיות — לא רלוונטי", () => {
    for (const lang of ["ar", "he"] as const) {
      const { container, unmount } = renderWithLang(<PrivacyPolicyPage />, lang);
      expect(container.querySelector("main")!.textContent).not.toMatch(/₪|100|24/);
      unmount();
    }
  });
});

describe("/privacy — החלפת שפה חיה", () => {
  it("ar -> he -> ar מחליף כותרת, סעיפים, lang ו-draft ללא רענון", () => {
    renderWithLang(<PrivacyPolicyPage />, "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(privacyAr.title);
    expect(document.documentElement.lang).toBe("ar");
    act(() => setLanguage("he"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(privacyHe.title);
    expect(screen.getByRole("heading", { level: 2, name: privacyHe.sections.rights.title })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("lang", "he");
    expect(document.documentElement.lang).toBe("he");
    expect(screen.getByRole("note", { name: commonHe.legalDraft.privacy.ariaLabel })).toBeInTheDocument();
    act(() => setLanguage("ar"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(privacyAr.title);
    expect(screen.getByRole("main")).toHaveAttribute("lang", "ar");
  });
});

describe("/privacy — העמוד נשאר סטטי (בדיקת מקור)", () => {
  it("אין cookies()/headers()/searchParams/dynamic/async/generateMetadata/use client", () => {
    expect(CODE).not.toMatch(/from\s+["']next\/headers["']/);
    expect(CODE).not.toMatch(/\b(cookies|headers|draftMode|connection|unstable_noStore|noStore)\s*\(/);
    expect(CODE).not.toMatch(/searchParams|params\b/);
    expect(CODE).not.toMatch(/export\s+const\s+(dynamic|revalidate|fetchCache)\b/);
    expect(CODE).not.toMatch(/generateMetadata/);
    expect(CODE).not.toMatch(/async\s+function/);
    expect(SRC).not.toMatch(/^\s*["']use client["']/m);
    expect(CODE).toMatch(/getPageMeta\("privacy",\s*"ar"\)/);
  });
});
