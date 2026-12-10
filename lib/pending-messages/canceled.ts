/**
 * lib/pending-messages/canceled.ts
 * Task 21.14 — רשימת "ביטולים" (קריאה בלבד, ללא כתיבה ו-ללא auth()).
 *
 * מציגה שורות `CANCELED` **תקפות** מ-30 הימים האחרונים (לפי `createdAt`):
 * - תזכורות 24ש'/3ש' ואישורי תור (sourceType="appointment") — תקף לפי `isValidCancellation` מול startTime הנוכחי;
 * - מעקבים (sourceType="follow_up") — תקף כשהמעקב עדיין `CANCELLED` (ביטול דרך המערכת).
 * שורות מיושנות (הועברו) ו-`RESTORED` אינן מוצגות. ביטולי קמפיין אינם ברשימה (אין שורת Message).
 *
 * לכל שורה נקבע `canRestore` לפי אותם תנאים של 21.13 (`restoreReminder` / `restorePendingConfirmation` /
 * `restoreFollowUp`), כדי שהכפתור יוצג רק כשהשחזור צפוי להצליח; אחרת מוצגת סיבה בעברית.
 *
 * פרטיות (SRS §11): אין טלפון ב-select (הסינון "יש טלפון" נעשה ב-`where`), אין גוף הודעה, ואין `canceledBy`
 * ב-DTO. שם לקוחה בלבד. ללא לוגים.
 */

import { prisma } from '@/lib/db/prisma';
import {
  CANCELED_STATUS,
  PENDING_KIND_LABELS,
  buildPendingKey,
  isValidCancellation,
  type PendingMessageKind,
} from './constants';
import { FOLLOWUP_RESTORE_MAX_LAG_MS } from './cancellation';
import { appointmentRelatedLabel, formatClientName } from './list';

/** חלון הצגת ביטולים (ימים אחורה). */
export const CANCELED_LOOKBACK_DAYS = 30;

/** תקרת השורות המוחזרות. */
export const CANCELED_ROWS_LIMIT = 200;

/** תקרת שורות הודעה הנשלפות (לפני סינון התקפות). */
const CANCELED_MESSAGE_FETCH_LIMIT = 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

const TEMPLATE_24H = 'appointment_reminder_24h';
const TEMPLATE_3H = 'appointment_reminder_3h';
const TEMPLATE_CONFIRMATION = 'appointment_confirmation';

const ELIGIBLE_APPOINTMENT_STATUSES = ['SCHEDULED', 'CONFIRMED'] as const;

/** סיבות אי-שחזור בעברית (מוצגות ליד השורה, ללא כפתור). */
export const CANCELED_BLOCKED_TEXT = {
  reminderSent: 'התזכורת כבר נשלחה ולכן אינה ניתנת לשחזור',
  appointmentInactive: 'התור כבר התחיל או בוטל ולכן אינו ניתן לשחזור',
  confirmationExpired: 'אישור התור פג תוקף (מעל 24 שעות מיצירתו) ולכן אינו ניתן לשחזור',
  followUpSent: 'המעקב כבר נשלח ולכן אינו ניתן לשחזור',
  followUpOverdue: 'מועד המעקב עבר לפני יותר מ-24 שעות ולכן אינו ניתן לשחזור',
} as const;

export type CanceledMessageKind = Extract<
  PendingMessageKind,
  'reminder_24h' | 'reminder_3h' | 'confirmation' | 'followup'
>;

/** שורת ביטול לתצוגה (DTO). אסור שיכיל טלפון או מזהה מבצע. */
export interface CanceledMessageRow {
  /** מפתח יציב `kind:id` (זהה למפתח ב-GET /api/pending-messages ולפענוח ב-restore). */
  key: string;
  kind: CanceledMessageKind;
  clientId: string | null;
  /** שם פרטי + משפחה בלבד. */
  clientName: string;
  /** תווית סוג בעברית. */
  typeLabel: string;
  /** פירוט קשור, למשל "תור: <טיפול> · dd/MM HH:mm" או "מעקב אחרי: <טיפול>". */
  relatedLabel: string;
  /** המועד המקורי (ISO): מועד התור, או מועד המעקב. */
  originalAt: string;
  /** מועד הביטול (ISO) מתוך ה-Audit, אחרת מועד יצירת השורה. */
  canceledAt: string;
  /** האם ניתן לשחזר בלחיצה (כפתור "שחזור"). */
  canRestore: boolean;
  /** סיבה בעברית לכך שאין שחזור (כש-`canRestore` = false). */
  restoreBlockedText?: string;
}

export interface CanceledMessagesResult {
  rows: CanceledMessageRow[];
  /** true כשיש יותר מ-CANCELED_ROWS_LIMIT שורות (הרשימה נחתכה). */
  truncated: boolean;
}

/** עזר טהור: קורא `canceledAt` מה-Audit (ISO) או נופל למועד היצירה. */
function readCanceledAt(content: unknown, fallback: Date): string {
  if (content !== null && typeof content === 'object' && !Array.isArray(content)) {
    const value = (content as Record<string, unknown>).canceledAt;
    if (typeof value === 'string' && !Number.isNaN(new Date(value).getTime())) return value;
  }
  return fallback.toISOString();
}

/** עזר טהור: מיפוי templateId לסוג תזכורת/אישור. */
function reminderKindFor(templateId: string | null): 'reminder_24h' | 'reminder_3h' | 'confirmation' | null {
  if (templateId === TEMPLATE_24H) return 'reminder_24h';
  if (templateId === TEMPLATE_3H) return 'reminder_3h';
  if (templateId === TEMPLATE_CONFIRMATION) return 'confirmation';
  return null;
}

/**
 * רשימת הביטולים התקפים מ-30 הימים האחרונים (קריאה בלבד).
 * `now` מועבר מבחוץ כדי לאפשר בדיקות עם שעון קבוע.
 */
export async function getCanceledMessages(now: Date = new Date()): Promise<CanceledMessagesResult> {
  const since = new Date(now.getTime() - CANCELED_LOOKBACK_DAYS * DAY_MS);

  // ── שלב 1: שורות ביטול (ממוין מהחדש לישן) ──
  const cancelRows = await prisma.message.findMany({
    where: {
      status: CANCELED_STATUS,
      createdAt: { gte: since },
      OR: [
        {
          sourceType: 'appointment',
          templateId: { in: [TEMPLATE_24H, TEMPLATE_3H, TEMPLATE_CONFIRMATION] },
        },
        { sourceType: 'follow_up' },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: CANCELED_MESSAGE_FETCH_LIMIT,
    select: {
      id: true,
      sourceType: true,
      sourceId: true,
      templateId: true,
      status: true,
      createdAt: true,
      content: true,
    },
  });

  const apptIds = [
    ...new Set(
      cancelRows
        .filter((m) => m.sourceType === 'appointment' && m.sourceId !== null)
        .map((m) => m.sourceId as string),
    ),
  ];
  const followUpIds = [
    ...new Set(
      cancelRows
        .filter((m) => m.sourceType === 'follow_up' && m.sourceId !== null)
        .map((m) => m.sourceId as string),
    ),
  ];

  // ── שלב 2: נתונים משלימים (batch, ללא N+1; בלי טלפון ב-select) ──
  const [appointments, followUps] = await Promise.all([
    apptIds.length === 0
      ? Promise.resolve([])
      : prisma.appointment.findMany({
          where: { id: { in: apptIds }, client: { phone: { not: '' } } },
          select: {
            id: true,
            clientId: true,
            status: true,
            startTime: true,
            reminder24hSentAt: true,
            reminder3hSentAt: true,
            treatment: { select: { name: true } },
            client: { select: { firstName: true, lastName: true } },
          },
        }),
    followUpIds.length === 0
      ? Promise.resolve([])
      : prisma.followUp.findMany({
          where: { id: { in: followUpIds } },
          select: {
            id: true,
            clientId: true,
            status: true,
            scheduledDate: true,
            messageId: true,
            client: { select: { firstName: true, lastName: true } },
            rule: { select: { treatment: { select: { name: true } } } },
          },
        }),
  ]);

  const apptById = new Map(appointments.map((a) => [a.id, a]));
  const followUpById = new Map(followUps.map((f) => [f.id, f]));

  // ── שלב 3: חישוב השורות (ללא קריאות DB) ──
  const seenKeys = new Set<string>();
  const rows: CanceledMessageRow[] = [];

  for (const msg of cancelRows) {
    if (msg.sourceId === null) continue;

    // (א) מעקב שבוטל דרך המערכת
    if (msg.sourceType === 'follow_up') {
      const fu = followUpById.get(msg.sourceId);
      if (!fu || fu.status !== 'CANCELLED') continue;

      const key = buildPendingKey('followup', fu.id);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      let blocked: string | null = null;
      if (fu.messageId !== null) blocked = CANCELED_BLOCKED_TEXT.followUpSent;
      else if (fu.scheduledDate.getTime() < now.getTime() - FOLLOWUP_RESTORE_MAX_LAG_MS) {
        blocked = CANCELED_BLOCKED_TEXT.followUpOverdue;
      }

      rows.push({
        key,
        kind: 'followup',
        clientId: fu.clientId,
        clientName: formatClientName(fu.client),
        typeLabel: PENDING_KIND_LABELS.followup,
        relatedLabel: `מעקב אחרי: ${fu.rule?.treatment.name ?? 'טיפול'}`,
        originalAt: fu.scheduledDate.toISOString(),
        canceledAt: readCanceledAt(msg.content, msg.createdAt),
        canRestore: blocked === null,
        ...(blocked !== null ? { restoreBlockedText: blocked } : {}),
      });
      continue;
    }

    // (ב) תזכורת / אישור תור
    const kind = reminderKindFor(msg.templateId);
    if (kind === null) continue;

    const apt = apptById.get(msg.sourceId);
    if (!apt) continue;
    // ביטול מיושן (התור הועבר) אינו מוצג
    if (!isValidCancellation(msg, apt.startTime)) continue;

    const key = buildPendingKey(kind, kind === 'confirmation' ? msg.id : apt.id);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const appointmentActive =
      (ELIGIBLE_APPOINTMENT_STATUSES as readonly string[]).includes(apt.status) &&
      apt.startTime.getTime() > now.getTime();

    let blocked: string | null = null;
    if (kind === 'confirmation') {
      if (now.getTime() - msg.createdAt.getTime() > CONFIRMATION_TTL_MS) {
        blocked = CANCELED_BLOCKED_TEXT.confirmationExpired;
      } else if (!appointmentActive) {
        blocked = CANCELED_BLOCKED_TEXT.appointmentInactive;
      }
    } else {
      const sentAt = kind === 'reminder_24h' ? apt.reminder24hSentAt : apt.reminder3hSentAt;
      if (sentAt !== null) blocked = CANCELED_BLOCKED_TEXT.reminderSent;
      else if (!appointmentActive) blocked = CANCELED_BLOCKED_TEXT.appointmentInactive;
    }

    rows.push({
      key,
      kind,
      clientId: apt.clientId,
      clientName: formatClientName(apt.client),
      typeLabel: PENDING_KIND_LABELS[kind],
      relatedLabel: appointmentRelatedLabel(apt.treatment?.name, apt.startTime),
      originalAt: apt.startTime.toISOString(),
      canceledAt: readCanceledAt(msg.content, msg.createdAt),
      canRestore: blocked === null,
      ...(blocked !== null ? { restoreBlockedText: blocked } : {}),
    });
  }

  const truncated = rows.length > CANCELED_ROWS_LIMIT;
  return {
    rows: truncated ? rows.slice(0, CANCELED_ROWS_LIMIT) : rows,
    truncated,
  };
}
