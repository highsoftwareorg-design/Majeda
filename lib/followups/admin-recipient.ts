/**
 * lib/followups/admin-recipient.ts
 * Task 15.2 — עזר נמען לתזכורת היומית לבעלים ב-WhatsApp (SRS §6 FR-FU-07, §15).
 *
 * הקובץ טהור ככל הניתן: אין גישה ל-DB או לרשת, ואין console.* עם מספר טלפון.
 */

import { CLINIC_WHATSAPP_URL } from "@/lib/whatsapp/template-definitions";

const E164_MIN_DIGITS = 8;
const E164_MAX_DIGITS = 15;

/**
 * מנרמל מספר טלפון לפורמט E.164 (`+<ספרות>`).
 *
 * מקבל: `+<8–15 ספרות>`, `00…` (קידומת בינלאומית), `972…`, או מספר ישראלי מקומי `05…` (10 ספרות).
 * מסיר רווחים, מקפים, סוגריים ונקודות לפני הבדיקה. כל תו אחר (אותיות וכו') → `null`.
 * מחזיר `null` לכל קלט שאינו מספר תקין.
 */
export function normalizeE164(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;

  const cleaned = raw.replace(/[\s\-()./]/g, "");
  if (cleaned.length === 0) return null;

  let digits: string;
  if (cleaned.startsWith("+")) {
    digits = cleaned.slice(1);
  } else if (cleaned.startsWith("00")) {
    digits = cleaned.slice(2);
  } else if (cleaned.startsWith("0")) {
    // מספר ישראלי מקומי: 0 + 9 ספרות (למשל 050-788-0006 → 972507880006)
    if (!/^0\d{9}$/.test(cleaned)) return null;
    digits = "972" + cleaned.slice(1);
  } else {
    digits = cleaned;
  }

  if (!/^\d+$/.test(digits)) return null;
  if (digits.length < E164_MIN_DIGITS || digits.length > E164_MAX_DIGITS) return null;
  // מספר בינלאומי אינו מתחיל ב-0 (אחרי הסרת קידומת הגישה)
  if (digits.startsWith("0")) return null;

  return "+" + digits;
}

/**
 * מחזיר את נמען התזכורת היומית לבעלים (E.164) או `null` אם אין נמען תקין.
 *
 * סדר הפתרון:
 *  1. `ADMIN_REMINDER_PHONE` (משתנה סביבה ייעודי, אופציונלי) — אם מוגדר ותקין.
 *  2. אחרת: המספר שבסוף `CLINIC_WHATSAPP_URL` (מספר המרפאה שאליו לקוחות כותבים).
 *  3. אחרת: `null` (לא נשלחת הודעה).
 *
 * הנמען הוא מספר המרפאה (מ-`CLINIC_WHATSAPP_URL`) או `ADMIN_REMINDER_PHONE`.
 * **`ADMIN_PHONE` מיועד לבדיקות קמפיין בלבד ואסור להשתמש בו כאן** — לא כברירת מחדל ולא כעקיפה
 * (הוא עשוי להכיל בעתיד מספר אישי אחר). הפונקציה לעולם אינה קוראת אותו.
 *
 * נקרא בזמן ריצה (לא בטעינת המודול). אין לוגים עם המספר.
 */
export function getAdminWhatsAppRecipient(): string | null {
  return resolveAdminWhatsAppRecipient(
    process.env.ADMIN_REMINDER_PHONE,
    CLINIC_WHATSAPP_URL,
  );
}

/**
 * לוגיקת הפתרון כפונקציה טהורה (ערכים מוזרקים) — מאפשרת בדיקה של כל ענפי ההחלטה.
 * @internal
 */
export function resolveAdminWhatsAppRecipient(
  reminderPhoneOverride: string | null | undefined,
  clinicWhatsAppUrl: string,
): string | null {
  const override = normalizeE164(reminderPhoneOverride?.trim());
  if (override) return override;

  return clinicPhoneFromWaUrl(clinicWhatsAppUrl);
}

/** מחלץ את המספר מסוף קישור wa.me (למשל `https://wa.me/972507880006` → `+972507880006`). */
function clinicPhoneFromWaUrl(url: string): string | null {
  try {
    const segments = new URL(url).pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1];
    return normalizeE164(last);
  } catch {
    return null;
  }
}
