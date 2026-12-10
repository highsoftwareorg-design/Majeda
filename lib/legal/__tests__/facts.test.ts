import { describe, it, expect } from "vitest";
import {
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_RETENTION_TEXT,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_BUSINESS_NAME,
  LEGAL_BUSINESS_ID,
  LEGAL_ADDRESS,
  LEGAL_JURISDICTION_CITY,
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_CANCELLATION_FREE_HOURS,
  LEGAL_CANCELLATION_FEE_ILS,
} from "../facts";

/** משימה 22.11 — בדיקת יחידה קצרה לקבועי העובדות המשפטיות. */
describe("lib/legal/facts (task 22.11)", () => {
  it("phone formats are valid and consistent", () => {
    expect(LEGAL_CONTACT_PHONE_TEL).toMatch(/^0\d{9}$/);
    expect(LEGAL_CONTACT_PHONE_DISPLAY).toBe("050-788-0006");
    expect(LEGAL_CONTACT_PHONE_DISPLAY.replace(/-/g, "")).toBe(LEGAL_CONTACT_PHONE_TEL);
  });

  it("effective date is DD/MM/YYYY", () => {
    expect(LEGAL_EFFECTIVE_DATE).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it("retention text is exactly the approved wording", () => {
    expect(LEGAL_RETENTION_TEXT).toBe(
      "המידע נשמר עד בקשתך למחיקה. ייתכן שעותקים מוגבלים יישארו זמנית בגיבויים.",
    );
  });

  it("retention text does not claim encryption, anonymisation, auto-deletion or PDF removal", () => {
    expect(LEGAL_RETENTION_TEXT).not.toMatch(/מוצפן|אנונימ|אוטומטי|PDF/);
  });

  it("owner-supplied values match the approved data", () => {
    expect(LEGAL_CONTACT_NAME).toBe("מג'ידה");
    expect(LEGAL_BUSINESS_NAME).toBe("תאג' אלערוס");
    expect(LEGAL_BUSINESS_ID).toBe("031718554");
    expect(LEGAL_ADDRESS).toBe("אלופאא 2, אום אל-פחם");
    expect(LEGAL_JURISDICTION_CITY).toBe("אום אל-פחם");
    expect(LEGAL_ACCESS_PHYSICAL_TEXT).toBe("הגישה לקליניקה היא באמצעות מדרגות");
    expect(LEGAL_CANCELLATION_FREE_HOURS).toBe(24);
    expect(LEGAL_CANCELLATION_FEE_ILS).toBe(100);
  });

  it("access text makes no claim about lift, ramp or parking", () => {
    expect(LEGAL_ACCESS_PHYSICAL_TEXT).not.toMatch(/מעלית|רמפה|חניה/);
  });
});
