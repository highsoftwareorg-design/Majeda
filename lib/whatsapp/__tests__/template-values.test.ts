/**
 * lib/whatsapp/__tests__/template-values.test.ts
 * Task 14.3 (תיקוני בעלים 2026-11-21) — בדיקות ל-template-values.ts (עזרים טהורים).
 *
 * בודק:
 *  1. formatReminderDate: שם יום בלי "יום " + dd/MM, אזור Asia/Jerusalem (כולל גבול חצות)
 *  2. formatReminderTime: HH:mm בשעון 24 שעות, אזור Asia/Jerusalem
 *  3. stripLeadingTreatmentWord: מסיר "טיפול " מההתחלה בלבד, בלי "טיפול טיפול"
 *  4. clientNameOrFallback: שם חסר/ריק → "לקוחה יקרה", אחרת שם מנורמל
 *
 * אין רשת ואין DB. התאריכים נבחרו כך שאזור הזמן בישראל (UTC+2 בנובמבר) ידוע.
 */

import { describe, it, expect } from "vitest";
import {
  CLIENT_NAME_FALLBACK,
  clientNameOrFallback,
  formatReminderDate,
  formatReminderTime,
  stripLeadingTreatmentWord,
} from "@/lib/whatsapp/template-values";

describe("formatReminderDate", () => {
  it("מחזיר שם יום בלי הקידומת 'יום ' ו-dd/MM", () => {
    // 2026-11-25 הוא יום רביעי
    expect(formatReminderDate(new Date("2026-11-25T08:00:00Z"))).toBe("רביעי 25/11");
  });

  it("יום שלישי (לדוגמה 24/11/2026)", () => {
    expect(formatReminderDate(new Date("2026-11-24T08:00:00Z"))).toBe("שלישי 24/11");
  });

  it("אף פעם לא מכיל 'יום' בתחילת הערך", () => {
    const value = formatReminderDate(new Date("2026-11-22T10:00:00Z"));
    expect(value.startsWith("יום")).toBe(false);
    expect(value).not.toMatch(/יום/);
  });

  it("אזור Asia/Jerusalem: 23:30 UTC ב-24/11 הוא כבר 25/11 בישראל (רביעי)", () => {
    expect(formatReminderDate(new Date("2026-11-24T23:30:00Z"))).toBe("רביעי 25/11");
  });

  it("פורמט: רווח יחיד בין שם היום לתאריך, ללא רווחים בקצוות", () => {
    expect(formatReminderDate(new Date("2026-11-25T08:00:00Z"))).toMatch(/^\S+ \d{2}\/\d{2}$/);
  });
});

describe("formatReminderTime", () => {
  it("HH:mm בשעון 24 שעות באזור ישראל (08:00 UTC = 10:00)", () => {
    expect(formatReminderTime(new Date("2026-11-25T08:00:00Z"))).toBe("10:00");
  });

  it("שעה עם ספרה בודדת מקבלת אפס מוביל", () => {
    expect(formatReminderTime(new Date("2026-11-25T06:05:00Z"))).toBe("08:05");
  });

  it("חצות בישראל מוצג כ-00:xx (לא 24:xx)", () => {
    expect(formatReminderTime(new Date("2026-11-24T22:30:00Z"))).toBe("00:30");
  });
});

describe("stripLeadingTreatmentWord", () => {
  it("מסיר 'טיפול ' מההתחלה: 'טיפול פנים' → 'פנים'", () => {
    expect(stripLeadingTreatmentWord("טיפול פנים")).toBe("פנים");
  });

  it("שם שלא מתחיל ב'טיפול ' נשאר כמות שהוא", () => {
    expect(stripLeadingTreatmentWord("הסרת שיער בלייזר")).toBe("הסרת שיער בלייזר");
    expect(stripLeadingTreatmentWord("פילינג כימי")).toBe("פילינג כימי");
  });

  it("מסיר רק מילה אחת מההתחלה (לא מהאמצע)", () => {
    expect(stripLeadingTreatmentWord("פילינג טיפול עמוק")).toBe("פילינג טיפול עמוק");
  });

  it("'טיפול' לבד נשאר (אין מה להסיר)", () => {
    expect(stripLeadingTreatmentWord("טיפול")).toBe("טיפול");
  });

  it("מנרמל רווחים לפני ההסרה", () => {
    expect(stripLeadingTreatmentWord("  טיפול   פנים ")).toBe("פנים");
  });

  it("ערך שאחרי ההסרה לא מתחיל ב'טיפול' בתוספת 'טיפול' — לא מייצר 'לטיפול טיפול'", () => {
    const rendered = `לטיפול ${stripLeadingTreatmentWord("טיפול פנים")}`;
    expect(rendered).toBe("לטיפול פנים");
    expect(rendered).not.toContain("טיפול טיפול");
  });
});

describe("clientNameOrFallback", () => {
  it("מחזיר את השם כשהוא קיים", () => {
    expect(clientNameOrFallback("דנה")).toBe("דנה");
  });

  it("מנקה רווחים בקצוות ובאמצע", () => {
    expect(clientNameOrFallback("  שרה   כהן ")).toBe("שרה כהן");
  });

  it("שם חסר (null/undefined) → 'לקוחה יקרה'", () => {
    expect(clientNameOrFallback(null)).toBe(CLIENT_NAME_FALLBACK);
    expect(clientNameOrFallback(undefined)).toBe(CLIENT_NAME_FALLBACK);
  });

  it("שם ריק או רווחים בלבד → 'לקוחה יקרה' (לעולם לא מחרוזת ריקה)", () => {
    expect(clientNameOrFallback("")).toBe("לקוחה יקרה");
    expect(clientNameOrFallback("   ")).toBe("לקוחה יקרה");
    expect(clientNameOrFallback("\t\n")).toBe("לקוחה יקרה");
  });
});
