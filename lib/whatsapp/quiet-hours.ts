import { toZonedTime, fromZonedTime } from 'date-fns-tz';

const ISRAEL_TZ = 'Asia/Jerusalem';

// עזר ביצועים: פורמטר אחד (נוצר פעם אחת) שמחזיר יום-בשבוע ושעה לפי שעון הקיר של ישראל בקריאה אחת.
// שקול לקריאות `toZonedTime` + `getDay/getHours` הקודמות — ללא שינוי בתוצאות, אך זול משמעותית.
const ISRAEL_WALL_CLOCK_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: ISRAEL_TZ,
  hourCycle: 'h23',
  hour: 'numeric',
  weekday: 'short',
});
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** יום-בשבוע (0=ראשון … 6=שבת) ושעה (0–23) לפי שעון הקיר של ישראל ברגע הנתון. */
function israelWallClock(date: Date): { day: number; hour: number } {
  let day = -1;
  let hour = -1;
  for (const part of ISRAEL_WALL_CLOCK_FORMAT.formatToParts(date)) {
    if (part.type === 'weekday') day = WEEKDAY_INDEX[part.value] ?? -1;
    else if (part.type === 'hour') hour = Number(part.value) % 24;
  }
  return { day, hour };
}

// TODO: חגים יהודיים — לא ממומש ב-MVP
// אפשרות עתידית: שימוש ב-Hebcal API (https://www.hebcal.com/hebcal/)
// או רשימת תאריכים שנתית ב-ClinicSettings

export interface QuietHoursSettings {
  startHour: number; // e.g. 8 (08:00)
  endHour: number;   // e.g. 21 (21:00)
}

const DEFAULT_SETTINGS: QuietHoursSettings = {
  startHour: 8,
  endHour: 21,
};

/**
 * Returns true if the given UTC date falls outside the allowed sending window
 * (default: 08:00–21:00 Asia/Jerusalem, any day except Shabbat).
 * Note: does NOT check Shabbat separately — Shabbat is checked by isShabbat().
 */
export function isQuietHour(date: Date, settings: QuietHoursSettings = DEFAULT_SETTINGS): boolean {
  const { hour } = israelWallClock(date);
  return hour < settings.startHour || hour >= settings.endHour;
}

/**
 * Returns true if the given UTC date falls during Shabbat
 * (Friday 18:00 Israel time through Saturday night ~1 hour after sunset).
 * Approximate: Saturday ends at 23:00 Israel time (conservative).
 * TODO: Use precise Zmanim API or Hebcal for exact havdalah time.
 */
export function isShabbat(date: Date): boolean {
  // החלטת הבעלים (2026-12-20): המרפאה פעילה בשבת, ולכן חסימת השבת כבויה כברירת מחדל.
  // להחזרת החסימה: BLOCK_SHABBAT=true (משתנה סביבה). הבדיקות מפעילות אותו ב-vitest.setup.ts.
  if (process.env.BLOCK_SHABBAT !== 'true') return false;

  const { day, hour } = israelWallClock(date); // day: 0=Sun, 5=Fri, 6=Sat

  // Friday from 18:00
  if (day === 5 && hour >= 18) return true;
  // Saturday until 23:00 (conservative motzei shabbat)
  if (day === 6 && hour < 23) return true;

  return false;
}

/**
 * Returns the next DateTime (UTC) when sending is allowed.
 * If currently in quiet hours or Shabbat, returns start of next allowed window.
 */
export function nextAllowedSendTime(date: Date, settings: QuietHoursSettings = DEFAULT_SETTINGS): Date {
  // Try advancing hour by hour (up to 48h)
  let candidate = new Date(date);
  for (let i = 0; i < 48; i++) {
    candidate = new Date(candidate.getTime() + 60 * 60 * 1000); // +1 hour
    if (!isQuietHour(candidate, settings) && !isShabbat(candidate)) {
      // Snap to the start of this hour
      const zoned = toZonedTime(candidate, ISRAEL_TZ);
      zoned.setMinutes(0, 0, 0);
      return fromZonedTime(zoned, ISRAEL_TZ);
    }
  }
  // Fallback: return 48h later
  return new Date(date.getTime() + 48 * 60 * 60 * 1000);
}

// ─── §23 (23.1): עזרים טהורים לחלונות שליחה מותרים ────────────────────────────
// הערה: חגים יהודיים לא נתמכים (ראו TODO בראש הקובץ). הגבולות מחושבים לפי שעון הקיר של ישראל
// (isQuietHour / isShabbat), כלומר "סוף חלון" = הרגע הבלעדי הראשון שבו `isAllowedSendTime` כבר שקר
// (למשל 21:00:00.000, שישי 18:00:00.000). ללא שוליים.

/** תקרת סריקה (לאחור/קדימה) לחיפוש חלון מותר: 96 שעות. מעבר לה — מחזירים null. */
const WINDOW_SEARCH_LIMIT_MS = 96 * 60 * 60 * 1000;
/**
 * צעד סריקה לאיתור מעבר בין מותר/אסור: שעה אחת (ביצועים, §23 — ללא שינוי תוצאות).
 * הגבולות כולם שעות שלמות בשעון ישראל (21:00, 08:00, שישי 18:00, שבת 23:00), ואין חלון מותר/אסור קצר משעה
 * (המותר הקצר ביותר ~10ש', האסור הקצר ביותר ~9ש'). לכן כל חלון חצי-פתוח באורך ≥ שעה מכיל נקודת סריקה,
 * ובתוך מרווח סריקה של שעה יש לכל היותר מעבר אחד — וחיפוש בינארי מדויק למילישנייה מוצא אותו.
 */
const WINDOW_SEARCH_STEP_MS = 60 * 60 * 1000;

/**
 * זיכרון (memo) לחיפושי החלון: הפונקציות טהורות (תלויות רק בזמן ובהגדרות), וה-cron קורא להן שוב ושוב
 * עם אותם ערכים (idealAt/bookedAt של תור). מוגבל בגודל; מנוקה כשהוא מתמלא.
 */
const WINDOW_MEMO_MAX_ENTRIES = 10_000;
const windowMemo = new Map<string, number | null>();

function memoWindowSearch(
  kind: 'end' | 'start',
  t: number,
  settings: QuietHoursSettings,
  compute: () => number | null,
): number | null {
  const key = `${kind}|${t}|${settings.startHour}|${settings.endHour}`;
  const cached = windowMemo.get(key);
  if (cached !== undefined) return cached;
  const value = compute();
  if (windowMemo.size >= WINDOW_MEMO_MAX_ENTRIES) windowMemo.clear();
  windowMemo.set(key, value);
  return value;
}

/**
 * האם מותר לשלוח ברגע הנתון: לא בשעות שקט (`isQuietHour`) ולא בשבת (`isShabbat`).
 * הגדרה זהה לשני התנאים הקיימים; ללא שוליים (20:59:59 מותר, 21:00:00 אסור).
 */
export function isAllowedSendTime(date: Date, settings: QuietHoursSettings = DEFAULT_SETTINGS): boolean {
  return !isQuietHour(date, settings) && !isShabbat(date);
}

/** חיפוש בינארי (דיוק מילישנייה): `lo` מותר, `hi` אסור → המעבר הראשון לאסור ב-(lo, hi]. */
function firstDisallowedInstant(lo: number, hi: number, settings: QuietHoursSettings): number {
  let allowedAt = lo;
  let disallowedAt = hi;
  while (disallowedAt - allowedAt > 1) {
    const mid = Math.floor((allowedAt + disallowedAt) / 2);
    if (isAllowedSendTime(new Date(mid), settings)) allowedAt = mid;
    else disallowedAt = mid;
  }
  return disallowedAt;
}

/** חיפוש בינארי: `lo` אסור, `hi` מותר → המעבר הראשון למותר ב-(lo, hi]. */
function firstAllowedInstant(lo: number, hi: number, settings: QuietHoursSettings): number {
  let disallowedAt = lo;
  let allowedAt = hi;
  while (allowedAt - disallowedAt > 1) {
    const mid = Math.floor((disallowedAt + allowedAt) / 2);
    if (isAllowedSendTime(new Date(mid), settings)) allowedAt = mid;
    else disallowedAt = mid;
  }
  return allowedAt;
}

/**
 * סוף החלון המותר המאוחר ביותר שאינו מאוחר מ-`date` (הרגע הבלעדי שבו השליחה נעצרת).
 * - אם `date` עצמו מותר → מחזיר את `date`.
 * - אחרת סורק אחורה (עד 96 שעות) ומחזיר את סוף החלון הקודם, מדויק למילישנייה.
 * - אם לא נמצא חלון מותר בתקרת הסריקה → null (הקורא מטפל: למשל no_slot).
 */
export function getAllowedWindowEndAtOrBefore(
  date: Date,
  settings: QuietHoursSettings = DEFAULT_SETTINGS,
): Date | null {
  const t = date.getTime();
  const end = memoWindowSearch('end', t, settings, () => findWindowEndAtOrBefore(t, settings));
  return end === null ? null : new Date(end);
}

function findWindowEndAtOrBefore(t: number, settings: QuietHoursSettings): number | null {
  if (isAllowedSendTime(new Date(t), settings)) return t;

  for (let back = WINDOW_SEARCH_STEP_MS; back <= WINDOW_SEARCH_LIMIT_MS; back += WINDOW_SEARCH_STEP_MS) {
    const probe = t - back;
    if (isAllowedSendTime(new Date(probe), settings)) {
      // probe מותר; הרגע t-(back-step) אסור (נבדק באיטרציה הקודמת, או הוא t עצמו)
      const disallowedHi = t - (back - WINDOW_SEARCH_STEP_MS);
      return firstDisallowedInstant(probe, disallowedHi, settings);
    }
  }
  return null;
}

/**
 * תחילת החלון המותר הבא שאינו קודם ל-`date`: `date` עצמו אם מותר; אחרת סורק קדימה (עד 96 שעות)
 * ומחזיר את הרגע המותר הראשון, מדויק למילישנייה. לא נמצא → null.
 */
export function getAllowedWindowStartAtOrAfter(
  date: Date,
  settings: QuietHoursSettings = DEFAULT_SETTINGS,
): Date | null {
  const t = date.getTime();
  const start = memoWindowSearch('start', t, settings, () => findWindowStartAtOrAfter(t, settings));
  return start === null ? null : new Date(start);
}

function findWindowStartAtOrAfter(t: number, settings: QuietHoursSettings): number | null {
  if (isAllowedSendTime(new Date(t), settings)) return t;

  for (let ahead = WINDOW_SEARCH_STEP_MS; ahead <= WINDOW_SEARCH_LIMIT_MS; ahead += WINDOW_SEARCH_STEP_MS) {
    const probe = t + ahead;
    if (isAllowedSendTime(new Date(probe), settings)) {
      const disallowedLo = t + (ahead - WINDOW_SEARCH_STEP_MS);
      return firstAllowedInstant(disallowedLo, probe, settings);
    }
  }
  return null;
}

/**
 * האם קיים רגע מותר ב-`[from, to)` (הגבול העליון בלעדי). משמש לכלל "אין חלון מותר" של 24ש' (23.2, כלל 12).
 * טווח ריק (from >= to) → false.
 */
export function hasAllowedInstantBetween(
  from: Date,
  to: Date,
  settings: QuietHoursSettings = DEFAULT_SETTINGS,
): boolean {
  if (from.getTime() >= to.getTime()) return false;
  if (isAllowedSendTime(from, settings)) return true;
  const nextAllowed = getAllowedWindowStartAtOrAfter(from, settings);
  return nextAllowed !== null && nextAllowed.getTime() < to.getTime();
}
