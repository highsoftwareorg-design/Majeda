import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  hashLeadPhone,
  hasReachedDailyCap,
  isWithinDedupeWindow,
  isTransientSendFailure,
  LEAD_NOTIFY_DAILY_CAP,
  LEAD_DEDUPE_WINDOW_MINUTES,
  LEAD_SEND_MAX_ATTEMPTS,
  LEAD_SEND_BACKOFF_MS,
  LEAD_SEND_TOTAL_BUDGET_MS,
  ADMIN_NEW_LEAD_TEMPLATE_NAME,
  ADMIN_NEW_LEAD_SOURCE_TYPE,
} from "../lead-notify-policy";

// נתונים פיקטיביים וסוד בדיקה בלבד.
const PHONE = "050-0000000";
const SECRET = "test-secret-not-real-1";

describe("hashLeadPhone", () => {
  it("דטרמיניסטי עם אותו סוד", () => {
    expect(hashLeadPhone(PHONE, SECRET)).toBe(hashLeadPhone(PHONE, SECRET));
  });

  it("שונה עם סוד אחר", () => {
    expect(hashLeadPhone(PHONE, SECRET)).not.toBe(
      hashLeadPhone(PHONE, "test-secret-not-real-2")
    );
  });

  it("32 תווים הקסדצימליים", () => {
    expect(hashLeadPhone(PHONE, SECRET)).toMatch(/^[0-9a-f]{32}$/);
  });

  it("הפלט אינו מכיל את הטלפון", () => {
    const out = hashLeadPhone(PHONE, SECRET);
    expect(out).not.toContain("0000000");
    expect(out).not.toContain("050");
  });

  it("נרמול: פורמטים שונים של אותו מספר נותנים אותו hash", () => {
    const a = hashLeadPhone("050-0000000", SECRET);
    expect(hashLeadPhone("0500000000", SECRET)).toBe(a);
    expect(hashLeadPhone("  050 000 0000 ", SECRET)).toBe(a);
    expect(hashLeadPhone("+972500000000", SECRET)).toBe(a);
  });

  it("מספרים שונים נותנים hash שונה", () => {
    expect(hashLeadPhone("0500000000", SECRET)).not.toBe(
      hashLeadPhone("0500000001", SECRET)
    );
  });

  it.each(["", "   ", "\t\n"])("זורק בסוד ריק (%j)", (secret) => {
    expect(() => hashLeadPhone(PHONE, secret)).toThrow(/secret is required/);
  });

  it("זורק כשהסוד אינו מחרוזת", () => {
    expect(() =>
      hashLeadPhone(PHONE, undefined as unknown as string)
    ).toThrow();
  });
});

describe("hasReachedDailyCap", () => {
  it("הקבוע הוא 20", () => {
    expect(LEAD_NOTIFY_DAILY_CAP).toBe(20);
  });

  it("מתחת לתקרה: false", () => {
    expect(hasReachedDailyCap(0)).toBe(false);
    expect(hasReachedDailyCap(LEAD_NOTIFY_DAILY_CAP - 1)).toBe(false);
  });

  it("בתקרה ומעליה: true", () => {
    expect(hasReachedDailyCap(LEAD_NOTIFY_DAILY_CAP)).toBe(true);
    expect(hasReachedDailyCap(LEAD_NOTIFY_DAILY_CAP + 5)).toBe(true);
  });

  it("NaN / אינסוף: fail closed", () => {
    expect(hasReachedDailyCap(Number.NaN)).toBe(true);
    expect(hasReachedDailyCap(Number.POSITIVE_INFINITY)).toBe(true);
  });
});

describe("isWithinDedupeWindow", () => {
  const now = new Date("2026-12-04T10:00:00.000Z");
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

  it("החלון הוא 30 דקות", () => {
    expect(LEAD_DEDUPE_WINDOW_MINUTES).toBe(30);
  });

  it("חסר: לא בחלון", () => {
    expect(isWithinDedupeWindow(now, null)).toBe(false);
    expect(isWithinDedupeWindow(now, undefined)).toBe(false);
  });

  it("לפני 29 דקות: בחלון", () => {
    expect(isWithinDedupeWindow(now, minutesAgo(29))).toBe(true);
  });

  it("בדיוק 30 דקות: מחוץ לחלון", () => {
    expect(isWithinDedupeWindow(now, minutesAgo(30))).toBe(false);
  });

  it("לפני 31 דקות: מחוץ לחלון", () => {
    expect(isWithinDedupeWindow(now, minutesAgo(31))).toBe(false);
  });

  it("עתיד (פער שעון): בחלון", () => {
    expect(isWithinDedupeWindow(now, minutesAgo(-5))).toBe(true);
  });

  it("תאריך לא תקין: לא בחלון", () => {
    expect(isWithinDedupeWindow(now, new Date("invalid"))).toBe(false);
  });
});

describe("isTransientSendFailure", () => {
  it.each([
    "no_approved_template",
    "invalid_template_values",
    "missing_clinic_address",
    "no_recipient",
  ])("%s אינו חולף", (code) => {
    expect(isTransientSendFailure(code)).toBe(false);
  });

  it.each(["send_error", "21211", "timeout", "", "unknown"])(
    "%j חולף",
    (code) => {
      expect(isTransientSendFailure(code)).toBe(true);
    }
  );

  it("הקודים הליטרליים תואמים את send-with-template.ts (קריאת מקור, ללא ייבוא)", () => {
    const source = readFileSync(
      join(process.cwd(), "lib", "whatsapp", "send-with-template.ts"),
      "utf8"
    );
    const read = (name: string) => {
      const m = source.match(
        new RegExp(`export const ${name}\\s*=\\s*"([^"]+)"`)
      );
      expect(m, `${name} לא נמצא ב-send-with-template.ts`).not.toBeNull();
      return m![1];
    };
    for (const name of [
      "NO_APPROVED_TEMPLATE_CODE",
      "INVALID_TEMPLATE_VALUES_CODE",
      "MISSING_CLINIC_ADDRESS_CODE",
    ]) {
      expect(isTransientSendFailure(read(name))).toBe(false);
    }
  });
});

describe("קבועי מדיניות", () => {
  it("שמות קבועים", () => {
    expect(ADMIN_NEW_LEAD_TEMPLATE_NAME).toBe("admin_new_lead");
    expect(ADMIN_NEW_LEAD_SOURCE_TYPE).toBe("admin_new_lead");
  });

  it("3 ניסיונות והשהיות 500/1500", () => {
    expect(LEAD_SEND_MAX_ATTEMPTS).toBe(3);
    expect(LEAD_SEND_BACKOFF_MS).toEqual([500, 1500]);
    expect(LEAD_SEND_BACKOFF_MS.length).toBe(LEAD_SEND_MAX_ATTEMPTS - 1);
  });

  /**
   * תקציב הזמן הכולל הוא 6000 ולא 8000 שבתכנון: אין maxDuration במאגר, ולכן
   * מגבלת הפונקציה ב-Vercel עלולה להיות 10 שניות (Hobby, לא Fluid). 8 שניות
   * בתוספת startup ו-DB קרובות מדי למגבלה. הבדיקה גם מוודאת שההשהיות לבדן
   * נכנסות בתקציב.
   */
  it("תקציב הזמן הכולל הוא 6000 ונשאר מתחת ל-10 שניות", () => {
    expect(LEAD_SEND_TOTAL_BUDGET_MS).toBe(6000);
    expect(LEAD_SEND_TOTAL_BUDGET_MS).toBeLessThan(10_000);
    const backoffTotal = LEAD_SEND_BACKOFF_MS.reduce((a, b) => a + b, 0);
    expect(backoffTotal).toBeLessThan(LEAD_SEND_TOTAL_BUDGET_MS);
  });
});
