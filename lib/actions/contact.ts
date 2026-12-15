"use server";

/**
 * Server Action: שליחת טופס "השארת פרטים" מדף הנחיתה (משימות 19.7, 19.6, §19).
 *
 * הטופס **אינו יוצר** רשומת `Client` ואינו מעדכן הסכמה לשיווק. ההשפעה היחידה
 * של שליחת הטופס היא הודעת WhatsApp לבעלים בלבד (`sendLeadToOwner`), כדי שתיצור
 * קשר עם הפונה. ולידציה מתבצעת שוב כאן בצד השרת באמצעות אותה לוגיקה המשותפת
 * ב-`lib/validations/contact.ts`, והערכים לתבנית נבנים ב-`lib/leads/`.
 *
 * סדר הפעולה:
 * - honeypot: שדה `website` שמולא → הצלחה מדומה (`{ ok:true }`) בלי קריאה לשולח.
 * - אורך/טיפוסים נבדקים אחרי trim ונדחים (ללא חיתוך שקט).
 * - הגבלת קצב לפי IP (best-effort, בזיכרון התהליך; ראו `lib/security/rate-limit.ts`).
 * - שליחה לבעלים דרך `sendLeadToOwner`. כשל או מצב mock בפרודקשן מחזירים
 *   `fallback:true`, והטופס מציג קישור לפנייה ישירה ב-WhatsApp.
 * - השולח לעולם לא נזרק החוצה לקליינט; כל חריג מתורגם לתשובת כשל גלויה.
 *
 * הערה (פרטיות — §11, הנחיות הארגון): אין להדפיס ללוג (console.log)
 * שם/טלפון/הערה של לקוחה אמיתית או מדומה. שגיאות מדווחות ללא פרטי PII.
 */

import { headers } from "next/headers";
import { getClientIp } from "@/lib/consent/audit-ip";
import { buildLeadTemplateValues } from "@/lib/leads/lead-message-values";
import { sendLeadToOwner } from "@/lib/leads/send-lead-to-owner";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { contactHe } from "@/lib/i18n/he/contact";
import {
  validateContactForm,
  isContactFormValid,
  isHoneypotFilled,
  normalizeContactFormValues,
  type ContactFormValues,
} from "@/lib/validations/contact";

/**
 * קוד הכשל (משימה 25.9): מאפשר ללקוח להציג הודעה בשפת הגולשת בלי לפענח עברית.
 * `message` העברי נשאר כמו קודם (התאימות לאחור). `code` אופציונלי בטיפוס כדי שמוקים
 * קיימים (בבדיקות הטופס) שנבנים ללא שדה זה ימשיכו לעבור tsc; השרת תמיד מחזיר אותו בכשל.
 */
export type ContactSubmitErrorCode = "validation" | "rate_limited" | "send_failed";

export type SubmitContactFormResult =
  | { ok: true }
  | { ok: false; code?: ContactSubmitErrorCode; message: string; fallback?: boolean };

const VALIDATION_MESSAGE = contactHe.errors.formValidation;
const RATE_LIMIT_MESSAGE = contactHe.errors.rateLimited;
/** הודעת כשל גלויה לגולשת, עם הפניה לפנייה ישירה ב-WhatsApp (הקישור מוצג בטופס). */
const SEND_FAILED_MESSAGE = contactHe.errors.sendFailed;

/** 5 בקשות תקינות ל-10 דקות לכל IP (best-effort; מונה נפרד לכל מופע). */
const contactRateLimiter = createRateLimiter({
  limit: 5,
  windowMs: 10 * 60 * 1000,
});

/** IP הלקוח לצורך הגבלת קצב; `null` אם לא ניתן לקבוע (למשל פיתוח מקומי). */
async function readClientIp(): Promise<string | null> {
  try {
    return getClientIp(await headers());
  } catch {
    return null;
  }
}

export async function submitContactForm(
  input: ContactFormValues
): Promise<SubmitContactFormResult> {
  // honeypot: נבדק לפני הכול, והתשובה זהה להצלחה אמיתית (ללא קריאה לשולח)
  if (isHoneypotFilled(input)) {
    return { ok: true };
  }

  const values = normalizeContactFormValues(input);
  if (!values) {
    return { ok: false, code: "validation", message: VALIDATION_MESSAGE };
  }

  const errors = validateContactForm(values);
  if (!isContactFormValid(errors)) {
    return { ok: false, code: "validation", message: VALIDATION_MESSAGE };
  }

  const ip = await readClientIp();
  if (ip !== null && !contactRateLimiter.hit(ip)) {
    return { ok: false, code: "rate_limited", message: RATE_LIMIT_MESSAGE };
  }

  try {
    const result = await sendLeadToOwner(
      buildLeadTemplateValues({
        name: values.name,
        phone: values.phone,
        treatmentId: values.treatmentId,
        note: values.note,
      })
    );

    if (result.delivered) {
      return { ok: true };
    }

    // מצב mock בפרודקשן: ההודעה לא נשלחה בפועל, לכן לא מציגים הצלחה (OPEN-7).
    // בפיתוח ובבדיקות מחזירים הצלחה, כדי לא לחסום עבודה מקומית.
    if (result.reason === "mock_mode") {
      return process.env.NODE_ENV === "production"
        ? { ok: false, code: "send_failed", message: SEND_FAILED_MESSAGE, fallback: true }
        : { ok: true };
    }

    return { ok: false, code: "send_failed", message: SEND_FAILED_MESSAGE, fallback: true };
  } catch {
    // השולח אמור לא לזרוק; רשת ביטחון כדי שלא תגיע שגיאה גולמית לקליינט
    return { ok: false, code: "send_failed", message: SEND_FAILED_MESSAGE, fallback: true };
  }
}
