/**
 * lib/whatsapp/template-values.ts
 * Task 14.3 (תיקוני בעלים 2026-11-21) — עזרים טהורים לעיצוב ערכי משתנים של תבניות WhatsApp.
 *
 * הקובץ טהור: אין imports מהפרויקט, אין גישה לרשת או ל-DB — בטוח לשימוש בבדיקות ובשליחה.
 *
 * כללים (docs/whatsapp-templates.md, סעיף 3):
 *  - `formatReminderDate`: "שלישי 25/11" — שם יום בלי "יום " + dd/MM, אזור Asia/Jerusalem.
 *  - `formatReminderTime`: HH:mm בשעון 24 שעות, אזור Asia/Jerusalem.
 *  - `stripLeadingTreatmentWord`: מסיר "טיפול " מתחילת שם הטיפול, כי הנוסח כבר כולל "לטיפול {{2}}".
 *  - `clientNameOrFallback`: שם לקוחה חסר/ריק → "לקוחה יקרה" (ערך משתנה לא יכול להיות ריק).
 */

const TIME_ZONE = "Asia/Jerusalem";

/** ערך חלופי ל-{{1}} כשאין שם לקוחה. */
export const CLIENT_NAME_FALLBACK = "לקוחה יקרה";

const weekdayFormatter = new Intl.DateTimeFormat("he-IL", {
  weekday: "long",
  timeZone: TIME_ZONE,
});
const dayMonthFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  timeZone: TIME_ZONE,
});
const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: TIME_ZONE,
});

/** רווחים: רווח יחיד בין מילים, בלי רווחים בקצוות (ערכי משתנים לא יכולים להכיל 4+ רווחים). */
function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * תאריך לתבנית 24h (משתנה {{3}}): שם היום בעברית בלי הקידומת "יום " + dd/MM.
 * דוגמה: 25/11/2026 (רביעי) → "רביעי 25/11".
 */
export function formatReminderDate(date: Date): string {
  const weekday = weekdayFormatter.format(date).replace(/^יום\s+/, "");
  const dayMonth = dayMonthFormatter.format(date);
  return normalizeSpaces(`${weekday} ${dayMonth}`);
}

/** שעה לתבניות התזכורת (משתנים {{3}} ב-3h ו-{{4}} ב-24h): HH:mm, 24 שעות, Asia/Jerusalem. */
export function formatReminderTime(date: Date): string {
  return timeFormatter.format(date);
}

/**
 * מסיר "טיפול " מתחילת שם הטיפול, כדי שהנוסח "לטיפול {{2}}" לא ייצא "לטיפול טיפול ...".
 * דוגמה: "טיפול פנים" → "פנים"; "הסרת שיער" → "הסרת שיער" (ללא שינוי).
 */
export function stripLeadingTreatmentWord(name: string): string {
  return normalizeSpaces(name).replace(/^טיפול\s+(?=\S)/, "");
}

/** שם לקוחה לתבנית ({{1}}): השם המנורמל, או "לקוחה יקרה" כשהשם חסר/ריק. */
export function clientNameOrFallback(firstName: string | null | undefined): string {
  const normalized = normalizeSpaces(firstName ?? "");
  return normalized === "" ? CLIENT_NAME_FALLBACK : normalized;
}
