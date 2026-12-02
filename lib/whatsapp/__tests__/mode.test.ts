/**
 * lib/whatsapp/__tests__/mode.test.ts
 * Task 17.8 (D5) — בדיקות לעזר isRealMode (lib/whatsapp/mode.ts).
 *
 * טהור: קורא רק את process.env (בזמן ריצה). אין DB, אין רשת, אין Twilio.
 *  1. WHATSAPP_MODE=real → true
 *  2. לא מוגדר / mock / ערך אחר / "REAL" / ריק → false (מצב mock)
 *  3. נקרא בזמן ריצה (שינוי ב-env בין קריאות נלקח בחשבון)
 */

import { vi, describe, it, expect, afterEach } from "vitest";
import { isRealMode } from "@/lib/whatsapp/mode";

describe("isRealMode (17.8)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("WHATSAPP_MODE=real → true", () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    expect(isRealMode()).toBe(true);
  });

  it("לא מוגדר → false (mock)", () => {
    vi.stubEnv("WHATSAPP_MODE", undefined as unknown as string);
    expect(isRealMode()).toBe(false);
  });

  it.each(["mock", "", "REAL", " real", "real ", "production", "true"])(
    "WHATSAPP_MODE=%j → false (רק הערך המדויק real מפעיל שליחה אמיתית)",
    (value) => {
      vi.stubEnv("WHATSAPP_MODE", value);
      expect(isRealMode()).toBe(false);
    },
  );

  it("נקרא בזמן ריצה: מעבר mock → real → mock נלקח בחשבון", () => {
    vi.stubEnv("WHATSAPP_MODE", "mock");
    expect(isRealMode()).toBe(false);
    vi.stubEnv("WHATSAPP_MODE", "real");
    expect(isRealMode()).toBe(true);
    vi.stubEnv("WHATSAPP_MODE", "mock");
    expect(isRealMode()).toBe(false);
  });
});
