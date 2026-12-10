/**
 * lib/whatsapp/confirmations.ts
 * Task 17.5 (D2) — אישור תור שנוצר בשעות שקט/שבת לא נשאר PENDING לנצח.
 *
 * שלב cron נפרד (נקרא מ-app/api/cron/run/route.ts אחרי sendReminders3h). ה-Message של האישור נשאר PENDING
 * כש-sendAppointmentConfirmation נקרא בשעות שקט/שבת; שלב זה שולח אותו בריצה הראשונה שמותר לשלוח בה,
 * או סוגר אותו כ-FAILED אם התור כבר לא זכאי / האישור פג.
 *
 * סדר ההחלטה (ללא גישת DB בשעות שקט/שבת):
 *  0. `isQuietHour(now) || isShabbat(now)` → `{ sent:0, skipped:"not_allowed_now" }`.
 *  1. הודעות PENDING מעל 24 שעות → FAILED `confirmation_expired` (ללא שליחה).
 *  2. עד BATCH_SIZE הודעות PENDING מ-24 השעות האחרונות (createdAt asc), עם התור והלקוח/ה:
 *     - תור חסר / לא SCHEDULED|CONFIRMED / התחיל (startTime <= now) / ללא טלפון → FAILED `appointment_not_eligible`.
 *     - claim אטומי: `updateMany({ where:{ id, status:"PENDING" }, data:{ status:"SENDING" } })`; count=0 → דילוג
 *       (ריצה מקבילה תפסה את ההודעה).
 *     - CLINIC_ADDRESS חסר → אותו Message ל-FAILED `missing_clinic_address` (בלי יצירת שורה חדשה).
 *     - אחרת: `sendTemplatedMessage` עם `buildAppointmentTemplateValues` (אותו עזר כמו sendAppointmentConfirmation).
 *       כשל שליחה נשאר FAILED סופית (ללא ניסיון חוזר).
 *
 * 17.8 (D5): במצב mock (WHATSAPP_MODE !== "real") השלב יוצא בלי גישה ל-DB — לא שולחים, לא משנים סטטוס,
 * ולא סוגרים כפג-תוקף. כך אישור שנוצר בשעות שקט במצב mock נשאר PENDING ולא "נצרך".
 *
 * 17.5 race (נסגר ב-17.8): `sendAppointmentConfirmation` יוצר PENDING ושולח מיד ב-after(). המועמדים לשלב זה
 * הם רק PENDING שנוצרו לפחות לפני MIN_MESSAGE_AGE_MS (5 דקות) — כך ריצת cron לא תופסת הודעה שה-after() עדיין
 * שולח (שליחה רגילה מסתיימת בשניות). ה-claim האטומי נשאר כהגנה נוספת מפני ריצות cron מקבילות.
 *
 * פרטיות: אין לוגים של טלפון, שם או גוף הודעה.
 * ללא שינוי סכמה: סטטוסים קיימים בלבד (PENDING/SENDING/FAILED), קודי שגיאה ייעודיים ב-errorCode.
 */

import { prisma } from "@/lib/db/prisma";
import { isQuietHour, isShabbat } from "@/lib/whatsapp/quiet-hours";
import {
  getClinicAddress,
  sendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE,
  MISSING_CLINIC_ADDRESS_MESSAGE,
} from "@/lib/whatsapp/send-with-template";
import { buildAppointmentTemplateValues } from "@/lib/whatsapp/template-values";
import { isRealMode } from "@/lib/whatsapp/mode";

const TEMPLATE_NAME = "appointment_confirmation";
/** מקסימום הודעות לריצה (הגבלת עומס/זמן ריצה ב-cron). */
const BATCH_SIZE = 50;
/** אישור תור שמעבר לחלון זה נסגר כפג תוקף (בלי שליחה). */
export const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * גיל מינימלי למועמד לשלב ה-cron (17.5 race → 17.8): PENDING צעיר מזה עשוי להיות בשליחה פעילה ב-after().
 */
export const MIN_MESSAGE_AGE_MS = 5 * 60 * 1000;
/** סטטוסי תור שמותר לשלוח להם אישור. */
const ELIGIBLE_APPOINTMENT_STATUSES: readonly string[] = ["SCHEDULED", "CONFIRMED"];

/** קודי שגיאה ייעודיים (נשמרים ב-Message.errorCode; בלי ערך סטטוס חדש). */
export const APPOINTMENT_NOT_ELIGIBLE_CODE = "appointment_not_eligible";
export const APPOINTMENT_NOT_ELIGIBLE_MESSAGE = "התור אינו זכאי לאישור (בוטל, התחיל או חסר טלפון)";
export const CONFIRMATION_EXPIRED_CODE = "confirmation_expired";
export const CONFIRMATION_EXPIRED_MESSAGE = "אישור התור פג תוקף (מעל 24 שעות מיצירתו)";
const SEND_ERROR_CODE = "send_error";
const SEND_ERROR_MESSAGE = "שגיאה בלתי צפויה בשליחת אישור התור";

export interface PendingConfirmationsResult {
  sent: number;
  skipped: number | "not_allowed_now" | "mock_mode";
}

/**
 * תנאי ה-Message הממתין לאישור תור (אותו סינון לשאילתות הפג-תוקף והמועמדים).
 * 21.5: אין הכללה של CANCELED/RESTORED — `status: "PENDING"` בלבד, לכן ביטול ידני (CANCELED) לא נתפס
 * כאישור ממתין ולא נדרס ל-FAILED בסגירת פג-תוקף. אישור ששוחזר חוזר ל-PENDING ונתפס כרגיל.
 */
const PENDING_CONFIRMATION_WHERE = {
  sourceType: "appointment",
  templateId: TEMPLATE_NAME,
  direction: "outbound",
  status: "PENDING",
} as const;

/** בודק זכאות התור לאישור (סטטוס, עתידיות, טלפון). מיוצא ל-21.13 (שחזור אישור). */
export function isAppointmentEligible(
  appointment: { status: string; startTime: Date; client: { phone: string | null } | null },
  now: Date,
): boolean {
  return (
    ELIGIBLE_APPOINTMENT_STATUSES.includes(appointment.status) &&
    appointment.startTime.getTime() > now.getTime() &&
    !!appointment.client?.phone
  );
}

/**
 * שולח אישורי תור ממתינים (PENDING) שנוצרו בשעות שקט/שבת, כשמותר לשלוח כעת.
 * לא זורק על כשל של הודעה בודדת (נרשם FAILED ומשיכים הלאה).
 */
export async function sendPendingAppointmentConfirmations(
  now: Date = new Date(),
): Promise<PendingConfirmationsResult> {
  // 0. שעות שקט / שבת — יוצאים בלי גישה ל-DB
  if (isQuietHour(now) || isShabbat(now)) {
    return { sent: 0, skipped: "not_allowed_now" };
  }
  // 17.8 (mock): לא נוגעים ב-PENDING בכלל (בלי שליחה, בלי פג תוקף, בלי DB)
  if (!isRealMode()) {
    return { sent: 0, skipped: "mock_mode" };
  }

  // 1. אישורים שמעבר ל-24 שעות — נסגרים כפג תוקף (בלי שליחה)
  const expiredBefore = new Date(now.getTime() - CONFIRMATION_TTL_MS);
  const expired = await prisma.message.updateMany({
    where: { ...PENDING_CONFIRMATION_WHERE, createdAt: { lt: expiredBefore } },
    data: {
      status: "FAILED",
      errorCode: CONFIRMATION_EXPIRED_CODE,
      errorMessage: CONFIRMATION_EXPIRED_MESSAGE,
    },
  });

  // 2. מועמדים: PENDING מ-24 השעות האחרונות, שלא צעירים מ-MIN_MESSAGE_AGE_MS (17.5 race, 17.8)
  const youngestEligibleBefore = new Date(now.getTime() - MIN_MESSAGE_AGE_MS);
  const candidates = await prisma.message.findMany({
    where: {
      ...PENDING_CONFIRMATION_WHERE,
      createdAt: { gte: expiredBefore, lte: youngestEligibleBefore },
    },
    orderBy: { createdAt: "asc" },
    take: BATCH_SIZE,
  });

  let sent = 0;
  let skipped = expired.count;
  if (candidates.length === 0) {
    return { sent, skipped };
  }

  // התורים נטענים לפי sourceId (אין relation בין Message לתור)
  const appointmentIds = candidates
    .map((m) => m.sourceId)
    .filter((id): id is string => !!id);
  const appointments = await prisma.appointment.findMany({
    where: { id: { in: appointmentIds } },
    include: { client: true, treatment: true },
  });
  const appointmentById = new Map(appointments.map((a) => [a.id, a]));
  const clinicAddress = getClinicAddress();

  for (const message of candidates) {
    const appointment = message.sourceId ? appointmentById.get(message.sourceId) : undefined;

    // 2א. תור לא זכאי — סגירה כ-FAILED (לא נשלח)
    if (!appointment || !isAppointmentEligible(appointment, now)) {
      await prisma.message.updateMany({
        where: { id: message.id, status: "PENDING" },
        data: {
          status: "FAILED",
          errorCode: APPOINTMENT_NOT_ELIGIBLE_CODE,
          errorMessage: APPOINTMENT_NOT_ELIGIBLE_MESSAGE,
        },
      });
      skipped++;
      continue;
    }

    // 2ב. claim אטומי על ה-Message — ריצה מקבילה שתפסה קודם → דילוג
    const claim = await prisma.message.updateMany({
      where: { id: message.id, status: "PENDING" },
      data: { status: "SENDING" },
    });
    if (claim.count === 0) {
      skipped++;
      continue;
    }

    try {
      // 2ג. כתובת מרפאה חסרה — אותו Message נסגר (לא נוצרת שורה חדשה)
      if (!clinicAddress) {
        await prisma.message.updateMany({
          where: { id: message.id, status: "SENDING" },
          data: {
            status: "FAILED",
            errorCode: MISSING_CLINIC_ADDRESS_CODE,
            errorMessage: MISSING_CLINIC_ADDRESS_MESSAGE,
          },
        });
        skipped++;
        continue;
      }

      // 2ד. שליחה דרך העזר המאוחד (כמו sendAppointmentConfirmation)
      const result = await sendTemplatedMessage({
        to: appointment.client!.phone!,
        templateName: TEMPLATE_NAME,
        values: buildAppointmentTemplateValues(
          {
            clientFirstName: appointment.client!.firstName,
            treatmentName: appointment.treatment?.name,
            startTime: appointment.startTime,
          },
          clinicAddress,
        ),
        messageId: message.id,
        clientId: appointment.client!.id,
      });
      if (result.ok) {
        sent++;
      } else {
        skipped++;
      }
    } catch {
      // שגיאה בלתי צפויה (למשל DB): לא משאירים SENDING תקוע; בלי PII בלוג
      await prisma.message
        .updateMany({
          where: { id: message.id, status: "SENDING" },
          data: { status: "FAILED", errorCode: SEND_ERROR_CODE, errorMessage: SEND_ERROR_MESSAGE },
        })
        .catch(() => undefined);
      console.warn("[whatsapp/confirmations] שליחת אישור תור נכשלה (ללא PII)");
      skipped++;
    }
  }

  return { sent, skipped };
}
