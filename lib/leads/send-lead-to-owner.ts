/**
 * שליחת הודעת WhatsApp לבעלים על פנייה חדשה מטופס יצירת הקשר (משימה 19.5, החלטות 5-11 ב-§19).
 *
 * הפונקציה `sendLeadToOwner` **לעולם לא זורקת**: כל נתיב שגיאה מחזיר
 * `{ delivered, reason }`. הקורא (הפעולה `submitContactForm`) מתרגם את התוצאה
 * לתשובה לגולשת.
 *
 * סדר ההחלטה:
 *  1. נמען (`getAdminWhatsAppRecipient`). אין נמען → `no_recipient`.
 *  2. מצב mock (`isRealMode()` שקר) → שורת `MOCK` אחת ביומן בלבד, בלי שליחה,
 *     בלי claim, בלי חותמת "נשלח", בלי FAILED ובלי ספירה לתקרה → `mock_mode` (§17.8).
 *  3. תקרה יומית מה-DB (לפי היום הישראלי, בלי FAILED ובלי MOCK) → `daily_cap`.
 *  4. dedupe לפי `sourceId` = `hashLeadPhone` בתוך חלון הזמן → `duplicate` (`delivered:true`).
 *     אם `LEAD_HASH_SECRET` חסר, אין dedupe והמזהה הוא UUID אקראי.
 *  5. שליחה דרך `sendTemplatedMessage` עד `LEAD_SEND_MAX_ATTEMPTS` ניסיונות, עם השהיה
 *     בין ניסיונות, ניסיון חוזר רק לכשל חולף, ותקציב זמן כולל (`Promise.race` מול טיימר).
 *
 * פרטיות (SRS §11): שם, טלפון, טיפול והערה אינם נשמרים בשום שדה DB (`content` נשאר ריק),
 * אינם נכנסים ל-`errorMessage` ואינם נרשמים בלוג. הלוג מכיל רק את קוד התוצאה.
 */

import { randomUUID } from "crypto";
import { prisma } from "@/lib/db/prisma";
import { getAdminWhatsAppRecipient } from "@/lib/followups/admin-recipient";
import { israelDayKey } from "@/lib/followups/admin-whatsapp";
import { isRealMode } from "@/lib/whatsapp/mode";
import { sendTemplatedMessage } from "@/lib/whatsapp/send-with-template";
import { isValidIsraeliPhone } from "@/lib/validations/contact";
import {
  ADMIN_NEW_LEAD_SOURCE_TYPE,
  ADMIN_NEW_LEAD_TEMPLATE_NAME,
  LEAD_DEDUPE_WINDOW_MINUTES,
  LEAD_SEND_BACKOFF_MS,
  LEAD_SEND_MAX_ATTEMPTS,
  LEAD_SEND_TOTAL_BUDGET_MS,
  hasReachedDailyCap,
  hashLeadPhone,
  isTransientSendFailure,
  isWithinDedupeWindow,
} from "@/lib/leads/lead-notify-policy";
import type { LeadTemplateValues } from "@/lib/leads/lead-message-values";

/** סיבות התוצאה. ערכי `reason` הם חלק מחוזה הפונקציה ולא מידע על הפנייה. */
export type LeadSendReason =
  | "sent"
  | "duplicate"
  | "daily_cap"
  | "no_recipient"
  | "mock_mode"
  | "send_failed";

export type LeadSendResult = {
  /** `true` כשההודעה נשלחה, או כשהפנייה זוהתה ככפולה (הודעה כבר נשלחה לאחרונה). */
  delivered: boolean;
  reason: LeadSendReason;
};

/** קוד כשל פנימי של יצירת שורת `Message` (לא נשמר כטקסט חופשי). */
const DB_ERROR_CODE = "db_error";

/** תוצאת ניסיון שליחה אחד: הצלחה, או קוד כשל קבוע (ללא נתוני הפנייה). */
type AttemptOutcome = { ok: true } | { ok: false; errorCode: string };

/** מצב משותף לניסיונות: מסמן שתקציב הזמן עבר, כדי לא להתחיל ניסיון חדש ברקע. */
type SendState = { aborted: boolean };

/** יוצר תוצאה אחידה מהסיבה. `delivered` הוא `true` רק ל-sent ו-duplicate. */
function result(reason: LeadSendReason): LeadSendResult {
  return { delivered: reason === "sent" || reason === "duplicate", reason };
}

/**
 * תחילת היום הישראלי (Asia/Jerusalem) כרגע `Date`. מנסים היסטים של UTC+3 (קיץ)
 * ואז UTC+2 (חורף); הראשון שבו `israelDayKey` מחזיר את היום הנכון הוא תחילת היום.
 */
function startOfIsraelDay(now: Date): Date {
  const key = israelDayKey(now);
  const [year, month, day] = key.split("-").map(Number);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const HOUR_MS = 3_600_000;
  for (const offsetHours of [3, 2]) {
    const candidate = new Date(utcMidnight - offsetHours * HOUR_MS);
    if (israelDayKey(candidate) === key) return candidate;
  }
  return new Date(utcMidnight - 3 * HOUR_MS);
}

/** השהיה לפני ניסיון חוזר. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * מריץ את הפעולה מול תקציב זמן כולל. אם התקציב נגמר, מחזיר `null` והמצב מסומן
 * כ-`aborted` כדי שלא יתחילו ניסיונות נוספים. הפעולה שהועברה לעולם לא נדחית.
 */
async function withBudget<T>(
  work: Promise<T>,
  budgetMs: number,
  state: SendState
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      state.aborted = true;
      resolve(null);
    }, budgetMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ניסיון שליחה אחד. כל ניסיון יוצר שורת `Message` חדשה, כי `sendTemplatedMessage`
 * מסמן שורה כ-FAILED בכשל. לעולם לא זורק.
 */
async function attemptOnce(
  to: string,
  values: LeadTemplateValues,
  sourceId: string
): Promise<AttemptOutcome> {
  try {
    // ללא `content` (נשאר NULL): שם, טלפון, טיפול והערה לא נשמרים ב-DB.
    // ללא `clientId`: הפנייה אינה יוצרת לקוחה (החלטה 1).
    const row = await prisma.message.create({
      data: {
        clientId: null,
        channel: "whatsapp",
        templateId: null,
        direction: "outbound",
        status: "PENDING",
        sourceType: ADMIN_NEW_LEAD_SOURCE_TYPE,
        sourceId,
      },
      select: { id: true },
    });

    const sent = await sendTemplatedMessage({
      to,
      templateName: ADMIN_NEW_LEAD_TEMPLATE_NAME,
      values,
      messageId: row.id,
    });
    if (sent.ok) return { ok: true };
    return { ok: false, errorCode: sent.errorCode };
  } catch {
    return { ok: false, errorCode: DB_ERROR_CODE };
  }
}

/**
 * לולאת הניסיונות: עד `LEAD_SEND_MAX_ATTEMPTS`, השהיה לפי `LEAD_SEND_BACKOFF_MS`,
 * ניסיון חוזר רק לכשל חולף. לעולם לא זורק.
 */
async function sendWithRetries(
  to: string,
  values: LeadTemplateValues,
  sourceId: string,
  state: SendState
): Promise<"sent" | "send_failed"> {
  for (let attempt = 1; attempt <= LEAD_SEND_MAX_ATTEMPTS; attempt++) {
    // אם תקציב הזמן עבר, לא מתחילים ניסיון חדש (המתנה ברקע עלולה לשלוח כפילות).
    if (state.aborted) return "send_failed";

    const outcome = await attemptOnce(to, values, sourceId);
    if (outcome.ok) return "sent";
    // כשל קבוע (תבנית, ערכים, נמען, הגדרה) לא ישתנה בניסיון חוזר.
    if (!isTransientSendFailure(outcome.errorCode)) return "send_failed";

    if (attempt < LEAD_SEND_MAX_ATTEMPTS) {
      const backoff = LEAD_SEND_BACKOFF_MS[attempt - 1] ?? 0;
      await sleep(backoff);
    }
  }
  return "send_failed";
}

/**
 * מחזיר את מזהה ה-dedupe לפנייה: HMAC של הטלפון אם יש סוד שרת והטלפון תקין,
 * אחרת `null` (אין dedupe). לא זורק.
 */
function dedupeKeyFor(phone: string): string | null {
  const secret = process.env.LEAD_HASH_SECRET;
  if (typeof secret !== "string" || secret.trim() === "") return null;
  if (!isValidIsraeliPhone(phone)) return null;
  try {
    return hashLeadPhone(phone, secret);
  } catch {
    return null;
  }
}

/** גוף הפעולה, בלי עטיפת ה-try הכללית. */
async function sendLeadToOwnerUnsafe(
  values: LeadTemplateValues,
  now: Date
): Promise<LeadSendResult> {
  // 1. נמען
  const to = getAdminWhatsAppRecipient();
  if (!to) {
    console.warn("[leads/send-lead-to-owner] אין נמען תקין (reason: no_recipient)");
    return result("no_recipient");
  }

  // 2. מצב mock: שורת MOCK אחת ביומן בלבד, בלי שליחה ובלי ספירה (§17.8).
  if (!isRealMode()) {
    await prisma.message.create({
      data: {
        clientId: null,
        channel: "whatsapp",
        templateId: null,
        direction: "outbound",
        status: "MOCK",
        sourceType: ADMIN_NEW_LEAD_SOURCE_TYPE,
        // מזהה אקראי: שורות mock לא משתתפות ב-dedupe ולא נגזרות מהטלפון
        sourceId: randomUUID(),
      },
    });
    return result("mock_mode");
  }

  // 3. תקרה יומית מה-DB: לא סופרים FAILED ולא MOCK. שורות PENDING נספרות (שמרני).
  const sentToday = await prisma.message.count({
    where: {
      sourceType: ADMIN_NEW_LEAD_SOURCE_TYPE,
      createdAt: { gte: startOfIsraelDay(now) },
      status: { notIn: ["FAILED", "MOCK"] },
    },
  });
  if (hasReachedDailyCap(sentToday)) {
    console.warn("[leads/send-lead-to-owner] התקרה היומית הושגה (reason: daily_cap)");
    return result("daily_cap");
  }

  // 4. dedupe. בלי סוד שרת: אין dedupe, ו-sourceId הוא UUID אקראי.
  const dedupeKey = dedupeKeyFor(values.leadPhone);
  const sourceId = dedupeKey ?? randomUUID();
  if (dedupeKey) {
    const windowStart = new Date(now.getTime() - LEAD_DEDUPE_WINDOW_MINUTES * 60_000);
    const recent = await prisma.message.findFirst({
      where: {
        sourceType: ADMIN_NEW_LEAD_SOURCE_TYPE,
        sourceId: dedupeKey,
        createdAt: { gte: windowStart },
        status: { notIn: ["FAILED", "MOCK"] },
      },
      select: { createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    if (recent && isWithinDedupeWindow(now, recent.createdAt)) {
      return result("duplicate");
    }
  }

  // 5. שליחה עם ניסיונות חוזרים ותקציב זמן כולל
  const state: SendState = { aborted: false };
  const outcome = await withBudget(
    sendWithRetries(to, values, sourceId, state),
    LEAD_SEND_TOTAL_BUDGET_MS,
    state
  );
  if (outcome === "sent") return result("sent");
  console.warn("[leads/send-lead-to-owner] השליחה לא הצליחה (reason: send_failed)");
  return result("send_failed");
}

/**
 * שולח לבעלים הודעת WhatsApp על פנייה חדשה. לעולם לא זורקת.
 * @param values ערכי התבנית שמחזירה `buildLeadTemplateValues` (כבר מחוטאים).
 * @param now הזמן הנבדק (ברירת מחדל: עכשיו; פרמטר לבדיקות).
 */
export async function sendLeadToOwner(
  values: LeadTemplateValues,
  now: Date = new Date()
): Promise<LeadSendResult> {
  try {
    return await sendLeadToOwnerUnsafe(values, now);
  } catch {
    // שגיאה בלתי צפויה: לא מדפיסים את השגיאה הגולמית (עלולה להכיל נתוני פנייה)
    console.warn("[leads/send-lead-to-owner] שגיאה בלתי צפויה (reason: send_failed)");
    return result("send_failed");
  }
}
