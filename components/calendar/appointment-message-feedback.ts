/**
 * עזרים טהורים לתצוגת סטטוס הודעות התור (משימות 24.8 ו-24.9, §24).
 *
 * - `isAppointmentMessageSummary` — אימות צורת התשובה של GET /api/appointments/[id]/messages
 *   (התשובה נבדקת לפני שימוש, כי היא מגיעה מהרשת ולא מהשרת בזמן קומפילציה).
 * - `buildSaveToastText` — נוסח הטוסט אחרי שמירת תור. **בלי טלפון ובלי שם מלא** (רק שם פרטי).
 *
 * הערה (פרטיות — §11): אין לוגים בקובץ זה.
 */

import { formatInTimeZone } from "date-fns-tz";
import type {
  AppointmentMessageState,
  AppointmentMessageSummary,
} from "@/lib/messages/appointment-message-status";

export const ISRAEL_TIME_ZONE = "Asia/Jerusalem";

const SUMMARY_KINDS = ["confirmation", "reminder24h", "reminder3h"] as const;

const VALID_STATES: ReadonlySet<string> = new Set<AppointmentMessageState>([
  "sent",
  "mock",
  "pending_deferred",
  "sending",
  "failed",
  "canceled",
  "none",
]);

/** בודק שהתשובה היא סיכום תקין (שלושה סוגים, כל אחד עם מצב מוכר ומחרוזת טקסט). */
export function isAppointmentMessageSummary(
  data: unknown
): data is AppointmentMessageSummary {
  if (!data || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return SUMMARY_KINDS.every((kind) => {
    const item = record[kind];
    if (!item || typeof item !== "object") return false;
    const { state, text } = item as { state?: unknown; text?: unknown };
    return typeof state === "string" && VALID_STATES.has(state) && typeof text === "string";
  });
}

/** האם הסטטוס עדיין "בתהליך" (ולכן כדאי לבצע poll נוסף). */
export function isSettlingState(state: AppointmentMessageState): boolean {
  return state === "none" || state === "sending";
}

const WEEKDAY_NAMES_MON_FIRST = [
  "שני",
  "שלישי",
  "רביעי",
  "חמישי",
  "שישי",
  "שבת",
  "ראשון",
] as const;

/** ביטוי יום לתזכורת/שליחה מושהית: "" להיום, "מחר " למחר, "ביום שישי " לימים אחרים. */
function describeDay(target: Date, now: Date): string {
  const targetDay = formatInTimeZone(target, ISRAEL_TIME_ZONE, "yyyy-MM-dd");
  const today = formatInTimeZone(now, ISRAEL_TIME_ZONE, "yyyy-MM-dd");
  if (targetDay === today) return "";
  const tomorrow = formatInTimeZone(
    new Date(now.getTime() + 24 * 60 * 60 * 1000),
    ISRAEL_TIME_ZONE,
    "yyyy-MM-dd"
  );
  if (targetDay === tomorrow) return "מחר ";
  const isoWeekday = Number(formatInTimeZone(target, ISRAEL_TIME_ZONE, "i"));
  const name = WEEKDAY_NAMES_MON_FIRST[isoWeekday - 1] ?? "";
  return `ביום ${name} `;
}

export interface SaveToastInput {
  /** סיכום אחרון שהתקבל; `null` אם לא התקבל סיכום תקין באף ניסיון. */
  summary: AppointmentMessageSummary | null;
  /** שם פרטי בלבד (ללא שם משפחה ובלי טלפון). */
  firstName: string;
  /** האם ללקוחה יש מספר טלפון (משפיע רק על מצב `none`). */
  hasPhone: boolean;
  now: Date;
}

/** נוסח הטוסט אחרי שמירת תור, לפי מצב האישור (משימה 24.9). */
export function buildSaveToastText({ summary, firstName, hasPhone, now }: SaveToastInput): string {
  const base = "תור נשמר";
  if (!summary) return `${base}.`;

  const item = summary.confirmation;
  const name = firstName.trim();

  switch (item.state) {
    case "sent":
      return name ? `${base}. אישור נשלח ל${name}` : `${base}. אישור נשלח ללקוחה`;
    case "pending_deferred": {
      const until = item.deferredUntil ? new Date(item.deferredUntil) : null;
      if (!until || Number.isNaN(until.getTime())) {
        return `${base}. האישור ממתין לשעת שליחה`;
      }
      const dayPart = describeDay(until, now);
      const hhmm = formatInTimeZone(until, ISRAEL_TIME_ZONE, "HH:mm");
      return `${base}. האישור יישלח ${dayPart}ב-${hhmm} (מחוץ לשעות שליחה)`;
    }
    case "failed":
      return `${base}, אך שליחת האישור נכשלה — אפשר לנסות שוב מפרטי התור`;
    case "mock":
      return `${base} (מצב בדיקה – לא נשלח אישור)`;
    case "sending":
      return `${base}. האישור בשליחה`;
    case "none":
      return hasPhone
        ? `${base}. האישור בשליחה`
        : `${base}. לא נשלח אישור (חסר מספר טלפון)`;
    default:
      return `${base}.`;
  }
}
