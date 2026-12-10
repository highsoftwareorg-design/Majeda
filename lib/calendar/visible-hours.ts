/**
 * טווח השעות הנראה ביומן (משימה 24.11) — עזר טהור, ללא תלות ב-React או ב-DB.
 *
 * כל החישובים נעשים בשעון ישראל (`Asia/Jerusalem`) דרך `toZonedTime`, ולא דרך
 * `getHours()` של המכונה — כך שהתוצאה זהה ב-TZ=UTC (שרת/בדיקות) ובדפדפן בישראל.
 *
 * הגדרות:
 * - שעה "נראית" = שעה שלמה בטווח [0, 24].
 * - תור שמתחיל לפני `openHour` מרחיב את הטווח כלפי מטה (floor של שעת ההתחלה).
 * - תור שמסתיים אחרי `closeHour` מרחיב את הטווח כלפי מעלה (ceil של שעת הסיום);
 *   סיום בדיוק ב-22:00 נשאר 22 (בלי "אחוריים" של שנייה).
 * - תור שחוצה חצות מקוצץ ל-24 (הסיום נחשב כ-24:00 של יום ההתחלה).
 * - רשימה ריקה או פריטים לא תקינים (תאריך לא תקין / סיום ≤ התחלה) — מתעלמים מהם;
 *   אם לא נותר אף פריט תקין — מוחזר הטווח המקורי.
 */

import { toZonedTime } from "date-fns-tz";

/** אזור הזמן של המרפאה */
export const ISRAEL_TZ = "Asia/Jerusalem";

const MINUTES_PER_DAY = 24 * 60;

export interface VisibleHourRange {
  /** שעת התחלה שלמה (0–24) */
  startHour: number;
  /** שעת סיום שלמה (0–24) */
  endHour: number;
}

/** צורת תור מינימלית לחישוב הטווח (מחרוזת ISO או Date) */
export interface TimedItem {
  startTime: string | Date;
  endTime: string | Date;
}

/** ממיר ערך ISO/Date ל-Date תקין, או null אם לא תקין */
function toValidDate(value: string | Date): Date | null {
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
}

/** מחזיר מזהה יום (לוגי) ודקות מחצות לפי שעון האזור */
function zonedParts(d: Date, timeZone: string): { dayKey: string; minutes: number } {
  const z = toZonedTime(d, timeZone);
  return {
    dayKey: `${z.getFullYear()}-${z.getMonth()}-${z.getDate()}`,
    minutes: z.getHours() * 60 + z.getMinutes(),
  };
}

/**
 * דקות מחצות (שעון ישראל) של התחלה וסיום של תור.
 * סיום ביום אחר (חוצה חצות) מוחזר כ-1440 (24:00).
 * מחזיר null אם אחד התאריכים לא תקין או שהסיום אינו אחרי ההתחלה.
 */
export function getZonedDayMinutes(
  startValue: string | Date,
  endValue: string | Date,
  timeZone: string = ISRAEL_TZ
): { startMins: number; endMins: number } | null {
  const start = toValidDate(startValue);
  const end = toValidDate(endValue);
  if (!start || !end || end.getTime() <= start.getTime()) return null;

  const s = zonedParts(start, timeZone);
  const e = zonedParts(end, timeZone);
  const endMins = e.dayKey === s.dayKey ? e.minutes : MINUTES_PER_DAY;
  return { startMins: s.minutes, endMins };
}

/** מגביל שעה לטווח [0, 24]; ערך לא סופי נחשב כ-fallback */
function clampHour(hour: number, fallback: number): number {
  if (!Number.isFinite(hour)) return fallback;
  return Math.min(24, Math.max(0, hour));
}

/**
 * מחשב את טווח השעות השלם שיש להציג ביומן, כך שכל התורים נראים.
 *
 * @param appointments תורים לתצוגה הנוכחית (שבוע/יום)
 * @param openHour     שעת פתיחה בסיסית (למשל מ-ClinicSettings)
 * @param closeHour    שעת סגירה בסיסית (למשל מ-ClinicSettings)
 * @param timeZone     אזור הזמן לחישוב השעות (ברירת מחדל: שעון ישראל)
 */
export function getVisibleHourRange(
  appointments: readonly TimedItem[],
  openHour: number,
  closeHour: number,
  timeZone: string = ISRAEL_TZ
): VisibleHourRange {
  const baseStart = clampHour(openHour, 0);
  const baseEnd = clampHour(closeHour, 24);

  let earliest = Infinity;
  let latest = -Infinity;
  for (const apt of appointments) {
    const span = getZonedDayMinutes(apt.startTime, apt.endTime, timeZone);
    if (!span) continue;
    earliest = Math.min(earliest, span.startMins);
    latest = Math.max(latest, span.endMins);
  }

  if (!Number.isFinite(earliest) || !Number.isFinite(latest)) {
    return { startHour: baseStart, endHour: baseEnd };
  }

  return {
    startHour: Math.min(baseStart, Math.floor(earliest / 60)),
    endHour: clampHour(Math.max(baseEnd, Math.ceil(latest / 60)), 24),
  };
}
