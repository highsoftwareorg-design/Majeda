/**
 * lib/whatsapp/__tests__/template-definitions.test.ts
 * Task 14.3 — בדיקות ל-template-definitions.ts (מקור אמת יחיד לנוסחים).
 *
 * בודק:
 *  1. שמונה התבניות מוגדרות (שבע קודמות + admin_new_lead, §19; 19.13),
 *     שמות ייחודיים, שפה he
 *  2. כל גוף מופיע במילולו ב-docs/whatsapp-templates.md (התאמה מלאה לנוסח)
 *  3. כל הגדרה עוברת validateTemplateDefinition ללא בעיות
 *  4. כפתורים רק בתבנית 24h ובתבנית השיווק; ל-3h, ל-follow-up ול-admin אין כפתורים
 *  5. validateTemplateDefinition תופס מספור לא רציף / חוסר דוגמה
 *  6. admin_daily_followups (§15): UTILITY, ללא כפתורים, משתנה לא בתחילה/סוף ולא צמוד
 *     (כללי Meta), גוף ≤1024, קישור הבעלים הקבוע בגוף
 *
 * אין רשת ואין DB.
 */

import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  ADMIN_TASKS_URL,
  CLINIC_WHATSAPP_URL,
  TEMPLATE_DEFINITIONS,
  getTemplateDefinition,
  validateTemplateDefinition,
  extractPlaceholderIndexes,
  type TemplateDefinition,
} from "@/lib/whatsapp/template-definitions";

// lib/whatsapp/__tests__ -> repo root
const DOC_PATH = path.resolve(__dirname, "..", "..", "..", "docs", "whatsapp-templates.md");
const DOC = fs.readFileSync(DOC_PATH, "utf8");

describe("template-definitions: שמונה נוסחים", () => {
  it("מוגדרות בדיוק שמונה תבניות בשמות הצפויים", () => {
    expect(TEMPLATE_DEFINITIONS).toHaveLength(8);
    expect(TEMPLATE_DEFINITIONS.map((d) => d.name)).toEqual([
      "appointment_reminder_24h",
      "appointment_reminder_3h",
      "post_treatment_followup",
      "promo_general",
      "admin_daily_followups",
      "consent_signing_link",
      "appointment_confirmation",
      "admin_new_lead",
    ]);
  });

  it("שמות ייחודיים, שפה he, וקטגוריות לפי המסמך", () => {
    const names = TEMPLATE_DEFINITIONS.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    for (const def of TEMPLATE_DEFINITIONS) {
      expect(def.language).toBe("he");
      expect(def.name).toMatch(/^[a-z0-9_]+$/);
    }
    expect(getTemplateDefinition("promo_general")?.category).toBe("MARKETING");
    expect(getTemplateDefinition("appointment_reminder_24h")?.category).toBe("UTILITY");
    expect(getTemplateDefinition("appointment_reminder_3h")?.category).toBe("UTILITY");
    expect(getTemplateDefinition("post_treatment_followup")?.category).toBe("UTILITY");
    expect(getTemplateDefinition("admin_daily_followups")?.category).toBe("UTILITY");
    expect(getTemplateDefinition("consent_signing_link")?.category).toBe("UTILITY");
    expect(getTemplateDefinition("appointment_confirmation")?.category).toBe("UTILITY");
    expect(getTemplateDefinition("admin_new_lead")?.category).toBe("UTILITY");
  });

  it.each(TEMPLATE_DEFINITIONS.map((d) => ({ name: d.name, body: d.body })))(
    "הגוף של $name זהה במילולו לנוסח במסמך docs/whatsapp-templates.md",
    ({ body }) => {
      expect(DOC.includes(body)).toBe(true);
    },
  );

  it.each(TEMPLATE_DEFINITIONS.map((d) => ({ name: d.name, def: d })))(
    "הגדרה תקינה: $name עוברת validateTemplateDefinition",
    ({ def }) => {
      expect(validateTemplateDefinition(def)).toEqual([]);
    },
  );
});

describe("template-definitions: כפתורים", () => {
  it("24h: כפתורים 'מאשרת' ו-'צריכה לשנות' עם ה-id הנכון", () => {
    const def = getTemplateDefinition("appointment_reminder_24h")!;
    expect(def.twilioType).toBe("twilio/quick-reply");
    expect(def.buttons).toEqual([
      { title: "מאשרת", id: "appt_confirm" },
      { title: "צריכה לשנות", id: "appt_change" },
    ]);
  });

  it("3h ו-follow-up: twilio/text ללא כפתורים", () => {
    for (const name of ["appointment_reminder_3h", "post_treatment_followup"]) {
      const def = getTemplateDefinition(name)!;
      expect(def.twilioType).toBe("twilio/text");
      expect(def.buttons).toEqual([]);
    }
  });

  it("promo_general: כפתור 'הסרה' עם promo_optout", () => {
    const def = getTemplateDefinition("promo_general")!;
    expect(def.twilioType).toBe("twilio/quick-reply");
    expect(def.buttons).toEqual([{ title: "הסרה", id: "promo_optout" }]);
  });
});

describe("template-definitions: admin_daily_followups (§15, FR-FU-07)", () => {
  const def = () => getTemplateDefinition("admin_daily_followups")!;

  it("UTILITY, twilio/text, ללא כפתורים", () => {
    expect(def().category).toBe("UTILITY");
    expect(def().twilioType).toBe("twilio/text");
    expect(def().buttons).toEqual([]);
  });

  it("משתנה יחיד openTaskCount = {{1}}, עם ערך דוגמה פיקטיבי", () => {
    expect(def().variableMap).toEqual(["openTaskCount"]);
    expect(extractPlaceholderIndexes(def().body)).toEqual([1]);
    expect(def().examples).toEqual({ "1": "3" });
  });

  it("המשתנה לא בתחילת הגוף ולא בסופו (כלל Meta 1)", () => {
    const body = def().body.trim();
    expect(body).not.toMatch(/^\{\{\d+\}\}/);
    expect(body).not.toMatch(/\{\{\d+\}\}$/);
  });

  it("אין משתנים צמודים (כלל Meta 2)", () => {
    expect(def().body).not.toMatch(/\{\{\d+\}\}\s*\{\{\d+\}\}/);
  });

  it("גוף עד 1024 תווים, ומכיל את הקישור הקבוע לרשימת המשימות פעם אחת", () => {
    expect(def().body.length).toBeLessThanOrEqual(1024);
    expect(def().body.split(ADMIN_TASKS_URL).length - 1).toBe(1);
    expect(def().body).not.toContain(CLINIC_WHATSAPP_URL);
  });

  it("אין מידע אישי בגוף (ללא {{שם}} לקוחה ללא משתנה נוסף)", () => {
    expect(def().variableMap).not.toContain("firstName");
    expect(def().variableMap).not.toContain("clientName");
  });
});

describe("template-definitions: consent_signing_link ו-appointment_confirmation (§16.1)", () => {
  it("שתיהן UTILITY, twilio/text, ללא כפתורים", () => {
    for (const name of ["consent_signing_link", "appointment_confirmation"]) {
      const def = getTemplateDefinition(name)!;
      expect(def.category, name).toBe("UTILITY");
      expect(def.twilioType, name).toBe("twilio/text");
      expect(def.buttons, name).toEqual([]);
    }
  });

  it("consent_signing_link: משתנים firstName ו-signingUrl, קישור חתימה כדוגמה, ו-{{2}} מופיע עם רווח ונקודה", () => {
    const def = getTemplateDefinition("consent_signing_link")!;
    expect(def.variableMap).toEqual(["firstName", "signingUrl"]);
    expect(def.examples).toEqual({
      "1": "דנה",
      "2": "https://www.majida-beauty.online/sign/abc123",
    });
    expect(def.body).toContain("הקישור: {{2}} . הקישור אישי");
    expect(def.body.endsWith("תודה.")).toBe(true);
    expect(def.body).not.toContain(CLINIC_WHATSAPP_URL);
  });

  it("appointment_confirmation: variableMap זהה ל-appointment_reminder_24h וכל הדוגמאות מלאות", () => {
    const def = getTemplateDefinition("appointment_confirmation")!;
    const reminder = getTemplateDefinition("appointment_reminder_24h")!;
    expect(def.variableMap).toEqual(reminder.variableMap);
    expect(def.variableMap).toEqual(["firstName", "treatment", "date", "time", "address"]);
    expect(Object.keys(def.examples).sort()).toEqual(["1", "2", "3", "4", "5"]);
    for (const value of Object.values(def.examples)) {
      expect(value.trim()).not.toBe("");
    }
  });

  it("appointment_confirmation: קישור המרפאה קבוע בגוף פעם אחת בדיוק", () => {
    const def = getTemplateDefinition("appointment_confirmation")!;
    expect(def.body.split(CLINIC_WHATSAPP_URL).length - 1).toBe(1);
  });

  it("שתיהן: משתנה לא בתחילת הגוף ולא בסופו, ואין משתנים צמודים, גוף עד 1024 תווים", () => {
    for (const name of ["consent_signing_link", "appointment_confirmation"]) {
      const def = getTemplateDefinition(name)!;
      const body = def.body.trim();
      expect(body, name).not.toMatch(/^\{\{\d+\}\}/);
      expect(body, name).not.toMatch(/\{\{\d+\}\}$/);
      expect(def.body, name).not.toMatch(/\{\{\d+\}\}\s*\{\{\d+\}\}/);
      expect(def.body.length, name).toBeLessThanOrEqual(1024);
    }
  });
});

describe("template-definitions: admin_new_lead (§19, 19.13)", () => {
  const def = () => getTemplateDefinition("admin_new_lead")!;

  it("UTILITY, he, twilio/text, ללא כפתורים", () => {
    expect(def().category).toBe("UTILITY");
    expect(def().language).toBe("he");
    expect(def().twilioType).toBe("twilio/text");
    expect(def().buttons).toEqual([]);
  });

  it("ארבעה משתנים רציפים לפי הסדר leadName, leadPhone, leadTreatment, leadNote", () => {
    expect(def().variableMap).toEqual(["leadName", "leadPhone", "leadTreatment", "leadNote"]);
    expect(extractPlaceholderIndexes(def().body)).toEqual([1, 2, 3, 4]);
    expect(Object.keys(def().examples).sort()).toEqual(["1", "2", "3", "4"]);
  });

  it("אף משתנה לא בתחילת הגוף או בסופו, ואין משתנים צמודים", () => {
    const body = def().body.trim();
    expect(body).not.toMatch(/^\{\{\d+\}\}/);
    expect(body).not.toMatch(/\{\{\d+\}\}$/);
    expect(def().body).not.toMatch(/\{\{\d+\}\}\s*\{\{\d+\}\}/);
    expect(def().body.length).toBeLessThanOrEqual(1024);
  });

  it("אין URL בגוף (לא wa.me, לא קישור בעלים)", () => {
    expect(def().body).not.toMatch(/https?:\/\/|www\./i);
    expect(def().body).not.toContain(CLINIC_WHATSAPP_URL);
    expect(def().body).not.toContain(ADMIN_TASKS_URL);
  });

  it("ערכי הדוגמה פיקטיביים, לא ריקים, ללא שורה חדשה/טאב/4 רווחים", () => {
    expect(def().examples).toEqual({
      "1": "דנה לוי",
      "2": "050-0000000",
      "3": "טיפול פנים",
      "4": "מעוניינת בתור בשבוע הבא",
    });
    for (const value of Object.values(def().examples)) {
      expect(value.trim()).not.toBe("");
      expect(value).not.toMatch(/[\n\r\t]/);
      expect(value).not.toContain("    ");
    }
  });

  it("הנוסח זהה מילולית לנוסח המאושר בהחלטה 3 ומופיע במסמך", () => {
    expect(def().body).toBe(
      "שלום, התקבלה פנייה חדשה דרך האתר של MAJIDA Beauté Center. שם: {{1}}. טלפון: {{2}}. טיפול מבוקש: {{3}}. הערה: {{4}}. נא ליצור קשר עם הפונה בהקדם. המשך יום נעים.",
    );
    expect(DOC.includes(def().body)).toBe(true);
  });

  it("validateTemplateDefinition מחזיר מערך ריק", () => {
    expect(validateTemplateDefinition(def())).toEqual([]);
  });

  it("נוסח הגיבוי admin_new_lead_v2 אינו בקוד (תיעוד בלבד)", () => {
    expect(getTemplateDefinition("admin_new_lead_v2")).toBeUndefined();
  });
});

describe("template-definitions: קישור המרפאה", () => {
  it("CLINIC_WHATSAPP_URL הוא קישור wa.me של מספר הקליניקה", () => {
    expect(CLINIC_WHATSAPP_URL).toBe("https://wa.me/972507880006");
  });

  it("תבניות UTILITY מכילות את הקישור כטקסט סטטי (לא כמשתנה)", () => {
    for (const name of ["appointment_reminder_24h", "appointment_reminder_3h", "post_treatment_followup"]) {
      const def = getTemplateDefinition(name)!;
      expect(def.body).toContain(CLINIC_WHATSAPP_URL);
      expect(def.variableMap).not.toContain("clinicLink");
    }
  });

  it("ברירת המחדל לקישור השיווק (דוגמה offerLink) היא קישור המרפאה", () => {
    expect(getTemplateDefinition("promo_general")!.examples["3"]).toBe(CLINIC_WHATSAPP_URL);
  });
});

describe("template-definitions: מיפוי משתנים ודוגמאות", () => {
  it("variableMap תואם למספר ה-placeholders ולדוגמאות בכל תבנית", () => {
    for (const def of TEMPLATE_DEFINITIONS) {
      const idx = extractPlaceholderIndexes(def.body);
      expect(idx).toEqual(def.variableMap.map((_, i) => i + 1));
      expect(Object.keys(def.examples).sort()).toEqual(
        def.variableMap.map((_, i) => String(i + 1)).sort(),
      );
    }
  });

  it("המפתחות הסמנטיים לפי סעיף 3 במסמך", () => {
    expect(getTemplateDefinition("appointment_reminder_24h")!.variableMap).toEqual([
      "firstName",
      "treatment",
      "date",
      "time",
      "address",
    ]);
    expect(getTemplateDefinition("appointment_reminder_3h")!.variableMap).toEqual([
      "firstName",
      "treatment",
      "time",
      "address",
    ]);
    expect(getTemplateDefinition("post_treatment_followup")!.variableMap).toEqual([
      "firstName",
      "treatment",
    ]);
    expect(getTemplateDefinition("promo_general")!.variableMap).toEqual([
      "firstName",
      "offerText",
      "offerLink",
    ]);
  });

  it("getTemplateDefinition מחזיר undefined לשם לא מוכר", () => {
    expect(getTemplateDefinition("unknown_template")).toBeUndefined();
  });
});

describe("validateTemplateDefinition: תפיסת שגיאות", () => {
  const base: TemplateDefinition = {
    name: "test_template",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: "שלום {{1}}, תודה {{2}}.",
    variableMap: ["firstName", "treatment"],
    examples: { "1": "דנה", "2": "טיפול" },
    buttons: [],
  };

  it("הגדרת בסיס תקינה ללא בעיות", () => {
    expect(validateTemplateDefinition(base)).toEqual([]);
  });

  it("מספור לא רציף (חסר {{2}}) מסומן", () => {
    const problems = validateTemplateDefinition({ ...base, body: "שלום {{1}}, תודה {{3}}." });
    expect(problems.some((p) => p.includes("{{2}}"))).toBe(true);
  });

  it("חסר ערך דוגמה מסומן", () => {
    const problems = validateTemplateDefinition({ ...base, examples: { "1": "דנה" } });
    expect(problems.length).toBeGreaterThan(0);
  });

  it("ערך דוגמה עם שורה חדשה נפסל (21656 / כלל Meta 4)", () => {
    const problems = validateTemplateDefinition({ ...base, examples: { "1": "דנה\n", "2": "טיפול" } });
    expect(problems.some((p) => p.includes("{{1}}"))).toBe(true);
  });

  it("משתנה בתחילת הגוף נפסל (כלל Meta 1)", () => {
    const problems = validateTemplateDefinition({ ...base, body: "{{1}} שלום {{2}} להתראות." });
    expect(problems.some((p) => p.includes("תחילה") || p.includes("בסופו"))).toBe(true);
  });

  it("quick-reply ללא כפתורים נפסל, וכפתורים עם twilio/text נפסלים", () => {
    expect(
      validateTemplateDefinition({ ...base, twilioType: "twilio/quick-reply", buttons: [] }).length,
    ).toBeGreaterThan(0);
    expect(
      validateTemplateDefinition({
        ...base,
        twilioType: "twilio/text",
        buttons: [{ title: "מאשרת", id: "x" }],
      }).length,
    ).toBeGreaterThan(0);
  });

  it("כותרת כפתור מעל 25 תווים נפסלת", () => {
    const problems = validateTemplateDefinition({
      ...base,
      twilioType: "twilio/quick-reply",
      buttons: [{ title: "א".repeat(26), id: "x" }],
    });
    expect(problems.some((p) => p.includes("25"))).toBe(true);
  });
});
