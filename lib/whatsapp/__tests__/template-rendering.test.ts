/**
 * lib/whatsapp/__tests__/template-rendering.test.ts
 * Task 14.3 (תיקוני בעלים 2026-11-21) — רינדור הגופים עם ערכי דוגמה מציאותיים.
 * §15: נוספה תבנית admin_daily_followups (משתנה openTaskCount, בלי שם לקוחה).
 * §16.1: נוספו consent_signing_link (משתנה signingUrl) ו-appointment_confirmation.
 *
 * הרינדור כאן הוא מדומה (החלפת {{n}} לפי variableMap), בלי שליחה ובלי רשת.
 * תרחישים:
 *  - "רגיל": שם לקוחה קיים, שם טיפול שמתחיל ב"טיפול" (עובר ב-stripLeadingTreatmentWord)
 *  - "שם חסר": שם לקוחה null → "לקוחה יקרה" (clientNameOrFallback)
 *  - "שם ריק": שם לקוחה של רווחים בלבד → אותו fallback, ושם טיפול בלי הקידומת
 *  - "examples": ערכי הדוגמה שנשלחים ל-Content API (def.examples)
 *
 * בדיקות לכל תבנית ולכל תרחיש:
 *  1. לא נשארו "{{" / "}}"; אין "undefined" / "null"
 *  2. אין רווחים כפולים, שורה חדשה או טאב (כללי Meta לערכי משתנים/גוף)
 *  3. אין "טיפול טיפול" ואין "יום יום"
 *  4. כל מספר placeholder בגוף קיים ב-variableMap, ולכל מפתח יש ערך לא ריק
 */

import { describe, it, expect } from "vitest";
import {
  CLINIC_WHATSAPP_URL,
  TEMPLATE_DEFINITIONS,
  extractPlaceholderIndexes,
  type TemplateDefinition,
} from "@/lib/whatsapp/template-definitions";
import {
  clientNameOrFallback,
  formatReminderDate,
  formatReminderTime,
  stripLeadingTreatmentWord,
} from "@/lib/whatsapp/template-values";
import { buildLeadTemplateValues } from "@/lib/leads/lead-message-values";

/** מועד תור פיקטיבי: 2026-11-25 10:00 שעון ישראל (יום רביעי). */
const APPOINTMENT_AT = new Date("2026-11-25T08:00:00Z");

interface Scenario {
  name: string;
  /** ערכים לפי מפתח סמנטי (variableMap) */
  values: (def: TemplateDefinition) => Record<string, string>;
}

function sharedValues(firstName: string | null, treatmentName: string): Record<string, string> {
  return {
    firstName: clientNameOrFallback(firstName),
    treatment: stripLeadingTreatmentWord(treatmentName),
    date: formatReminderDate(APPOINTMENT_AT),
    time: formatReminderTime(APPOINTMENT_AT),
    address: "רחוב הדוגמה 1, כרמיאל",
    offerText: "10% הנחה על טיפולי פנים עד סוף החודש",
    offerLink: CLINIC_WHATSAPP_URL,
    openTaskCount: "3",
    signingUrl: "https://www.majida-beauty.online/sign/abc123",
    // admin_new_lead (§19): ערכים כפי שמחזיר buildLeadTemplateValues (מחוטאים, שורה אחת)
    ...buildLeadTemplateValues({
      name: "דנה לוי",
      phone: "0500000000",
      treatmentId: "טיפול פנים",
      note: "מעוניינת בתור\nבשבוע הבא",
    }),
  };
}

const SCENARIOS: Scenario[] = [
  {
    name: "רגיל",
    values: () => sharedValues("דנה", "טיפול פנים"),
  },
  {
    name: "שם לקוחה חסר",
    values: () => sharedValues(null, "הסרת שיער בלייזר"),
  },
  {
    name: "שם לקוחה ריק (רווחים בלבד)",
    values: () => sharedValues("   ", "טיפול פילינג כימי"),
  },
  {
    name: "ערכי הדוגמה של ה-Content API",
    values: (def) => {
      const out: Record<string, string> = {};
      def.variableMap.forEach((key, i) => {
        out[key] = def.examples[String(i + 1)] ?? "";
      });
      return out;
    },
  },
];

/** מחליף {{n}} לפי הסדר ב-variableMap. placeholder ללא ערך נשאר כמו שהוא (והבדיקה תכשיל). */
function render(def: TemplateDefinition, values: Record<string, string>): string {
  const ordered = def.variableMap.map((key) => values[key]);
  return def.body.replace(/\{\{(\d+)\}\}/g, (match, n: string) => {
    const value = ordered[Number(n) - 1];
    return value === undefined ? match : value;
  });
}

describe("רינדור תבניות WhatsApp (ערכים מציאותיים)", () => {
  for (const def of TEMPLATE_DEFINITIONS) {
    describe(def.name, () => {
      for (const scenario of SCENARIOS) {
        describe(`תרחיש: ${scenario.name}`, () => {
          const values = scenario.values(def);
          const rendered = render(def, values);

          it("לא נשארו placeholders ואין undefined/null", () => {
            expect(rendered).not.toMatch(/\{\{|\}\}/);
            expect(rendered).not.toMatch(/undefined|null/);
          });

          it("אין רווחים כפולים, שורה חדשה או טאב", () => {
            expect(rendered).not.toMatch(/ {2,}/);
            expect(rendered).not.toMatch(/[\n\r\t]/);
          });

          it("אין 'טיפול טיפול' ואין 'יום יום'", () => {
            expect(rendered).not.toContain("טיפול טיפול");
            expect(rendered).not.toContain("יום יום");
          });

          it("כל ערך משתנה לא ריק, וכל placeholder בגוף קיים ב-variableMap", () => {
            for (const key of def.variableMap) {
              expect(typeof values[key]).toBe("string");
              expect(values[key].trim()).not.toBe("");
            }
            const indexes = extractPlaceholderIndexes(def.body);
            for (const n of indexes) {
              expect(n).toBeGreaterThanOrEqual(1);
              expect(n).toBeLessThanOrEqual(def.variableMap.length);
            }
          });
        });
      }
    });
  }

  it("24h: התאריך והשעה מוזרקים כ'ביום רביעי 25/11 בשעה 10:00'", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "appointment_reminder_24h")!;
    const rendered = render(def, sharedValues("דנה", "טיפול פנים"));
    expect(rendered).toContain("ביום רביעי 25/11 בשעה 10:00");
    expect(rendered).toContain("לטיפול פנים");
  });

  it("3h: השעה מוזרקת כ'מתחיל היום בשעה 10:00'", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "appointment_reminder_3h")!;
    expect(render(def, sharedValues("דנה", "טיפול פנים"))).toContain("מתחיל היום בשעה 10:00");
  });

  it("שם לקוחה חסר: ההודעה נפתחת ב'שלום לקוחה יקרה,' (לתבניות שמשתמשות בשם לקוחה)", () => {
    for (const def of TEMPLATE_DEFINITIONS.filter((d) => d.variableMap.includes("firstName"))) {
      expect(render(def, sharedValues(null, "הסרת שיער בלייזר")), def.name).toMatch(/^שלום לקוחה יקרה,/);
    }
  });

  it("admin_daily_followups: לא משתמשת בשם לקוחה, ונפתחת ב'שלום,' (ללא fallback)", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "admin_daily_followups")!;
    expect(def.variableMap).not.toContain("firstName");
    expect(render(def, sharedValues(null, "הסרת שיער בלייזר"))).toMatch(/^שלום, תזכורת יומית/);
  });

  it("admin_daily_followups: ספירה 3 מוזרקת כ'הוא 3' ולא נשאר placeholder", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "admin_daily_followups")!;
    const rendered = render(def, { openTaskCount: "3" });
    expect(rendered).toContain("מספר משימות המעקב הפתוחות שממתינות לטיפולך הוא 3.");
    expect(rendered).not.toMatch(/\{\{|\}\}/);
  });

  it("admin_daily_followups: הקישור לרשימת המשימות מופיע בגוף פעם אחת, ואין קישור המרפאה", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "admin_daily_followups")!;
    const rendered = render(def, { openTaskCount: "12" });
    expect(rendered.split("https://www.majida-beauty.online/tasks").length - 1).toBe(1);
    expect(rendered).not.toContain(CLINIC_WHATSAPP_URL);
    expect(rendered).not.toMatch(/\{\{|\}\}/);
  });

  it("follow-up: נוסח תזכורת מעקב (לא תודה) ונטען במלואו", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "post_treatment_followup")!;
    const rendered = render(def, sharedValues("דנה", "טיפול פנים"));
    expect(rendered).toBe(
      `שלום דנה, תזכורת ממרכז MAJIDA Beauté Center: הגיע הזמן לתור המעקב שלך אחרי הטיפול פנים. לקביעת התור: ${CLINIC_WHATSAPP_URL} או השיבי להודעה זו.`,
    );
    expect(rendered).not.toContain("תודה");
  });

  it("UTILITY: קישור המרפאה מופיע בגוף פעם אחת בדיוק, והגוף לא מסתיים במשתנה", () => {
    const utilityDefs = TEMPLATE_DEFINITIONS.filter((d) => d.category === "UTILITY");
    expect(utilityDefs.map((d) => d.name)).toEqual([
      "appointment_reminder_24h",
      "appointment_reminder_3h",
      "post_treatment_followup",
      "admin_daily_followups",
      "consent_signing_link",
      "appointment_confirmation",
      "admin_new_lead",
    ]);
    // admin_daily_followups מכילה את קישור הבעלים (ADMIN_TASKS_URL), consent_signing_link מכילה
    // קישור חתימה משתנה ({{2}}), ו-admin_new_lead ללא קישור כלל — ראו בדיקות נפרדות
    const clinicLinkDefs = utilityDefs.filter(
      (d) =>
        d.name !== "admin_daily_followups" &&
        d.name !== "consent_signing_link" &&
        d.name !== "admin_new_lead",
    );
    for (const def of clinicLinkDefs) {
      const rendered = render(def, sharedValues("דנה", "טיפול פנים"));
      const occurrences = rendered.split(CLINIC_WHATSAPP_URL).length - 1;
      expect(occurrences, def.name).toBe(1);
      expect(def.body.trim(), def.name).not.toMatch(/\{\{\d+\}\}$/);
    }
  });

  it("admin_new_lead (19.13): רינדור עם ערכים מחוטאים נשאר שורה אחת, ללא URL וללא placeholder", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "admin_new_lead")!;
    const hostile = buildLeadTemplateValues({
      name: "דנה\r\nלוי\t{{1}}",
      phone: "050-000-0000",
      treatmentId: "other",
      note: "שלום\n\nבקרי ב-http://evil.example/x או www.evil.example או a@b.example   " + String.fromCharCode(0x2028) + " {{2}}",
    });
    const rendered = render(def, hostile);
    expect(rendered).not.toMatch(/[\n\r\t]/);
    expect(rendered).not.toContain(String.fromCharCode(0x2028));
    expect(rendered).not.toContain(String.fromCharCode(0x2029));
    expect(rendered).not.toMatch(/ {2,}/);
    expect(rendered).not.toMatch(/\{\{|\}\}/);
    expect(rendered).not.toMatch(/https?:\/\/|www\./i);
    expect(rendered).not.toContain("evil.example");
    expect(rendered).toContain("טיפול מבוקש: לא צוין.");
    expect(rendered).toContain("טלפון: 0500000000.");
    expect(rendered).toContain("[קישור הוסר]");
    for (const key of def.variableMap) {
      expect(hostile[key as keyof typeof hostile].trim(), key).not.toBe("");
    }
  });

  it("admin_new_lead (19.13): הערה ארוכה נחתכת ועדיין שורה אחת", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "admin_new_lead")!;
    const values = buildLeadTemplateValues({
      name: "דנה לוי",
      phone: "0500000000",
      treatmentId: "טיפול פנים",
      note: "א\n".repeat(500),
    });
    expect(values.leadNote.length).toBeLessThanOrEqual(200);
    expect(render(def, values)).not.toMatch(/[\n\r\t]/);
  });

  it("consent_signing_link: מזריק את שם הלקוחה ואת קישור החתימה, בלי קישור המרפאה", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "consent_signing_link")!;
    const signingUrl = "https://www.majida-beauty.online/sign/abc123";
    const rendered = render(def, { ...sharedValues("דנה", "טיפול פנים"), signingUrl });
    expect(rendered).toBe(
      `שלום דנה, לפני הטיפול ב-MAJIDA Beauté Center נדרשת חתימה על טופס הסכמה. לחתימה לחצי על הקישור: ${signingUrl} . הקישור אישי ותקף לזמן מוגבל. תודה.`,
    );
    expect(rendered).not.toContain(CLINIC_WHATSAPP_URL);
  });

  it("appointment_confirmation: מזריקה שם, טיפול, תאריך, שעה וכתובת כמו התזכורת, וקישור המרפאה פעם אחת", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "appointment_confirmation")!;
    const rendered = render(def, sharedValues("דנה", "טיפול פנים"));
    expect(rendered).toBe(
      `שלום דנה, התור שלך ב-MAJIDA Beauté Center נקבע: טיפול פנים ביום רביעי 25/11 בשעה 10:00. כתובת: רחוב הדוגמה 1, כרמיאל. לשינוי או לשאלות: ${CLINIC_WHATSAPP_URL} . נשמח לראותך.`,
    );
    expect(rendered.split(CLINIC_WHATSAPP_URL).length - 1).toBe(1);
  });

  it("promo: הוראת הסרה בנוסח 'הסרה' (תואם לכפתור promo_optout)", () => {
    const def = TEMPLATE_DEFINITIONS.find((d) => d.name === "promo_general")!;
    const rendered = render(def, sharedValues("דנה", "טיפול פנים"));
    expect(rendered).toContain('להסרה מרשימת התפוצה לחצי על "הסרה".');
    expect(def.buttons.map((b) => b.title)).toContain("הסרה");
  });
});
