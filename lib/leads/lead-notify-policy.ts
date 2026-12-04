/**
 * מדיניות שליחת הודעת WhatsApp לבעלים על פנייה חדשה מטופס יצירת הקשר
 * (משימה 19.4, החלטות 5-9 ב-§19).
 *
 * פונקציות וקבועים טהורים בלבד: ללא prisma, ללא Twilio, וללא קריאות רשת או לוגים.
 * השולח (19.5) משתמש בהן כדי להחליט אם לשלוח, כמה ניסיונות לבצע ומתי לעצור.
 *
 * חשוב: הקובץ אינו מייבא את `israelDayKey` מ-`lib/followups/admin-whatsapp.ts`,
 * כי אותו מודול מייבא את `prisma` והייבוא היה מושך את ה-DB לקובץ טהור.
 * הפונקציות כאן אינן צריכות יום ישראלי; ספירת היום נעשית בשולח.
 */

import { createHmac } from "crypto";
import {
  isValidIsraeliPhone,
  normalizeIsraeliPhone,
} from "@/lib/validations/contact";

/** שם התבנית שנשלחת לבעלים על פנייה חדשה (ראו `lib/whatsapp/template-definitions.ts`). */
export const ADMIN_NEW_LEAD_TEMPLATE_NAME = "admin_new_lead";

/**
 * ערך `sourceType` של שורות `Message` של ההודעה לבעלים. הערך משמש גם לספירת
 * התקרה היומית וגם ל-dedupe, ולכן הוא חייב להישאר קבוע.
 */
export const ADMIN_NEW_LEAD_SOURCE_TYPE = "admin_new_lead";

/**
 * תקרה יומית להודעות פנייה לבעלים (החלטה 6, OPEN-2). מגינה על עלות ועל דירוג
 * האיכות של מספר ה-WhatsApp העסקי מפני ספאם. מוגדר כקבוע (לא משתנה סביבה),
 * כדי שכל שינוי יעבור בבדיקה ובסקירה.
 */
export const LEAD_NOTIFY_DAILY_CAP = 20;

/**
 * חלון ה-dedupe בדקות (החלטה 9, OPEN-4). אותו טלפון שנשלחה עבורו הודעה
 * בתוך החלון לא יוצר הודעה נוספת, והגולשת מקבלת תשובת הצלחה זהה.
 */
export const LEAD_DEDUPE_WINDOW_MINUTES = 30;

/** מספר הניסיונות המקסימלי לשליחה אחת, כולל הניסיון הראשון (החלטה 7, OPEN-3). */
export const LEAD_SEND_MAX_ATTEMPTS = 3;

/**
 * השהיות בין ניסיונות במילישניות. אורך המערך הוא `LEAD_SEND_MAX_ATTEMPTS - 1`.
 * השהייה אחת לפני כל ניסיון חוזר.
 */
export const LEAD_SEND_BACKOFF_MS: readonly number[] = [500, 1500];

/**
 * תקציב זמן כולל לשליחה אחת בתוך בקשת הטופס (מילישניות).
 *
 * **סטייה מברירת המחדל של התכנון (8000) ל-6000, בכוונה:**
 * במאגר אין `maxDuration` באף מקום (לא ב-`vercel.json` ולא ב-route segment config),
 * ולכן מגבלת זמן הפונקציה היא ברירת המחדל של Vercel. בתוכנית Hobby ובמצב שאינו
 * Fluid היא עלולה להיות 10 שניות. תקציב של 8 שניות בלבד, בתוספת זמן עלייה
 * (startup), שאילתות DB ו-overhead של ה-server action, קרוב מדי למגבלה ועלול
 * לגרום לתשובת שגיאה של הפלטפורמה במקום לתשובה מסודרת לגולשת. 6 שניות משאירות
 * מרווח בטוח. אם הבעלים מעלה את `maxDuration` בעתיד, אפשר לחזור ל-8000 בעדכון
 * אחד של הקבוע הזה.
 */
export const LEAD_SEND_TOTAL_BUDGET_MS = 6000;

/**
 * קודי שגיאה של `sendTemplatedMessage` שאינם חולפים: ניסיון חוזר לא ישנה את
 * התוצאה. הערכים הם העתק מדויק של הקבועים ב-`lib/whatsapp/send-with-template.ts`.
 * לא מייבאים מהקובץ ההוא כי הוא מושך את ה-prisma ו-Twilio.
 */
const NON_TRANSIENT_ERROR_CODES: ReadonlySet<string> = new Set([
  // NO_APPROVED_TEMPLATE_CODE: אין תבנית מאושרת ואין חלון שירות
  "no_approved_template",
  // INVALID_TEMPLATE_VALUES_CODE: ערך משתנה חסר או ריק
  "invalid_template_values",
  // MISSING_CLINIC_ADDRESS_CODE: הגדרה חסרה (כתובת מרפאה)
  "missing_clinic_address",
  // קוד נמען חסר (ערך לוגי; הנמען נבדק לפני השליחה)
  "no_recipient",
]);

/**
 * מחזיר טביעה דטרמיניסטית של טלפון לצורך dedupe: HMAC-SHA256 עם סוד שרת,
 * קצוץ ל-32 תווים הקסדצימליים. נרמול הטלפון ל-`05XXXXXXXX` נעשה לפני החישוב,
 * כך ש-`050-1234567` ו-`0501234567` נותנים אותו ערך.
 *
 * הסוד חייב להיות שרת בלבד ולא נגזר מ-`AUTH_SECRET`. hash ללא סוד אינו מספיק,
 * כי מרחב המספרים הישראליים קטן וניתן לפענוח בקלות.
 *
 * @throws אם הסוד ריק או רווחים בלבד. הקורא אחראי לדלג על dedupe במקרה כזה.
 */
export function hashLeadPhone(phone: string, secret: string): string {
  if (typeof secret !== "string" || secret.trim() === "") {
    throw new Error("hashLeadPhone: secret is required");
  }
  const trimmed = phone.trim();
  const normalized = isValidIsraeliPhone(trimmed)
    ? normalizeIsraeliPhone(trimmed)
    : trimmed;
  return createHmac("sha256", secret)
    .update(normalized, "utf8")
    .digest("hex")
    .slice(0, 32);
}

/**
 * האם הגענו לתקרה היומית. מספר לא סופי (למשל NaN מספירה שנכשלה) נחשב כתקרה
 * שהושגה, כדי שלא נשלח בלי בקרה (fail closed).
 */
export function hasReachedDailyCap(sentTodayCount: number): boolean {
  if (!Number.isFinite(sentTodayCount)) return true;
  return sentTodayCount >= LEAD_NOTIFY_DAILY_CAP;
}

/**
 * האם הפנייה נמצאת בתוך חלון ה-dedupe ביחס ל-`now`.
 * - `lastSentAt` חסר (`null`/`undefined`): לא בתוך החלון, כלומר מותר לשלוח.
 * - `lastSentAt` שבעתיד (הבדל שלילי, למשל פער שעון): נחשב בתוך החלון, כדי לא
 *   לשלוח כפילות בגלל פער שעון.
 */
export function isWithinDedupeWindow(
  now: Date,
  lastSentAt: Date | null | undefined
): boolean {
  if (!lastSentAt) return false;
  const diffMs = now.getTime() - lastSentAt.getTime();
  if (Number.isNaN(diffMs)) return false;
  return diffMs < LEAD_DEDUPE_WINDOW_MINUTES * 60 * 1000;
}

/**
 * האם כשל שליחה הוא חולף, כלומר מוצדק לנסות שוב. `true` לכל קוד שאינו ברשימת
 * הקודים הקבועים (למשל `send_error` או כשל רשת של Twilio). `false` לכשלים
 * שניסיון חוזר לא יתקן: ערכי תבנית לא תקינים, אין תבנית מאושרת, אין נמען, או
 * הגדרה חסרה.
 */
export function isTransientSendFailure(errorCode: string): boolean {
  return !NON_TRANSIENT_ERROR_CODES.has(errorCode);
}
