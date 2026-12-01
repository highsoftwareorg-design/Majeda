/**
 * lib/followups/admin-whatsapp.ts
 * Task 15.4 — שולח התזכורת היומית לבעלים ב-WhatsApp (SRS §6 FR-FU-07, §15).
 * Task 16.5 — הגנת "פעם ביום" (cron חיצוני כל 5 דקות, ללא שינוי סכמה).
 *
 * הפונקציה לעולם לא זורקת — תמיד מחזירה תוצאה, כדי שה-cron ימשיך לשאר המשימות.
 *
 * סדר ההחלטה:
 *  1. `openTaskCount <= 0` → `{ sent:false, reason:"no_tasks" }` (בלי DB ובלי Twilio).
 *  2. אין נמען תקין (`getAdminWhatsAppRecipient`) → `{ sent:false, reason:"no_recipient" }`.
 *  3. בדיקה מוקדמת ליום הישראלי (`sourceType` + `sourceId = YYYY-MM-DD` לפי Asia/Jerusalem):
 *     - יש Message שאינו FAILED (נשלח, או בתהליך אצל ריצה מקבילה) → `already_sent_today`.
 *     - יש לפחות `ADMIN_DAILY_MAX_FAILED_ATTEMPTS` ניסיונות FAILED → `retry_limit`.
 *  4. יצירת `Message` (ללא `clientId`, ללא טלפון ב-content, עם `sourceId` של היום).
 *  5. בדיקת מירוץ: נטען שוב את הודעות היום שאינן FAILED, ממוינות לפי (createdAt, id).
 *     רק ההודעה הראשונה ברשימה ממשיכה לשליחה; כל אחרת מסומנת FAILED עם
 *     `errorCode:"duplicate_run"` ולא נשלחת → `duplicate_run`.
 *  6. שליחה דרך `sendTemplatedMessage` עם התבנית `admin_daily_followups`.
 *
 * הגנה ללא מיגרציה: אין unique במסד, לכן ההכרעה במקביליות נעשית בשלב 5 (הזוכה הוא תמיד
 * ההודעה הראשונה לפי createdAt ואז id, שנקבעת מול אותה קבוצת שורות אצל כל הריצות).
 * חלון שאריות: שתי ריצות שנוצרו באותה מילישנייה ואחת מהן טרם נכנסה לבדיקה — תיתכן
 * הכרעה שונה (ראו Notes/Risks §16.5). ריצה שנפלה אחרי יצירת Message ולפני שליחה משאירה
 * שורה PENDING, וזה חוסם שליחה נוספת באותו יום (מעדיפים לא לשלוח כפול על פני שליחה מלאה).
 *
 * פרטיות: אין לוגים עם מספר טלפון, ערכי משתנים או שמות לקוחות — רק קודי תוצאה.
 */

import { prisma } from "@/lib/db/prisma";
import { getAdminWhatsAppRecipient } from "@/lib/followups/admin-recipient";
import { sendTemplatedMessage } from "@/lib/whatsapp/send-with-template";

/** שם התבנית המאושרת (מוגדרת ב-template-definitions.ts, task 15.1). */
export const ADMIN_DAILY_TEMPLATE_NAME = "admin_daily_followups";
/** מקור ההודעה ב-Message — מופרד משאר המקורות כדי שלא ייספר בדוחות הקיימים. */
export const ADMIN_DAILY_SOURCE_TYPE = "admin_daily_followups";
/** מקסימום ניסיונות שנכשלו ביום ישראלי אחד; אחריו עוצרים עד היום הבא. */
export const ADMIN_DAILY_MAX_FAILED_ATTEMPTS = 3;

export type AdminDailyWhatsAppResult = {
  sent: boolean;
  reason?: string;
};

/**
 * תאריך "היום" לפי שעון ישראל כמחרוזת `YYYY-MM-DD`.
 * הגבול של "פעם ביום" הוא חצות לפי Asia/Jerusalem (כולל מעבר שעון קיץ/חורף).
 */
export function israelDayKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

type DayMessageRow = { id: string; status: string; createdAt: Date };

/** הודעות התזכורת של יום נתון, ממוינות לפי (createdAt, id) — סדר דטרמיניסטי לכל הריצות. */
async function loadDayMessages(dayKey: string): Promise<DayMessageRow[]> {
  const rows = await prisma.message.findMany({
    where: { sourceType: ADMIN_DAILY_SOURCE_TYPE, sourceId: dayKey },
    select: { id: true, status: true, createdAt: true },
  });
  return [...rows].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)
  );
}

/**
 * שולח לבעלים את התזכורת היומית על מספר המשימות המעקב הפתוחות.
 * @param openTaskCount מספר המשימות הפתוחות (`countOpenAdminTasks()`, לא רק החדשות מהמחזור).
 */
export async function sendDailyAdminWhatsApp(openTaskCount: number): Promise<AdminDailyWhatsAppResult> {
  try {
    if (!(openTaskCount > 0)) {
      return { sent: false, reason: "no_tasks" };
    }

    const to = getAdminWhatsAppRecipient();
    if (!to) {
      console.warn("[followups/admin-whatsapp] לא הוגדר נמען תקין לתזכורת היומית");
      return { sent: false, reason: "no_recipient" };
    }

    const dayKey = israelDayKey();

    // בדיקה מוקדמת: כבר נשלח (או בתהליך) היום / מיצינו ניסיונות כושלים
    const before = await loadDayMessages(dayKey);
    if (before.some((r) => r.status !== "FAILED")) {
      return { sent: false, reason: "already_sent_today" };
    }
    if (before.length >= ADMIN_DAILY_MAX_FAILED_ATTEMPTS) {
      return { sent: false, reason: "retry_limit" };
    }

    // הודעה ללא clientId (לבעלים אין לקוח/ה) וללא מספר הטלפון ב-content
    const message = await prisma.message.create({
      data: {
        clientId: null,
        channel: "whatsapp",
        templateId: null,
        content: { openTaskCount },
        direction: "outbound",
        status: "PENDING",
        sourceType: ADMIN_DAILY_SOURCE_TYPE,
        sourceId: dayKey,
      },
    });

    // בדיקת מירוץ: רק ההודעה הראשונה (שאינה FAILED) של היום ממשיכה לשליחה
    const after = await loadDayMessages(dayKey);
    const winner = after.find((r) => r.status !== "FAILED");
    if (!winner || winner.id !== message.id) {
      await prisma.message.updateMany({
        where: { id: message.id, status: "PENDING" },
        data: { status: "FAILED", errorCode: "duplicate_run", errorMessage: "ריצה מקבילה כבר שלחה את התזכורת היומית" },
      });
      return { sent: false, reason: "duplicate_run" };
    }

    const result = await sendTemplatedMessage({
      to,
      templateName: ADMIN_DAILY_TEMPLATE_NAME,
      values: { openTaskCount: String(openTaskCount) },
      messageId: message.id,
    });

    if (!result.ok) {
      console.warn(`[followups/admin-whatsapp] התזכורת היומית לא נשלחה (קוד: ${result.errorCode})`);
      return { sent: false, reason: result.errorCode };
    }
    return { sent: true };
  } catch {
    // שגיאה בלתי צפויה — לא מדפיסים את השגיאה הגולמית (עלולה להכיל מספר טלפון)
    console.warn("[followups/admin-whatsapp] שגיאה בשליחת התזכורת היומית (ללא PII)");
    return { sent: false, reason: "send_failed" };
  }
}
