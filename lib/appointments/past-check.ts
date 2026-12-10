/**
 * עזר טהור: בדיקה אם מועד תור כבר עבר (משימה 24.3).
 *
 * משמש גם את השרת (POST /api/appointments) וגם את הממשק (NewAppointmentDialog),
 * כדי שהנוסח והכלל יהיו זהים בשני הצדדים.
 *
 * אין שימוש בבדיקה הזו בעריכה/הזזה/שינוי סטטוס של תור קיים (PUT, גרירה, סטטוס) — מותר לערוך תור שכבר עבר.
 */

/** מרווח חסד (מילישניות) לפני שתור נחשב כ"עבר". ברירת מחדל 0 — החלטת הבעלים (OQ-24.2). */
export const PAST_APPOINTMENT_GRACE_MS = 0;

/** הודעת השגיאה המשותפת לשרת ולממשק (בעברית). */
export const PAST_APPOINTMENT_MESSAGE =
  "לא ניתן לקבוע תור בתאריך או בשעה שכבר עברו";

/**
 * האם תור שמתחיל ב-startTime נחשב "בעבר" ביחס ל-now.
 * הגבול: תור שמתחיל בדיוק עכשיו אינו בעבר; תור שמתחיל לפני now − graceMs הוא בעבר.
 */
export function isAppointmentInPast(
  startTime: Date,
  now: Date,
  graceMs: number = PAST_APPOINTMENT_GRACE_MS
): boolean {
  return startTime.getTime() < now.getTime() - graceMs;
}
