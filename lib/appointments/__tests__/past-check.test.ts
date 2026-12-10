/**
 * בדיקות לעזר הטהור isAppointmentInPast ו-PAST_APPOINTMENT_GRACE_MS (משימה 24.3).
 *
 * הרצה: `npx vitest run --reporter=verbose lib/appointments/__tests__/past-check.test.ts`
 */

import { describe, it, expect } from "vitest";
import {
  isAppointmentInPast,
  PAST_APPOINTMENT_GRACE_MS,
  PAST_APPOINTMENT_MESSAGE,
} from "@/lib/appointments/past-check";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const SECOND_MS = 1000;

describe("PAST_APPOINTMENT_GRACE_MS", () => {
  it("ברירת מחדל 0 (החלטת הבעלים, OQ-24.2)", () => {
    expect(PAST_APPOINTMENT_GRACE_MS).toBe(0);
  });

  it("הנוסח בעברית המשותף לשרת ולממשק", () => {
    expect(PAST_APPOINTMENT_MESSAGE).toBe("לא ניתן לקבוע תור בתאריך או בשעה שכבר עברו");
  });
});

describe("isAppointmentInPast — גבולות עם grace ברירת מחדל (0)", () => {
  it("תור שמתחיל בדיוק עכשיו אינו בעבר", () => {
    expect(isAppointmentInPast(new Date(NOW), NOW)).toBe(false);
  });

  it("תור שמתחיל שנייה לפני עכשיו הוא בעבר", () => {
    expect(isAppointmentInPast(new Date(NOW.getTime() - SECOND_MS), NOW)).toBe(true);
  });

  it("תור שמתחיל שנייה אחרי עכשיו אינו בעבר", () => {
    expect(isAppointmentInPast(new Date(NOW.getTime() + SECOND_MS), NOW)).toBe(false);
  });

  it("תור שמתחיל במילישנייה לפני עכשיו הוא בעבר", () => {
    expect(isAppointmentInPast(new Date(NOW.getTime() - 1), NOW)).toBe(true);
  });

  it("תור ביום קודם הוא בעבר", () => {
    expect(isAppointmentInPast(new Date("2026-12-03T10:00:00.000Z"), NOW)).toBe(true);
  });
});

describe("isAppointmentInPast — עם grace מפורש", () => {
  const GRACE = 15 * 60 * SECOND_MS; // 15 דקות

  it("תור שהתחיל לפני פחות מה-grace עדיין אינו בעבר", () => {
    expect(isAppointmentInPast(new Date(NOW.getTime() - 5 * 60 * SECOND_MS), NOW, GRACE)).toBe(false);
  });

  it("תור שהתחיל בדיוק grace לפני עכשיו אינו בעבר (גבול לא כולל)", () => {
    expect(isAppointmentInPast(new Date(NOW.getTime() - GRACE), NOW, GRACE)).toBe(false);
  });

  it("תור שהתחיל מעבר ל-grace הוא בעבר", () => {
    expect(isAppointmentInPast(new Date(NOW.getTime() - GRACE - 1), NOW, GRACE)).toBe(true);
  });
});

describe("isAppointmentInPast — אזורי זמן", () => {
  it("ההשוואה לפי הזמן המוחלט (ללא תלות ב-TZ של המכונה)", () => {
    // 2026-12-04T12:00 בישראל (UTC+2) = 10:00Z — אותו רגע ממש של NOW
    const sameInstant = new Date("2026-12-04T12:00:00+02:00");
    expect(isAppointmentInPast(sameInstant, NOW)).toBe(false);
  });
});
