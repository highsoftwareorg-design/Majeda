/**
 * lib/whatsapp/reminder-send-time.ts
 * §23 (23.2) — חישוב מועד שליחה של תזכורת תור: פונקציה טהורה יחידה.
 *
 * ללא Prisma / DB / `Date.now()` — `now` לא נכנס לכאן. ה-cron וגם `list.ts` נשענים עליה
 * (דרך `getReminderSchedule` ב-`reminders.ts`, שמאצילה אליה).
 *
 * הגדרת "מועד מותר" מגיעה מ-`quiet-hours.ts` (08:00–21:00 א׳–ה׳, שישי עד 18:00, שבת אסורה).
 */

import { toZonedTime } from 'date-fns-tz';
import {
  getAllowedWindowEndAtOrBefore,
  getAllowedWindowStartAtOrAfter,
  hasAllowedInstantBetween,
  isAllowedSendTime,
  isShabbat,
} from '@/lib/whatsapp/quiet-hours';

const ISRAEL_TZ = 'Asia/Jerusalem';
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** סוג התזכורת. */
export type ReminderKind = '24h' | '3h';

/** הזמן הנומינלי לפני התור (startTime − נומינלי = idealAt). */
const LEAD_MS: Record<ReminderKind, number> = {
  '24h': 24 * HOUR_MS,
  '3h': 3 * HOUR_MS,
};

/**
 * 24ש': תקרת הקדמה — תזכורת לא תוקדם יותר מ-48 שעות לפני התור (החלטת בעלת המרפאה, OQ-23.3).
 * מעבר לתקרה → `no_slot` (סיבה `earliness_cap`).
 */
export const MAX_24H_EARLINESS_MS = 48 * HOUR_MS;

/**
 * 3ש': מינימום זמן לפני התור שבו התזכורת עדיין נשלחת (החלטת בעלת המרפאה, OQ-23.2).
 * משמש גם כ-latestSendAt של 3ש', גם כ-latestSendAt של תזכורת 24ש' מיידית (כלל 12),
 * וגם כ-latestSendAt ותנאי הנסיגה של תזכורת 24ש' שנדחתה לחלון הבא בגלל תקרת 48ש' (כלל 2א, תיקון מנהל —
 * ראו Notes §23, "לאישור הבעלת").
 */
export const MIN_LEAD_3H_MS = 2 * HOUR_MS;

/**
 * 3ש': האם המועד חייב להיות באותו יום קלנדרי ישראלי של התור (OQ-23.1). קבוע — לא לשנות ל-false:
 * תבנית `appointment_reminder_3h` המאושרת כוללת "מתחיל היום".
 */
export const REQUIRE_SAME_DAY_FOR_3H = true;

/**
 * קצב הרצת ה-cron (כ-5 דקות, cron-job.org). מועד שהוא סוף חלון נחשב "due" מ-`effectiveAt − CRON_TICK_MS`,
 * כדי שהריצה האחרונה שבתוך החלון לא תחמיץ אותו. זהו מרווח ריצה בלבד — לא שוליים בחלון עצמו.
 */
export const CRON_TICK_MS = 5 * MINUTE_MS;

/**
 * זכאות catch-up: תור שנקבע עד 30 דקות אחרי `effectiveAt` עדיין מקבל תזכורת (כמו §17).
 * (שווה ל-REMINDER_WINDOW_SLACK_MS הקיים ב-reminders.ts.)
 */
export const REMINDER_CATCHUP_SLACK_MS = 30 * MINUTE_MS;

/** כיוון ההזזה ביחס ל-idealAt; `immediate` = כלל 12 (24ש' בלבד, אין רגע מותר לפני התור). */
export type ReminderShift = 'none' | 'earlier' | 'later' | 'immediate';

/** סיבת ההזזה: שעות שקט / שבת (כשהאידיאלי נפל שם), או `no_window` לכלל 12. */
export type ReminderShiftReason = 'quiet_hours' | 'shabbat' | 'no_window' | null;

/** סיבת `no_slot`: 3ש' — אין מועמד באותו יום; 24ש' — סוף החלון המותר רחוק מעבר לתקרת 48ש'. */
export type ReminderNoSlotReason = 'too_early_in_day' | 'earliness_cap';

/** תוצאת החישוב. ללא PII — רק תאריכים ודגלים. */
export interface ReminderSendTime {
  /** startTime − 24ש' / 3ש' (מילישניות מוחלטות). */
  idealAt: Date;
  /** המועד בפועל. `null` כש-`status === 'no_slot'`. */
  effectiveAt: Date | null;
  shift: ReminderShift;
  shiftReason: ReminderShiftReason;
  status: 'ok' | 'no_slot';
  noSlotReason?: ReminderNoSlotReason;
  /** האם רגע השליחה בפועל מחוץ לשעות המותרות (נכון רק ל-`immediate`, כלל 12). */
  outsideAllowedHours: boolean;
}

export interface ComputeReminderSendTimeOptions {
  /** = Appointment.createdAt. נדרש לכלל 12 (24ש' בלבד). ללא ערך — כלל 12 לא נבדק. */
  bookedAt?: Date;
}

/** תאריך קלנדרי ישראלי (YYYY-M-D) לצורך השוואת "אותו יום". */
function israelDayKey(date: Date): string {
  const zoned = toZonedTime(date, ISRAEL_TZ);
  return `${zoned.getFullYear()}-${zoned.getMonth()}-${zoned.getDate()}`;
}

function isSameIsraelDay(a: Date, b: Date): boolean {
  return israelDayKey(a) === israelDayKey(b);
}

/** סיבת ההזזה לפי מה שנפל על idealAt: שבת קודמת לשעות שקט כשחופפות (כמו היום). */
function deferralReasonFor(idealAt: Date): 'quiet_hours' | 'shabbat' {
  return isShabbat(idealAt) ? 'shabbat' : 'quiet_hours';
}

function ok(
  idealAt: Date,
  effectiveAt: Date,
  shift: ReminderShift,
  shiftReason: ReminderShiftReason,
): ReminderSendTime {
  return {
    idealAt,
    effectiveAt,
    shift,
    shiftReason,
    status: 'ok',
    // "earlier" מסתיים בסוף חלון (הרגע הבלעדי) — השליחה עצמה נעשית ברגע המותר האחרון, לכן לא "מחוץ לשעות".
    outsideAllowedHours: shift === 'immediate' && !isAllowedSendTime(effectiveAt),
  };
}

function noSlot(idealAt: Date, noSlotReason: ReminderNoSlotReason): ReminderSendTime {
  return {
    idealAt,
    effectiveAt: null,
    shift: 'none',
    shiftReason: null,
    status: 'no_slot',
    noSlotReason,
    outsideAllowedHours: false,
  };
}

/** 24ש' — כללים 2 ו-12. */
function computeFor24h(
  idealAt: Date,
  startTime: Date,
  bookedAt: Date | undefined,
): ReminderSendTime {
  // כלל 12: אין שום רגע מותר בטווח [bookedAt, startTime) → שליחה מיידית בזמן הקביעה.
  if (bookedAt !== undefined && !hasAllowedInstantBetween(bookedAt, startTime)) {
    return {
      idealAt,
      effectiveAt: bookedAt,
      shift: 'immediate',
      shiftReason: 'no_window',
      status: 'ok',
      outsideAllowedHours: !isAllowedSendTime(bookedAt),
    };
  }

  // כלל 2: האידיאלי מותר → ללא הזזה.
  if (isAllowedSendTime(idealAt)) {
    return ok(idealAt, idealAt, 'none', null);
  }

  // כלל 2: סוף חלון השליחה האחרון לפני האידיאלי, בתקרה של 48ש' לפני התור.
  const windowEnd = getAllowedWindowEndAtOrBefore(idealAt);
  if (windowEnd !== null && windowEnd.getTime() >= startTime.getTime() - MAX_24H_EARLINESS_MS) {
    return ok(idealAt, windowEnd, 'earlier', deferralReasonFor(idealAt));
  }

  // כלל 2א (תיקון מנהל, לאישור הבעלת — ראו Notes §23): התקרה חסמה. נסיגה ל"דחייה" לתחילת החלון המותר
  // הבא אחרי האידיאלי, רק אם הוא לא מאוחר מ-startTime − MIN_LEAD_3H_MS (2ש'). אחרת — no_slot.
  // (קודם נבדק מול startTime − 12ש'; השינוי מאפשר תזכורת לתורי א׳ 18:01–19:59 — הנסיגה לשעה 08:00.)
  const nextStart = getAllowedWindowStartAtOrAfter(idealAt);
  if (nextStart !== null && nextStart.getTime() <= startTime.getTime() - MIN_LEAD_3H_MS) {
    return ok(idealAt, nextStart, 'later', deferralReasonFor(idealAt));
  }
  return noSlot(idealAt, 'earliness_cap');
}

/** 3ש' — כללים 3 ו-8. אין שליחה מיידית (כלל 12 לא חל). */
function computeFor3h(idealAt: Date, startTime: Date): ReminderSendTime {
  // כלל 3: האידיאלי מותר ובאותו יום קלנדרי → הוא.
  if (isAllowedSendTime(idealAt) && (!REQUIRE_SAME_DAY_FOR_3H || isSameIsraelDay(idealAt, startTime))) {
    return ok(idealAt, idealAt, 'none', null);
  }

  // מועמדים: סוף החלון הקודם (≤ idealAt) ותחילת החלון הבא (≥ idealAt).
  const latestCandidateAt = startTime.getTime() - MIN_LEAD_3H_MS;
  const candidates: Date[] = [];
  const previousEnd = getAllowedWindowEndAtOrBefore(idealAt);
  const nextStart = getAllowedWindowStartAtOrAfter(idealAt);
  for (const candidate of [previousEnd, nextStart]) {
    if (candidate === null) continue;
    if (candidate.getTime() > latestCandidateAt) continue;
    if (REQUIRE_SAME_DAY_FOR_3H && !isSameIsraelDay(candidate, startTime)) continue;
    candidates.push(candidate);
  }
  if (candidates.length === 0) {
    return noSlot(idealAt, 'too_early_in_day');
  }

  // הקרוב ביותר לאידיאלי; שוויון → המוקדם.
  candidates.sort((a, b) => {
    const distanceDiff = Math.abs(a.getTime() - idealAt.getTime()) - Math.abs(b.getTime() - idealAt.getTime());
    return distanceDiff !== 0 ? distanceDiff : a.getTime() - b.getTime();
  });
  const chosen = candidates[0];
  // תיקון (parity 23.7): אידיאלי שנופל בדיוק על קצה חלון (למשל שישי 18:00 = תחילת שבת) — הבחירה היא סוף החלון
  // שווה לאידיאלי, אבל האידיאלי עצמו לא מותר. סיווגו `none` היה גורם ל-cron לא לשלוח לעולם (בדיקת due דורשת
  // שהרגע עצמו מותר), בעוד הרשימה מציגה אותו. לכן: `earlier` (due מ-effectiveAt−5ד', שליחה בריצה האחרונה בחלון).
  const shift: ReminderShift =
    chosen.getTime() < idealAt.getTime()
      ? 'earlier'
      : chosen.getTime() > idealAt.getTime()
        ? 'later'
        : isAllowedSendTime(idealAt)
          ? 'none'
          : 'earlier';
  return ok(idealAt, chosen, shift, shift === 'none' ? null : deferralReasonFor(idealAt));
}

/**
 * מועד שליחה של תזכורת תור.
 * - `idealAt` = startTime − 24ש' / 3ש' (מילישניות מוחלטות).
 * - 24ש': idealAt אם מותר; אחרת סוף החלון המותר הקודם (תקרה 48ש'); אם התקרה חוסמת — תחילת החלון הבא
 *   אחרי idealAt, רק אם הוא <= startTime − 2ש' (`shift: 'later'`); אחרת `no_slot` / `earliness_cap`; כלל 12 עם `bookedAt`.
 * - 3ש': idealAt אם מותר ובאותו יום; אחרת הקרוב מבין סוף החלון הקודם / תחילת הבא, עם מינימום
 *   `MIN_LEAD_3H_MS` לפני התור ובאותו יום קלנדרי; אין מועמד → `no_slot` / `too_early_in_day`.
 * לא קוראת ל-`new Date()`.
 */
export function computeReminderSendTime(
  kind: ReminderKind,
  startTime: Date,
  options: ComputeReminderSendTimeOptions = {},
): ReminderSendTime {
  const idealAt = new Date(startTime.getTime() - LEAD_MS[kind]);
  return kind === '24h'
    ? computeFor24h(idealAt, startTime, options.bookedAt)
    : computeFor3h(idealAt, startTime);
}
