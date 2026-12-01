/**
 * lib/followups/__tests__/admin-recipient.test.ts
 * Task 15.2 — בדיקות ל-normalizeE164 ול-getAdminWhatsAppRecipient (נמען התזכורת היומית לבעלים).
 *
 * בודק:
 * 1. ADMIN_REMINDER_PHONE תקין גובר על מספר המרפאה.
 * 2. ADMIN_REMINDER_PHONE חסר/ריק/לא תקין → נגזר מ-wa.me/972507880006 = +972507880006.
 * 3. ADMIN_PHONE אינו משפיע על התוצאה (עם ובלי ADMIN_REMINDER_PHONE).
 * 4. פורמטים שונים → אותו E.164.
 * 5. ערך לא תקין גם ב-URL → null.
 *
 * הרצה: `npx vitest run lib/followups/__tests__/admin-recipient.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  normalizeE164,
  getAdminWhatsAppRecipient,
  resolveAdminWhatsAppRecipient,
} from "@/lib/followups/admin-recipient";

const CLINIC_PHONE = "+972507880006";

describe("normalizeE164 — נרמול מספר ל-E.164", () => {
  it.each([
    ["050-788-0006", "+972507880006"],
    ["0507880006", "+972507880006"],
    ["972507880006", "+972507880006"],
    ["+972 50 788 0006", "+972507880006"],
    ["+972 (50) 788-0006", "+972507880006"],
    ["00972507880006", "+972507880006"],
    ["  +972507880006  ", "+972507880006"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeE164(input)).toBe(expected);
  });

  it.each([
    [""],
    ["   "],
    ["abc"],
    ["+972-50-abc-0006"],
    ["+12"],
    ["050788"],
    ["05078800061234"],
    ["+0123456789"],
    ["0"],
    ["00"],
    [null],
    [undefined],
  ])("ערך לא תקין %p → null", (input) => {
    expect(normalizeE164(input as string | null | undefined)).toBeNull();
  });
});

describe("getAdminWhatsAppRecipient — פתרון נמען", () => {
  const originalReminder = process.env.ADMIN_REMINDER_PHONE;
  const originalAdmin = process.env.ADMIN_PHONE;

  beforeEach(() => {
    delete process.env.ADMIN_REMINDER_PHONE;
    delete process.env.ADMIN_PHONE;
  });

  afterEach(() => {
    if (originalReminder === undefined) delete process.env.ADMIN_REMINDER_PHONE;
    else process.env.ADMIN_REMINDER_PHONE = originalReminder;
    if (originalAdmin === undefined) delete process.env.ADMIN_PHONE;
    else process.env.ADMIN_PHONE = originalAdmin;
    vi.restoreAllMocks();
  });

  it("ללא ADMIN_REMINDER_PHONE → נגזר ממספר המרפאה (wa.me/972507880006)", () => {
    expect(getAdminWhatsAppRecipient()).toBe(CLINIC_PHONE);
  });

  it("ADMIN_REMINDER_PHONE ריק → נגזר ממספר המרפאה", () => {
    process.env.ADMIN_REMINDER_PHONE = "";
    expect(getAdminWhatsAppRecipient()).toBe(CLINIC_PHONE);
  });

  it("ADMIN_REMINDER_PHONE עם רווחים בלבד → נגזר ממספר המרפאה", () => {
    process.env.ADMIN_REMINDER_PHONE = "   ";
    expect(getAdminWhatsAppRecipient()).toBe(CLINIC_PHONE);
  });

  it("ADMIN_REMINDER_PHONE לא תקין → נגזר ממספר המרפאה", () => {
    process.env.ADMIN_REMINDER_PHONE = "not-a-phone";
    expect(getAdminWhatsAppRecipient()).toBe(CLINIC_PHONE);
  });

  it("ADMIN_REMINDER_PHONE תקין גובר על מספר המרפאה", () => {
    process.env.ADMIN_REMINDER_PHONE = "+972 54 123 4567";
    expect(getAdminWhatsAppRecipient()).toBe("+972541234567");
  });

  it("ADMIN_REMINDER_PHONE בפורמט מקומי מנורמל ל-E.164", () => {
    process.env.ADMIN_REMINDER_PHONE = "054-123-4567";
    expect(getAdminWhatsAppRecipient()).toBe("+972541234567");
  });

  it("ADMIN_PHONE מוגדר (ערך שונה) ואינו משפיע — ללא ADMIN_REMINDER_PHONE", () => {
    process.env.ADMIN_PHONE = "+972529999999";
    expect(getAdminWhatsAppRecipient()).toBe(CLINIC_PHONE);
  });

  it("ADMIN_PHONE מוגדר (ערך שונה) ואינו משפיע — עם ADMIN_REMINDER_PHONE", () => {
    process.env.ADMIN_PHONE = "+972529999999";
    process.env.ADMIN_REMINDER_PHONE = "+972541234567";
    expect(getAdminWhatsAppRecipient()).toBe("+972541234567");
  });

  it("נקרא בזמן ריצה — שינוי env בין קריאות משתקף", () => {
    expect(getAdminWhatsAppRecipient()).toBe(CLINIC_PHONE);
    process.env.ADMIN_REMINDER_PHONE = "+972541234567";
    expect(getAdminWhatsAppRecipient()).toBe("+972541234567");
  });
});

describe("resolveAdminWhatsAppRecipient — ענפי ההחלטה (ערכים מוזרקים)", () => {
  it("override תקין גובר", () => {
    expect(
      resolveAdminWhatsAppRecipient("050-123-4567", "https://wa.me/972507880006"),
    ).toBe("+972501234567");
  });

  it("override לא תקין → נגזר מה-URL", () => {
    expect(resolveAdminWhatsAppRecipient("zzz", "https://wa.me/972507880006")).toBe(
      CLINIC_PHONE,
    );
  });

  it("override חסר וה-URL לא תקין (ללא מספר) → null", () => {
    expect(resolveAdminWhatsAppRecipient(undefined, "https://wa.me/")).toBeNull();
  });

  it("override חסר וה-URL לא קישור תקין → null", () => {
    expect(resolveAdminWhatsAppRecipient(null, "not a url")).toBeNull();
  });

  it("override לא תקין וה-URL לא תקין → null", () => {
    expect(resolveAdminWhatsAppRecipient("bad", "https://wa.me/abc")).toBeNull();
  });

  it("URL עם מספר בפורמט מקומי נגזר נכון", () => {
    expect(resolveAdminWhatsAppRecipient(undefined, "https://wa.me/0507880006")).toBe(
      CLINIC_PHONE,
    );
  });
});
