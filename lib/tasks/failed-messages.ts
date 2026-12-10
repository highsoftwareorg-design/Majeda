/**
 * lib/tasks/failed-messages.ts
 * Task 24.10 (d-iii) — משימות "הודעות שנכשלו" לאישור תור / תזכורת 24ש' / תזכורת 3ש'.
 *
 * מימוש נגזר בלבד (ללא שינוי סכמה, ללא כתיבה ל-DB): הרשומה נגזרת משורות `Message` בסטטוס FAILED.
 * כשההודעה נשלחת בהצלחה מאוחר יותר (או נוצרת שורה לא-FAILED מאוחרת), המשימה נעלמת מעצמה.
 * ראו OQ-24.1 ב-PLAN.md.
 *
 * פרטיות: הפלט מכיל רק מזהים, שם לקוחה (פרטי + משפחה), תווית סוג ההודעה ומועד התור/הכשל.
 * לא מוחזרים טלפון, תוכן הודעה, `errorMessage` או `errorCode` גולמי.
 */

import { prisma } from '@/lib/db/prisma';
import { getMessageKindLabel } from '@/lib/messages/labels';
import {
  APPOINTMENT_MESSAGE_TEMPLATE_IDS,
  RETRY_BLOCKED_ERROR_CODES,
  type AppointmentMessageKind,
} from '@/lib/messages/appointment-message-status';

/** חלון הזמן לחיפוש כשלים (שבעה ימים אחורה). */
export const FAILED_MESSAGE_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

/** סטטוסי התור שעבורם עדיין יש טעם בהודעה שנכשלה. */
const OPEN_APPOINTMENT_STATUSES = ['SCHEDULED', 'CONFIRMED'] as const;

const TEMPLATE_IDS = Object.values(APPOINTMENT_MESSAGE_TEMPLATE_IDS);

const KIND_BY_TEMPLATE: Record<string, AppointmentMessageKind> = {
  [APPOINTMENT_MESSAGE_TEMPLATE_IDS.confirmation]: 'confirmation',
  [APPOINTMENT_MESSAGE_TEMPLATE_IDS.reminder24h]: 'reminder24h',
  [APPOINTMENT_MESSAGE_TEMPLATE_IDS.reminder3h]: 'reminder3h',
};

/** שדות ה-`Message` הנחוצים לחישוב (מצומצם — בלי content/טלפון). */
export interface FailedMessageRow {
  sourceType: string | null;
  sourceId: string | null;
  templateId: string | null;
  status: string;
  errorCode: string | null;
  createdAt: Date;
}

/** שדות התור הנחוצים לחישוב. */
export interface FailedMessageAppointment {
  id: string;
  status: string;
  startTime: Date;
  clientId: string;
  client: { firstName: string; lastName: string };
}

export interface FailedMessageTask {
  /** מפתח יציב: `${appointmentId}:${kind}` (דה-דופליקציה לפי תור וסוג הודעה). */
  key: string;
  appointmentId: string;
  clientId: string;
  /** שם הלקוחה (פרטי + משפחה) — ה-PII היחיד בפלט. */
  clientName: string;
  kind: AppointmentMessageKind;
  /** תווית סוג ההודעה בעברית (מ-`getMessageKindLabel`). */
  kindLabel: string;
  /** מועד התור. */
  appointmentStartTime: Date;
  /** מועד הכשל האחרון של ההודעה. */
  failedAt: Date;
}

/**
 * חישוב טהור: מקבל שורות `Message` (חלון הזמן) ותורים רלוונטיים, ומחזיר את המשימות הפתוחות.
 *
 * כללים:
 *   - רק sourceType='appointment' ותבנית מתוך {אישור, 24ש', 3ש'}.
 *   - לכל (sourceId, סוג) — השורה האחרונה ב-FAILED; אם יש אחריה שורה לא-FAILED → נפתר, לא מוצג.
 *   - קוד שגיאה מקבוצת RETRY_BLOCKED_ERROR_CODES (הכשל האחרון) → לא מוצג (אינו "דורש פעולה").
 *   - התור חייב להיות SCHEDULED/CONFIRMED ו-startTime > now.
 *   - כשל מחוץ לחלון שבעה הימים → לא מוצג.
 */
export function deriveFailedMessageTasks(
  messages: readonly FailedMessageRow[],
  appointments: readonly FailedMessageAppointment[],
  now: Date,
): FailedMessageTask[] {
  const nowMs = now.getTime();
  const windowStartMs = nowMs - FAILED_MESSAGE_LOOKBACK_MS;

  const appointmentById = new Map<string, FailedMessageAppointment>();
  for (const appt of appointments) {
    if (!(OPEN_APPOINTMENT_STATUSES as readonly string[]).includes(appt.status)) continue;
    if (appt.startTime.getTime() <= nowMs) continue;
    appointmentById.set(appt.id, appt);
  }

  // קיבוץ לפי (sourceId, templateId): לכל קבוצה נשמרת השורה האחרונה וה-FAILED האחרון.
  const latestAny = new Map<string, FailedMessageRow>();
  const latestFailed = new Map<string, FailedMessageRow>();

  for (const row of messages) {
    if (row.sourceType !== 'appointment') continue;
    if (!row.sourceId || !row.templateId) continue;
    if (!Object.prototype.hasOwnProperty.call(KIND_BY_TEMPLATE, row.templateId)) continue;

    const key = `${row.sourceId}|${row.templateId}`;
    const prevAny = latestAny.get(key);
    if (!prevAny || row.createdAt.getTime() >= prevAny.createdAt.getTime()) {
      latestAny.set(key, row);
    }
    if (row.status === 'FAILED') {
      const prevFailed = latestFailed.get(key);
      if (!prevFailed || row.createdAt.getTime() >= prevFailed.createdAt.getTime()) {
        latestFailed.set(key, row);
      }
    }
  }

  const tasks: FailedMessageTask[] = [];

  for (const [key, failed] of latestFailed) {
    const anyRow = latestAny.get(key);
    // שורה לא-FAILED מאוחרת מהכשל האחרון → נפתר.
    if (anyRow && anyRow.status !== 'FAILED' && anyRow.createdAt.getTime() > failed.createdAt.getTime()) {
      continue;
    }
    const failedAtMs = failed.createdAt.getTime();
    if (failedAtMs < windowStartMs) continue;
    if (failed.errorCode !== null && RETRY_BLOCKED_ERROR_CODES.includes(failed.errorCode)) continue;

    const appointment = appointmentById.get(failed.sourceId as string);
    if (!appointment) continue;

    const kind = KIND_BY_TEMPLATE[failed.templateId as string];
    tasks.push({
      key: `${appointment.id}:${kind}`,
      appointmentId: appointment.id,
      clientId: appointment.clientId,
      clientName: `${appointment.client.firstName} ${appointment.client.lastName}`.trim(),
      kind,
      kindLabel: getMessageKindLabel({ templateId: failed.templateId, sourceType: 'appointment' }),
      appointmentStartTime: appointment.startTime,
      failedAt: failed.createdAt,
    });
  }

  return tasks.sort((a, b) => a.appointmentStartTime.getTime() - b.appointmentStartTime.getTime());
}

/**
 * שליפה מה-DB (קריאה בלבד) + חישוב נגזר. בלי כתיבה, בלי לוגים.
 */
export async function getFailedMessageTasks(now: Date = new Date()): Promise<FailedMessageTask[]> {
  const since = new Date(now.getTime() - FAILED_MESSAGE_LOOKBACK_MS);

  const messages = await prisma.message.findMany({
    where: {
      sourceType: 'appointment',
      templateId: { in: TEMPLATE_IDS },
      createdAt: { gte: since },
    },
    select: { sourceType: true, sourceId: true, templateId: true, status: true, errorCode: true, createdAt: true },
  });

  const failedSourceIds = [
    ...new Set(
      messages.filter((m) => m.status === 'FAILED' && m.sourceId).map((m) => m.sourceId as string),
    ),
  ];
  if (failedSourceIds.length === 0) return [];

  const appointments = await prisma.appointment.findMany({
    where: {
      id: { in: failedSourceIds },
      status: { in: [...OPEN_APPOINTMENT_STATUSES] },
      startTime: { gt: now },
    },
    select: {
      id: true,
      status: true,
      startTime: true,
      clientId: true,
      client: { select: { firstName: true, lastName: true } },
    },
  });

  return deriveFailedMessageTasks(messages, appointments, now);
}
