/**
 * lib/whatsapp/__tests__/inbound-text.test.ts
 * Task 17.3 (ב) — בדיקות לנרמול טקסט נכנס ורשימות ההתאמה (confirm / change / opt-out).
 *
 * פונקציות טהורות — ללא מוקים, ללא DB ורשת.
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/inbound-text.test.ts`
 */

import { describe, it, expect } from "vitest";
import {
  normalizeInboundText,
  isConfirmText,
  isChangeRequestText,
  isOptOutText,
} from "@/lib/whatsapp/inbound-text";

describe("normalizeInboundText", () => {
  it.each([
    ["STOP!", "stop"],
    [" הסר. ", "הסר"],
    ["הסר אותי!", "הסר אותי"],
    ["מאשר/ת", "מאשרת"],
    ["מאשרת!!!", "מאשרת"],
    ["  צריכה    לשנות  ", "צריכה לשנות"],
    ["צריך/ה לשנות?", "צריךה לשנות"],
    ["\tהסרה\n", "הסרה"],
    ["״כן״", "כן"],
    ["׳כן׳", "כן"],
    ["Confirmed.", "confirmed"],
  ])("'%s' → '%s'", (input, expected) => {
    expect(normalizeInboundText(input)).toBe(expected);
  });

  it("מחזיר מחרוזת ריקה לקלט של רק פיסוק/רווחים", () => {
    expect(normalizeInboundText(" ... !!! ")).toBe("");
  });
});

describe("isConfirmText (אישור תור)", () => {
  it.each([["מאשרת"], ["מאשר"], ["מאשר/ת"], ["מאשרת!"], [" מאשרת. "], ["כן"], ["Confirmed"], ["כן!"]])(
    "'%s' → אישור",
    (text) => {
      expect(isConfirmText(text)).toBe(true);
    }
  );

  it.each([["מאשרת את התור שלי"], ["לא"], ["כן, אבל אפשר לשנות?"], [""]])(
    "'%s' → לא אישור (התאמה מלאה)",
    (text) => {
      expect(isConfirmText(text)).toBe(false);
    }
  );
});

describe("isChangeRequestText (בקשת שינוי)", () => {
  it.each([["צריכה לשנות"], ["צריך לשנות"], ["צריך/ה לשנות"], ["שינוי"], ["שינוי!"]])(
    "'%s' → בקשת שינוי",
    (text) => {
      expect(isChangeRequestText(text)).toBe(true);
    }
  );

  it("'צריך/ה לשנות?' (עם לוכסן וסימן שאלה) → בקשת שינוי, כי גם הרשימה מנורמלת באותה דרך", () => {
    expect(isChangeRequestText("צריך/ה לשנות?")).toBe(true);
  });

  it.each([["אני צריכה לשנות את השעה"], ["שינויים"]])("'%s' → לא בקשת שינוי", (text) => {
    expect(isChangeRequestText(text)).toBe(false);
  });
});

describe("isOptOutText (הסרה מרשימת תפוצה)", () => {
  it.each([
    ["stop"],
    ["STOP"],
    ["STOP!"],
    [" הסר. "],
    ["הסר"],
    ["הסרה"],
    ["הסירי"],
    ["הסר אותי"],
    ["הסר אותי!"],
  ])("'%s' → הסרה", (text) => {
    expect(isOptOutText(text)).toBe(true);
  });

  it.each([
    ["אל תסירו אותי מהרשימה בבקשה"],
    ["הסר את הטלפון מהמכשיר"],
    ["stop by tomorrow"],
    ["הסרת"],
    ["מאשרת"],
    [""],
  ])("'%s' → לא הסרה (התאמה מלאה, לא includes)", (text) => {
    expect(isOptOutText(text)).toBe(false);
  });
});
