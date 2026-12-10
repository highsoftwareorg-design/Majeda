/**
 * בדיקות ל-getMessageKindLabel (task 24.4) — טבלאי.
 *
 * הרצה: `npx vitest run lib/messages/__tests__/labels.test.ts`
 */

import { describe, it, expect } from "vitest";
import { getMessageKindLabel } from "@/lib/messages/labels";

describe("getMessageKindLabel — טבלת תבניות", () => {
  const cases: Array<[string, string]> = [
    ["appointment_confirmation", "אישור תור"],
    ["appointment_reminder_24h", "תזכורת 24 שעות"],
    ["appointment_reminder_3h", "תזכורת 3 שעות"],
    ["post_treatment_followup", "מעקב אחרי טיפול"],
    ["consent_signing_link", "קישור לחתימה על טופס"],
    ["promo_general", "קמפיין"],
  ];

  it.each(cases)("templateId %s → %s", (templateId, expected) => {
    expect(getMessageKindLabel({ templateId, sourceType: "appointment" })).toBe(expected);
  });
});

describe("getMessageKindLabel — fallback לפי sourceType", () => {
  it.each([
    [null, "follow_up", "מעקב אחרי טיפול"],
    [null, "campaign", "קמפיין"],
    [undefined, "follow_up", "מעקב אחרי טיפול"],
  ])("templateId=%s, sourceType=%s → %s", (templateId, sourceType, expected) => {
    expect(getMessageKindLabel({ templateId, sourceType })).toBe(expected);
  });
});

describe("getMessageKindLabel — ערכים לא מוכרים", () => {
  it.each([
    [null, null, "הודעה"],
    [undefined, undefined, "הודעה"],
    ["", "", "הודעה"],
    ["some_unknown_template", "appointment", "הודעה"],
    ["some_unknown_template", "unknown_source", "הודעה"],
    [null, "consent", "הודעה"],
    ["__proto__", null, "הודעה"],
    ["constructor", "toString", "הודעה"],
  ])("templateId=%s, sourceType=%s → %s", (templateId, sourceType, expected) => {
    expect(getMessageKindLabel({ templateId, sourceType })).toBe(expected);
  });

  it("לא מחזיר מזהה תבנית גולמי לעולם", () => {
    const raw = "appointment_reminder_24h_raw_unknown";
    expect(getMessageKindLabel({ templateId: raw, sourceType: null })).not.toContain(raw);
    expect(getMessageKindLabel({ templateId: raw, sourceType: null })).toBe("הודעה");
  });

  it("תבנית מוכרת גוברת על sourceType", () => {
    expect(
      getMessageKindLabel({ templateId: "appointment_reminder_3h", sourceType: "campaign" })
    ).toBe("תזכורת 3 שעות");
  });
});
