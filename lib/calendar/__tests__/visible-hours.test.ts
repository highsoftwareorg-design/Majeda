/**
 * בדיקות ל-lib/calendar/visible-hours.ts — משימה 24.11.
 *
 * כל המועדים נכתבים עם היסט מפורש (+02:00 בחורף, +03:00 בקיץ), כך שהבדיקות
 * עוברות באותו אופן ב-TZ=UTC וב-Asia/Jerusalem (ראו הרצה כפולה ב-PLAN.md 24.11).
 */

import { describe, it, expect } from "vitest";
import {
  getVisibleHourRange,
  getZonedDayMinutes,
  ISRAEL_TZ,
  type TimedItem,
} from "../visible-hours";

const OPEN = 8;
const CLOSE = 21;

/** תור בודד בשעון ישראל (חורף: +02:00) */
function apt(startIso: string, endIso: string): TimedItem {
  return { startTime: startIso, endTime: endIso };
}

describe("getVisibleHourRange — טבלת מקרים (שעון ישראל)", () => {
  it("תור שמתחיל ב-06:30 → התחלה 6, סיום נשאר 21", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T06:30:00+02:00", "2026-11-02T07:30:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 6, endHour: 21 });
  });

  it("תור שמסתיים ב-22:15 → סיום 23", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T21:15:00+02:00", "2026-11-02T22:15:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 23 });
  });

  it("תורים בתוך הטווח הבסיסי → ללא שינוי", () => {
    expect(
      getVisibleHourRange(
        [
          apt("2026-11-02T09:00:00+02:00", "2026-11-02T10:00:00+02:00"),
          apt("2026-11-02T18:00:00+02:00", "2026-11-02T19:30:00+02:00"),
        ],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 21 });
  });

  it("סיום בדיוק ב-21:00 → נשאר 21 (בלי הרחבה)", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T20:00:00+02:00", "2026-11-02T21:00:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 21 });
  });

  it("סיום בדיוק ב-22:00 → 22 (בלי אחוריים של שנייה)", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T21:00:00+02:00", "2026-11-02T22:00:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 22 });
  });

  it("סיום ב-22:01 → 23 (דקה אחת מעבר לשעה שלמה)", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T21:00:00+02:00", "2026-11-02T22:01:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 23 });
  });

  it("תור שחוצה חצות (23:30 → 00:30 למחרת) מקוצץ ל-24", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T23:30:00+02:00", "2026-11-03T00:30:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 24 });
  });

  it("תור מוקדם מאוד (00:30) → התחלה 0", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T00:30:00+02:00", "2026-11-02T01:00:00+02:00")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 0, endHour: 21 });
  });

  it("רשימה ריקה → הטווח המקורי", () => {
    expect(getVisibleHourRange([], OPEN, CLOSE)).toEqual({ startHour: 8, endHour: 21 });
  });

  it("פריטים לא תקינים בלבד (תאריך שגוי / סיום לפני התחלה) → הטווח המקורי", () => {
    expect(
      getVisibleHourRange(
        [
          apt("not-a-date", "2026-11-02T10:00:00+02:00"),
          apt("2026-11-02T06:00:00+02:00", "2026-11-02T05:00:00+02:00"),
          apt("2026-11-02T06:00:00+02:00", "2026-11-02T06:00:00+02:00"),
        ],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 21 });
  });

  it("פריט לא תקין מתעלמים ממנו, ופריט תקין עדיין מרחיב", () => {
    expect(
      getVisibleHourRange(
        [
          apt("garbage", "garbage"),
          apt("2026-11-02T06:30:00+02:00", "2026-11-02T07:00:00+02:00"),
        ],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 6, endHour: 21 });
  });

  it("openHour/closeHour מותאמים אישית נשמרים כבסיס", () => {
    expect(getVisibleHourRange([], 9, 18)).toEqual({ startHour: 9, endHour: 18 });
  });

  it("openHour/closeHour מותאמים + תורים מחוצה להם → מרחיבים מהבסיס", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T07:00:00+02:00", "2026-11-02T19:30:00+02:00")],
        9,
        18
      )
    ).toEqual({ startHour: 7, endHour: 20 });
  });

  it("Date כקלט (במקום מחרוזת) נתמך", () => {
    expect(
      getVisibleHourRange(
        [{ startTime: new Date("2026-11-02T04:30:00Z"), endTime: new Date("2026-11-02T05:00:00Z") }],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 6, endHour: 21 });
  });
});

describe("getVisibleHourRange — המרת אזור זמן", () => {
  it("ברירת המחדל היא Asia/Jerusalem: 04:30Z בחורף = 06:30 בישראל → התחלה 6", () => {
    expect(ISRAEL_TZ).toBe("Asia/Jerusalem");
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T04:30:00Z", "2026-11-02T05:30:00Z")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 6, endHour: 21 });
  });

  it("שעון קיץ (IDT, +03:00): 03:30Z = 06:30 בישראל → התחלה 6", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-07-01T03:30:00Z", "2026-07-01T04:30:00Z")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 6, endHour: 21 });
  });

  it("מעבר DST (יום השינוי באוקטובר 2026): התורים נמדדים לפי השעון המקומי של ישראל באותו יום", () => {
    // 2026-10-25 — סוף שעון קיץ בישראל (המעבר ב-23:00Z של 24/10). אחרי המעבר IST = +02:00:
    // 19:15Z = 21:15 בישראל, 20:00Z = 22:00 בישראל → סיום 22 (ולא 23 כפי שהיה אם היה נחשב +03:00)
    expect(
      getVisibleHourRange(
        [apt("2026-10-25T19:15:00Z", "2026-10-25T20:00:00Z")],
        OPEN,
        CLOSE
      )
    ).toEqual({ startHour: 8, endHour: 22 });
  });

  it("timeZone מפורש UTC: 06:30Z → התחלה 6 (הפרמטר אכן נלקח בחשבון)", () => {
    expect(
      getVisibleHourRange(
        [apt("2026-11-02T06:30:00Z", "2026-11-02T07:00:00Z")],
        OPEN,
        CLOSE,
        "UTC"
      )
    ).toEqual({ startHour: 6, endHour: 21 });
  });
});

describe("getZonedDayMinutes", () => {
  it("09:00–10:00 בשעון ישראל → 540 עד 600 דקות", () => {
    expect(
      getZonedDayMinutes("2026-11-02T09:00:00+02:00", "2026-11-02T10:00:00+02:00")
    ).toEqual({ startMins: 540, endMins: 600 });
  });

  it("תור שחוצה חצות → סיום 1440", () => {
    expect(
      getZonedDayMinutes("2026-11-02T23:00:00+02:00", "2026-11-03T00:15:00+02:00")
    ).toEqual({ startMins: 1380, endMins: 1440 });
  });

  it("קלט לא תקין או סיום ≤ התחלה → null", () => {
    expect(getZonedDayMinutes("bad", "2026-11-02T10:00:00+02:00")).toBeNull();
    expect(
      getZonedDayMinutes("2026-11-02T10:00:00+02:00", "2026-11-02T10:00:00+02:00")
    ).toBeNull();
  });
});
