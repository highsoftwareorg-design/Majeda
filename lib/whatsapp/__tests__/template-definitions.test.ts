/**
 * lib/whatsapp/__tests__/template-definitions.test.ts
 * Task 14.3 — בדיקות ל-template-definitions.ts (מקור אמת יחיד לנוסחים).
 *
 * בודק:
 *  1. ארבע התבניות מוגדרות, שמות ייחודיים, שפה he
 *  2. כל גוף מופיע במילולו ב-docs/whatsapp-templates.md (התאמה מלאה לנוסח)
 *  3. כל הגדרה עוברת validateTemplateDefinition ללא בעיות
 *  4. כפתורים רק בתבנית 24h ובתבנית השיווק; ל-3h אין כפתורים
 *  5. validateTemplateDefinition תופס מספור לא רציף / חוסר דוגמה
 *
 * אין רשת ואין DB.
 */

import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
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

describe("template-definitions: ארבעה נוסחים מאושרים", () => {
  it("מוגדרות בדיוק ארבע תבניות בשמות הצפויים", () => {
    expect(TEMPLATE_DEFINITIONS.map((d) => d.name)).toEqual([
      "appointment_reminder_24h",
      "appointment_reminder_3h",
      "post_treatment_followup",
      "promo_general",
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
