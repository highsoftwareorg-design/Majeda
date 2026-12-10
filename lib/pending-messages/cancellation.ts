/**
 * lib/pending-messages/cancellation.ts
 * Task 21.3 — שכבת DB לביטול הודעה ממתינה בודדת (ללא auth(); actorId מועבר מפורש מה-route).
 *
 * ללא שינוי סכמה ומיגרציה: ביטול = שורת `Message` בסטטוס `CANCELED` (ראו constants.ts).
 * פרטיות (SRS §11): אין טלפון, שם או גוף הודעה בשום `data` שנכתב ל-DB; `content` של שורת ביטול
 * מכיל רק מזהה רשומה, startTime (לתורים), canceledBy (מזהה משתמש מערכת) ו-canceledAt.
 * אין לוגים בקובץ זה.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import {
  CANCELED_ERROR_CODE,
  CANCELED_ERROR_MESSAGE,
  CANCELED_STATUS,
  RESTORED_STATUS,
  isValidCancellation,
} from './constants';
import {
  CONFIRMATION_TTL_MS,
  isAppointmentEligible,
} from '@/lib/whatsapp/confirmations';

/** סוגי תזכורת שניתן לבטל בודדת (לפי התור). */
export type ReminderKind = 'reminder_24h' | 'reminder_3h';

/** תבנית WhatsApp לכל סוג תזכורת (זהה ל-lib/whatsapp/reminders.ts). */
const REMINDER_TEMPLATE_IDS: Record<ReminderKind, 'appointment_reminder_24h' | 'appointment_reminder_3h'> = {
  reminder_24h: 'appointment_reminder_24h',
  reminder_3h: 'appointment_reminder_3h',
};

/** תבנית אישור תור (זהה ל-lib/whatsapp/notifications.ts). */
const CONFIRMATION_TEMPLATE_ID = 'appointment_confirmation';

/** תבנית ברירת מחדל למעקב (זהה ל-lib/followups/scheduler.ts). */
const DEFAULT_FOLLOWUP_TEMPLATE_ID = 'post_treatment_followup';

/** תוצאת ביטול — union מפורש. `recordId` = מזהה שורת ה-Message שנוצרה/עודכנה. */
export type PendingCancelResult =
  | { outcome: 'canceled'; recordId: string }
  | { outcome: 'already_canceled' }
  | { outcome: 'not_found' }
  | { outcome: 'not_cancelable' };

function assertActorId(actorId: string): void {
  if (typeof actorId !== 'string' || actorId.trim().length === 0) {
    throw new Error('actorId is required');
  }
}

/** בונה `content` של שורת ביטול (Audit בלי PII). */
function buildCancelContent(
  actorId: string,
  now: Date,
  extra: Record<string, string>
): Prisma.InputJsonObject {
  return {
    ...extra,
    canceledBy: actorId,
    canceledAt: now.toISOString(),
  };
}

/**
 * ביטול תזכורת 24ש'/3ש' של תור.
 * אין שורת Message לתזכורת לפני השליחה, ולכן נוצרת שורת `CANCELED` חדשה.
 * - תור לא קיים → not_found.
 * - תור לא SCHEDULED/CONFIRMED, או התזכורת כבר נשלחה (`reminderXXhSentAt` לא null) → not_cancelable (בלי יצירה).
 * - קיימת שורת ביטול תקפה לאותו תור/תבנית (לפי `isValidCancellation` מול startTime הנוכחי) → already_canceled.
 * - אחרת: שורת `CANCELED` חדשה (גם אחרי שחזור או הזזת תור — שורה חדשה, לא עדכון).
 */
export async function cancelReminder(
  appointmentId: string,
  kind: ReminderKind,
  actorId: string
): Promise<PendingCancelResult> {
  assertActorId(actorId);

  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: {
      id: true,
      clientId: true,
      status: true,
      startTime: true,
      reminder24hSentAt: true,
      reminder3hSentAt: true,
    },
  });

  if (!appointment) return { outcome: 'not_found' };

  if (appointment.status !== 'SCHEDULED' && appointment.status !== 'CONFIRMED') {
    return { outcome: 'not_cancelable' };
  }

  const sentAt = kind === 'reminder_24h' ? appointment.reminder24hSentAt : appointment.reminder3hSentAt;
  if (sentAt !== null) return { outcome: 'not_cancelable' };

  const templateId = REMINDER_TEMPLATE_IDS[kind];

  const existing = await prisma.message.findMany({
    where: {
      sourceType: 'appointment',
      sourceId: appointment.id,
      templateId,
      status: CANCELED_STATUS,
    },
    select: { status: true, content: true },
  });

  if (existing.some((row) => isValidCancellation(row, appointment.startTime))) {
    return { outcome: 'already_canceled' };
  }

  const now = new Date();
  const created = await prisma.message.create({
    data: {
      clientId: appointment.clientId,
      channel: 'whatsapp',
      templateId,
      direction: 'outbound',
      status: CANCELED_STATUS,
      sourceType: 'appointment',
      sourceId: appointment.id,
      errorCode: CANCELED_ERROR_CODE,
      errorMessage: CANCELED_ERROR_MESSAGE,
      content: buildCancelContent(actorId, now, {
        appointmentId: appointment.id,
        startTime: appointment.startTime.toISOString(),
      }),
    },
    select: { id: true },
  });

  return { outcome: 'canceled', recordId: created.id };
}

/**
 * ביטול אישור תור ממתין (שורת `Message` PENDING עם sourceType="appointment").
 * ה-updateMany מותנה ב-PENDING: אם ההודעה כבר נתפסה לשליחה (SENDING) או נשלחה/נסגרה → not_cancelable.
 * `content` מוחלף ב-Audit בלבד (מזהה תור, startTime, canceledBy, canceledAt) — בלי משתני התבנית.
 */
export async function cancelPendingConfirmation(
  messageId: string,
  actorId: string
): Promise<PendingCancelResult> {
  assertActorId(actorId);

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, status: true, sourceType: true, sourceId: true, templateId: true },
  });

  if (!message) return { outcome: 'not_found' };

  if (message.sourceType !== 'appointment' || message.templateId !== CONFIRMATION_TEMPLATE_ID) {
    return { outcome: 'not_cancelable' };
  }

  if (message.status === CANCELED_STATUS) return { outcome: 'already_canceled' };
  if (message.status !== 'PENDING') return { outcome: 'not_cancelable' };

  if (!message.sourceId) return { outcome: 'not_cancelable' };

  const appointment = await prisma.appointment.findUnique({
    where: { id: message.sourceId },
    select: { id: true, startTime: true },
  });

  if (!appointment) return { outcome: 'not_cancelable' };

  const now = new Date();
  const result = await prisma.message.updateMany({
    where: { id: message.id, status: 'PENDING' },
    data: {
      status: CANCELED_STATUS,
      errorCode: CANCELED_ERROR_CODE,
      errorMessage: CANCELED_ERROR_MESSAGE,
      content: buildCancelContent(actorId, now, {
        appointmentId: appointment.id,
        startTime: appointment.startTime.toISOString(),
      }),
    },
  });

  if (result.count === 0) return { outcome: 'not_cancelable' };

  return { outcome: 'canceled', recordId: message.id };
}

/**
 * ביטול מעקב ממתין (FollowUp.status="PENDING" → "CANCELLED") + שורת `CANCELED` לתיעוד.
 * הכול ב-$transaction יחיד. ה-updateMany מותנה ב-PENDING; count=0 → not_cancelable.
 * שורת התיעוד נוצרת עם clientId של המעקב, sourceType="follow_up", sourceId=מזהה המעקב.
 */
export async function cancelFollowUp(followUpId: string, actorId: string): Promise<PendingCancelResult> {
  assertActorId(actorId);

  return prisma.$transaction(async (tx) => {
    const followUp = await tx.followUp.findUnique({
      where: { id: followUpId },
      select: {
        id: true,
        status: true,
        clientId: true,
        rule: { select: { clientTemplateId: true } },
      },
    });

    if (!followUp) return { outcome: 'not_found' } as PendingCancelResult;
    if (followUp.status === 'CANCELLED') return { outcome: 'already_canceled' } as PendingCancelResult;
    if (followUp.status !== 'PENDING') return { outcome: 'not_cancelable' } as PendingCancelResult;

    const updated = await tx.followUp.updateMany({
      where: { id: followUp.id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });

    if (updated.count === 0) return { outcome: 'not_cancelable' } as PendingCancelResult;

    const now = new Date();
    const audit = await tx.message.create({
      data: {
        clientId: followUp.clientId,
        channel: 'whatsapp',
        templateId: followUp.rule?.clientTemplateId ?? DEFAULT_FOLLOWUP_TEMPLATE_ID,
        direction: 'outbound',
        status: CANCELED_STATUS,
        sourceType: 'follow_up',
        sourceId: followUp.id,
        errorCode: CANCELED_ERROR_CODE,
        errorMessage: CANCELED_ERROR_MESSAGE,
        content: buildCancelContent(actorId, now, { followUpId: followUp.id }),
      },
      select: { id: true },
    });

    return { outcome: 'canceled', recordId: audit.id } as PendingCancelResult;
  });
}

// ---------------------------------------------------------------------------
// 21.13 — שחזור ביטול (UPDATE לסטטוס RESTORED, ללא מחיקה; ללא מיגרציה)
// ---------------------------------------------------------------------------

/** חלון שחזור מעקב: מעקב שמועדו עבר יותר מזה לפני השחזור לא משוחזר (מניעת שליחה מיידית של מעקב ישן). */
export const FOLLOWUP_RESTORE_MAX_LAG_MS = 24 * 60 * 60 * 1000;

/** סיבת אי-שחזור (קוד יציב; הטקסט בעברית נמצא ב-route `app/api/pending-messages/restore/route.ts`). */
export type PendingRestoreReason =
  | 'no_active_cancel'
  | 'stale_cancel'
  | 'already_sent'
  | 'appointment_not_eligible'
  | 'confirmation_expired'
  | 'followup_not_system_cancel'
  | 'followup_overdue';

/** תוצאת שחזור. `already_restored` = אין ביטול תקף לשחזור אך יש שחזור קודם (אידמפוטנטי). */
export type PendingRestoreResult =
  | { outcome: 'restored'; restoredCount: number }
  | { outcome: 'already_restored' }
  | { outcome: 'not_found' }
  | { outcome: 'not_restorable'; reason: PendingRestoreReason };

/**
 * בונה `content` לשורה ששוחזרה: שומר את הקיים (startTime/canceledBy/canceledAt) ומוסיף restoredBy/restoredAt.
 * בלי טלפון/גוף הודעה.
 */
function buildRestoreContent(previous: unknown, actorId: string, now: Date): Prisma.InputJsonObject {
  const base =
    previous !== null && typeof previous === 'object' && !Array.isArray(previous)
      ? (previous as Prisma.InputJsonObject)
      : {};
  return { ...base, restoredBy: actorId, restoredAt: now.toISOString() };
}

/**
 * שחזור ביטול תזכורת 24ש'/3ש' של תור.
 * - תור לא קיים → not_found.
 * - אין שורת `CANCELED` תקפה (startTime תואם): אם יש ביטולים מיושנים → stale_cancel; אחרת, אם יש שחזור קודם
 *   (`RESTORED`) → already_restored; אחרת → no_active_cancel.
 * - תזכורת שכבר נשלחה → already_sent. תור שאינו SCHEDULED/CONFIRMED או שהתחיל → appointment_not_eligible.
 * - אחרת: כל שורות `CANCELED` התקפות של המפתח → `RESTORED` (UPDATE; `content` מועשר ב-restoredBy/restoredAt).
 *   שורות מיושנות אינן משתנות (אינן חוסמות ממילא).
 * ביטול חוזר אחרי שחזור = שורת `CANCELED` חדשה (cancelReminder).
 */
export async function restoreReminder(
  appointmentId: string,
  kind: ReminderKind,
  actorId: string,
  now: Date = new Date()
): Promise<PendingRestoreResult> {
  assertActorId(actorId);

  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: {
      id: true,
      status: true,
      startTime: true,
      reminder24hSentAt: true,
      reminder3hSentAt: true,
    },
  });
  if (!appointment) return { outcome: 'not_found' };

  const rows = await prisma.message.findMany({
    where: {
      sourceType: 'appointment',
      sourceId: appointment.id,
      templateId: REMINDER_TEMPLATE_IDS[kind],
      status: { in: [CANCELED_STATUS, RESTORED_STATUS] },
    },
    select: { id: true, status: true, content: true },
  });

  const validRows = rows.filter((row) => isValidCancellation(row, appointment.startTime));

  if (validRows.length === 0) {
    if (rows.some((row) => row.status === CANCELED_STATUS)) return { outcome: 'not_restorable', reason: 'stale_cancel' };
    if (rows.some((row) => row.status === RESTORED_STATUS)) return { outcome: 'already_restored' };
    return { outcome: 'not_restorable', reason: 'no_active_cancel' };
  }

  const sentAt = kind === 'reminder_24h' ? appointment.reminder24hSentAt : appointment.reminder3hSentAt;
  if (sentAt !== null) return { outcome: 'not_restorable', reason: 'already_sent' };

  const isActive =
    (appointment.status === 'SCHEDULED' || appointment.status === 'CONFIRMED') &&
    appointment.startTime.getTime() > now.getTime();
  if (!isActive) return { outcome: 'not_restorable', reason: 'appointment_not_eligible' };

  const restoredCount = await prisma.$transaction(async (tx) => {
    let count = 0;
    for (const row of validRows) {
      const result = await tx.message.updateMany({
        where: { id: row.id, status: CANCELED_STATUS },
        data: {
          status: RESTORED_STATUS,
          content: buildRestoreContent(row.content, actorId, now),
        },
      });
      count += result.count;
    }
    return count;
  });

  if (restoredCount === 0) return { outcome: 'already_restored' };
  return { outcome: 'restored', restoredCount };
}

/**
 * שחזור אישור תור שבוטל (שורת `Message` באותו עצמה: CANCELED → PENDING).
 * - הודעה לא קיימת / לא אישור תור → not_found / no_active_cancel.
 * - כבר PENDING → already_restored (אידמפוטנטי).
 * - לא CANCELED → no_active_cancel.
 * - מעל 24 שעות מיצירת ההודעה (אותו חלון כמו ה-cron) → confirmation_expired.
 * - ביטול מיושן (startTime של הביטול ≠ startTime הנוכחי) → stale_cancel.
 * - התור אינו זכאי לאישור לפי `isAppointmentEligible` (סטטוס/עתיד/טלפון) → appointment_not_eligible.
 * השחזור מנקה errorCode/errorMessage של הביטול ושומר את ה-Audit ב-content (restoredBy/restoredAt).
 */
export async function restorePendingConfirmation(
  messageId: string,
  actorId: string,
  now: Date = new Date()
): Promise<PendingRestoreResult> {
  assertActorId(actorId);

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      status: true,
      sourceType: true,
      sourceId: true,
      templateId: true,
      createdAt: true,
      content: true,
    },
  });
  if (!message) return { outcome: 'not_found' };

  if (message.sourceType !== 'appointment' || message.templateId !== CONFIRMATION_TEMPLATE_ID) {
    return { outcome: 'not_restorable', reason: 'no_active_cancel' };
  }

  if (message.status === 'PENDING') return { outcome: 'already_restored' };
  if (message.status !== CANCELED_STATUS) return { outcome: 'not_restorable', reason: 'no_active_cancel' };

  if (now.getTime() - message.createdAt.getTime() > CONFIRMATION_TTL_MS) {
    return { outcome: 'not_restorable', reason: 'confirmation_expired' };
  }

  if (!message.sourceId) return { outcome: 'not_restorable', reason: 'no_active_cancel' };

  const appointment = await prisma.appointment.findUnique({
    where: { id: message.sourceId },
    select: {
      id: true,
      status: true,
      startTime: true,
      client: { select: { phone: true } },
    },
  });
  if (!appointment) return { outcome: 'not_restorable', reason: 'appointment_not_eligible' };

  if (!isValidCancellation(message, appointment.startTime)) {
    return { outcome: 'not_restorable', reason: 'stale_cancel' };
  }

  if (!isAppointmentEligible(appointment, now)) {
    return { outcome: 'not_restorable', reason: 'appointment_not_eligible' };
  }

  const result = await prisma.message.updateMany({
    where: { id: message.id, status: CANCELED_STATUS },
    data: {
      status: 'PENDING',
      errorCode: null,
      errorMessage: null,
      content: buildRestoreContent(message.content, actorId, now),
    },
  });

  if (result.count === 0) return { outcome: 'already_restored' };
  return { outcome: 'restored', restoredCount: 1 };
}

/**
 * שחזור מעקב שבוטל על ידי המערכת (ביטול דרך `cancelFollowUp`, כלומר יש שורת `CANCELED` של המעקב).
 * מעקב שבוטל מ-AdminTask ("לא מעוניינת") אינו משוחזר → followup_not_system_cancel.
 * - FollowUp לא קיים → not_found. כבר PENDING → already_restored.
 * - לא CANCELLED → no_active_cancel. יש messageId → already_sent.
 * - מועד המעקב עבר יותר מ-`FOLLOWUP_RESTORE_MAX_LAG_MS` → followup_overdue (מניעת שליחה מיידית של מעקב ישן).
 * - אחרת (ב-$transaction יחיד): FollowUp → PENDING (מותנה ב-CANCELLED ו-messageId null) ושורות `CANCELED`
 *   של המעקב → `RESTORED` עם Audit.
 */
export async function restoreFollowUp(
  followUpId: string,
  actorId: string,
  now: Date = new Date()
): Promise<PendingRestoreResult> {
  assertActorId(actorId);

  return prisma.$transaction(async (tx): Promise<PendingRestoreResult> => {
    const followUp = await tx.followUp.findUnique({
      where: { id: followUpId },
      select: { id: true, status: true, scheduledDate: true, messageId: true },
    });
    if (!followUp) return { outcome: 'not_found' };
    if (followUp.status === 'PENDING') return { outcome: 'already_restored' };
    if (followUp.status !== 'CANCELLED') return { outcome: 'not_restorable', reason: 'no_active_cancel' };

    const auditRows = await tx.message.findMany({
      where: {
        sourceType: 'follow_up',
        sourceId: followUp.id,
        status: CANCELED_STATUS,
      },
      select: { id: true, content: true },
    });
    if (auditRows.length === 0) return { outcome: 'not_restorable', reason: 'followup_not_system_cancel' };

    if (followUp.messageId !== null) return { outcome: 'not_restorable', reason: 'already_sent' };

    const lagLimit = now.getTime() - FOLLOWUP_RESTORE_MAX_LAG_MS;
    if (followUp.scheduledDate.getTime() < lagLimit) {
      return { outcome: 'not_restorable', reason: 'followup_overdue' };
    }

    const updated = await tx.followUp.updateMany({
      where: { id: followUp.id, status: 'CANCELLED', messageId: null },
      data: { status: 'PENDING' },
    });
    if (updated.count === 0) return { outcome: 'already_restored' };

    for (const row of auditRows) {
      await tx.message.updateMany({
        where: { id: row.id, status: CANCELED_STATUS },
        data: {
          status: RESTORED_STATUS,
          content: buildRestoreContent(row.content, actorId, now),
        },
      });
    }

    return { outcome: 'restored', restoredCount: auditRows.length };
  });
}
