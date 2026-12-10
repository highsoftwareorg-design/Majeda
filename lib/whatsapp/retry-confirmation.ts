/**
 * lib/whatsapp/retry-confirmation.ts
 * Task 24.7 (d-i) — שליחה חוזרת בטוחה לאישור תור שנכשל (§24).
 *
 * הליבה נקראת מ-`POST /api/appointments/[id]/messages/retry`. כל התנאים נבדקים בשרת:
 *   (א) השורה האחרונה של אישור התור (`appointment_confirmation`) היא FAILED, וקוד השגיאה שלה אינו חסום
 *       (ראו `summarizeAppointmentMessages` / `RETRY_BLOCKED_ERROR_CODES` ב-24.5).
 *   (ב) אין שורת אישור שנוצרה בפחות מ-60 שניות (הגנה מלחיצה כפולה/מירוץ), ובנוסף מניעה במקביל באותו מופע
 *       (סט in-flight בזיכרון). שורה "חיה" שנוצרה אחרי ה-FAILED אינה אפשרית כשה-FAILED הוא האחרון לפי createdAt,
 *       ולכן הבדיקה הנפרדת עליה מכוסה על ידי (א).
 *   (ג) תקרת כשלים: `hasReachedFailedCap` מ-`retry-cap.ts` (MAX_FAILED_ATTEMPTS = 3).
 *   (ד) התור SCHEDULED/CONFIRMED, startTime > now, ולקוחה עם טלפון (`isAppointmentEligible` מ-`confirmations.ts`).
 *
 * ביצוע: קריאה ל-`sendAppointmentConfirmation` הקיים — אין קריאה ישירה ל-Twilio/whatsappService כאן.
 * במצב mock נוצרת שורת MOCK בלבד (דרך `sendTemplatedMessage`). שורת ה-FAILED המקורית נשארת בהיסטוריה.
 *
 * פרטיות: אין לוג; התשובה מכילה רק את סיכום 24.5 (בלי טלפון/תוכן/errorMessage).
 * ידוע (Notes §24): בין הבדיקה ליצירת השורה אין נעילה ב-DB (אין מיגרציה); הסט בזיכרון מכסה מופע יחיד בלבד.
 */

import { prisma } from "@/lib/db/prisma";
import { sendAppointmentConfirmation } from "@/lib/whatsapp/notifications";
import { isAppointmentEligible } from "@/lib/whatsapp/confirmations";
import { hasReachedFailedCap } from "@/lib/whatsapp/retry-cap";
import {
  APPOINTMENT_MESSAGE_TEMPLATE_IDS,
  summarizeAppointmentMessages,
  type AppointmentMessageSummary,
} from "@/lib/messages/appointment-message-status";

/** חלון ההגנה מלחיצה כפולה (מילישניות). */
export const RETRY_COOLDOWN_MS = 60 * 1000;

const CONFIRMATION_TEMPLATE_ID = APPOINTMENT_MESSAGE_TEMPLATE_IDS.confirmation;

export const RETRY_MESSAGES = {
  notFound: "תור לא נמצא",
  notEligible: "לא ניתן לשלוח אישור לתור זה (התור כבר התחיל או אינו פעיל)",
  noPhone: "ללקוחה אין מספר טלפון — לא ניתן לשלוח אישור",
  noFailedConfirmation: "אין אישור כושל לשליחה חוזרת לתור זה",
  blockedErrorCode: "לא ניתן לשלוח שוב את האישור לתור זה",
  cooldown: "האישור נשלח זה עתה — נא להמתין רגע ולבדוק שוב",
  capReached: "הגעת למספר הניסיונות המרבי לאישור תור זה",
  inFlight: "שליחה חוזרת לתור זה כבר מתבצעת",
  sendFailed: "אירעה שגיאה בשליחה חוזרת — נא לנסות שוב",
} as const;

export type RetryConfirmationResult =
  | { ok: true; summary: AppointmentMessageSummary }
  | { ok: false; status: 404 | 409 | 422 | 500; error: string };

/** מזהי תורים שיש להם שליחה חוזרת בעיצומה במופע הנוכחי (הגנה מלחיצה כפולה במקביל). */
const inFlight = new Set<string>();

/** כל שורות ההודעות של התור, מהחדשה לישנה — ללא תוכן/טלפון. */
async function loadAppointmentRows(appointmentId: string) {
  return prisma.message.findMany({
    where: { sourceType: "appointment", sourceId: appointmentId },
    orderBy: { createdAt: "desc" },
    select: {
      templateId: true,
      status: true,
      errorCode: true,
      createdAt: true,
    },
  });
}

export async function retryAppointmentConfirmation(
  appointmentId: string,
  now: Date,
): Promise<RetryConfirmationResult> {
  if (inFlight.has(appointmentId)) {
    return { ok: false, status: 409, error: RETRY_MESSAGES.inFlight };
  }

  inFlight.add(appointmentId);
  try {
    // (ד) זכאות התור ולקוחה עם טלפון
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      select: {
        status: true,
        startTime: true,
        client: { select: { phone: true } },
      },
    });
    if (!appointment) {
      return { ok: false, status: 404, error: RETRY_MESSAGES.notFound };
    }
    if (!isAppointmentEligible(appointment, now)) {
      if (!appointment.client?.phone) {
        return { ok: false, status: 422, error: RETRY_MESSAGES.noPhone };
      }
      return { ok: false, status: 422, error: RETRY_MESSAGES.notEligible };
    }

    // (א) השורה האחרונה של האישור חייבת להיות FAILED, וקוד השגיאה שלה ניתן לניסיון חוזר
    const allRows = await loadAppointmentRows(appointmentId);
    const confirmationRows = allRows.filter((row) => row.templateId === CONFIRMATION_TEMPLATE_ID);
    const latest = confirmationRows[0];
    if (!latest || latest.status !== "FAILED") {
      return { ok: false, status: 409, error: RETRY_MESSAGES.noFailedConfirmation };
    }
    const confirmationBefore = summarizeAppointmentMessages(confirmationRows, now).confirmation;
    if (confirmationBefore.state !== "failed") {
      return { ok: false, status: 409, error: RETRY_MESSAGES.noFailedConfirmation };
    }
    if (!confirmationBefore.retryable) {
      return { ok: false, status: 422, error: RETRY_MESSAGES.blockedErrorCode };
    }

    // (ב) הגנת חלון זמן: אין שורת אישור שנוצרה בפחות מ-60 שניות
    const cooldownSince = now.getTime() - RETRY_COOLDOWN_MS;
    if (confirmationRows.some((row) => row.createdAt.getTime() > cooldownSince)) {
      return { ok: false, status: 409, error: RETRY_MESSAGES.cooldown };
    }

    // (ג) תקרת כשלים
    const capReached = await hasReachedFailedCap({
      sourceType: "appointment",
      sourceId: appointmentId,
      templateId: CONFIRMATION_TEMPLATE_ID,
    });
    if (capReached) {
      return { ok: false, status: 409, error: RETRY_MESSAGES.capReached };
    }

    // ביצוע: השליחה הקיימת (יוצרת Message חדשה ושולחת דרך sendTemplatedMessage)
    try {
      await sendAppointmentConfirmation(appointmentId);
    } catch {
      // ללא פירוט השגיאה (עלולה להכיל נתוני לקוח)
      return { ok: false, status: 500, error: RETRY_MESSAGES.sendFailed };
    }

    const updatedRows = await loadAppointmentRows(appointmentId);
    return { ok: true, summary: summarizeAppointmentMessages(updatedRows, new Date()) };
  } finally {
    inFlight.delete(appointmentId);
  }
}
