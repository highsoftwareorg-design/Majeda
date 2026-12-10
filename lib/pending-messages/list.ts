/**
 * lib/pending-messages/list.ts
 * Task 21.7 — רשימת "הודעות ממתינות" (קריאה בלבד, ללא כתיבה ו-ללא auth()).
 *
 * מקורות: (א) תזכורות 24ש'/3ש' לתורים עתידיים (אופק 14 יום), (ב) אישורי תור PENDING מ-24 השעות האחרונות,
 * (ג) מעקבים PENDING עם כלל client/both (אופק 30 יום), (ד) קמפיינים SCHEDULED (אופק 30 יום).
 *
 * עקרונות:
 * - לוגיקת החלון של התזכורות משוחזרת דרך `getReminderSchedule` (21.2) — לא מועתקת.
 * - ביטול תקף נבדק מול `startTime` הנוכחי (`isValidCancellation`); ביטול מיושן לא מסתיר את התזכורת.
 * - מועד התצוגה = `plannedSendAt` (לא `earliestSendAt`, שמוקדם ב-30 דקות מחלון ה-cron).
 * - שאילתות מוגבלות ב-`select` (בלי טלפון); סינון טלפון ריק נעשה ב-`where`. ללא N+1 (שאילתה אחת לכל מקור + שאילתות
 *   batch לתורים/הודעות/תבניות לפי `in`).
 * - אין לוגים בקובץ זה. אין טלפון בשום שדה של ה-DTO.
 *
 * הערה: מעקבים שעדיין אין להם ערך "ללא טלפון" בתצוגה — שורות כאלה מסוננות ב-`where` (הטלפון חובה בסכמה).
 */

import type { AppointmentStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { getReminderSchedule, type ReminderSchedule } from '@/lib/whatsapp/reminders';
import { isQuietHour, isShabbat, nextAllowedSendTime } from '@/lib/whatsapp/quiet-hours';
import { formatReminderTime } from '@/lib/whatsapp/template-values';
import { CAP_EXCLUDED_ERROR_CODES, MAX_FAILED_ATTEMPTS } from '@/lib/whatsapp/retry-cap';
import { isRealMode } from '@/lib/whatsapp/mode';
import {
  CANCELED_STATUS,
  PENDING_KIND_LABELS,
  PENDING_REASON_TEXT,
  RESTORED_STATUS,
  buildPendingKey,
  isValidCancellation,
  type PendingMessageKind,
  type PendingMessageRow,
  type PendingReasonCode,
} from './constants';

/** אופק תורים (ימים קדימה). OQ-21.8. */
export const PENDING_APPOINTMENT_HORIZON_DAYS = 14;

/** אופק מעקבים/קמפיינים (ימים קדימה). OQ-21.8. */
export const PENDING_FOLLOWUP_HORIZON_DAYS = 30;

/** תקרת מספר השורות שמוחזרות. */
export const PENDING_ROWS_LIMIT = 200;

export interface PendingMessagesResult {
  rows: PendingMessageRow[];
  /** מצב השליחה הנוכחי (WHATSAPP_MODE). ב-mock ההודעות לא נשלחות בפועל. */
  mode: 'mock' | 'real';
  /** true כשיש יותר מ-PENDING_ROWS_LIMIT שורות (הרשימה נחתכה). */
  truncated: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

const TEMPLATE_24H = 'appointment_reminder_24h';
const TEMPLATE_3H = 'appointment_reminder_3h';
const TEMPLATE_CONFIRMATION = 'appointment_confirmation';
const DEFAULT_FOLLOWUP_TEMPLATE = 'post_treatment_followup';

const ELIGIBLE_APPOINTMENT_STATUSES: AppointmentStatus[] = ['SCHEDULED', 'CONFIRMED'];
const CAP_EXCLUDED: readonly string[] = CAP_EXCLUDED_ERROR_CODES;

/** סטטוסים שאינם "הודעה חיה" למעקב (זהה ל-findLiveFollowUpMessage, 21.5). */
const LIVE_EXCLUDED_REAL = ['FAILED', 'MOCK', CANCELED_STATUS, RESTORED_STATUS];
const LIVE_EXCLUDED_MOCK = ['FAILED', CANCELED_STATUS, RESTORED_STATUS];

const TIME_ZONE = 'Asia/Jerusalem';
const dayMonthFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  timeZone: TIME_ZONE,
});

const MARKETING_CATEGORY = 'MARKETING';
const MARKETING_BLOCKED_REASON_TEXT = 'לא תישלח (אין הסכמת דיוור לתבנית שיווקית)';
const MARKETING_BLOCKED_WARNING = 'תבנית שיווקית ללא הסכמת דיוור';
const CAP_WARNING = PENDING_REASON_TEXT.cap_reached;
const MOCK_CONFIRMATION_WARNING = 'מצב בדיקה (mock): השלב אינו שולח אישורים בפועל';

/** שורת הודעה מינימלית (ללא טלפון/גוף) לחישוב ספירות וביטולים. */
interface MessageLite {
  sourceId: string | null;
  templateId: string | null;
  status: string;
  errorCode: string | null;
  content: unknown;
}

/** עזר טהור: מחיל שעות שקט/שבת על מועד בסיס. */
function applyQuietHours(base: Date): { plannedSendAt: Date; deferral: 'quiet_hours' | 'shabbat' | null } {
  if (isShabbat(base)) return { plannedSendAt: nextAllowedSendTime(base), deferral: 'shabbat' };
  if (isQuietHour(base)) return { plannedSendAt: nextAllowedSendTime(base), deferral: 'quiet_hours' };
  return { plannedSendAt: base, deferral: null };
}

/** עזר טהור: סיבת המצב של השורה. */
function reasonFor(deferral: 'quiet_hours' | 'shabbat' | null, isFuture: boolean): PendingReasonCode {
  if (deferral === 'shabbat') return 'deferred_shabbat';
  if (deferral === 'quiet_hours') return 'deferred_quiet_hours';
  return isFuture ? 'waiting_for_time' : 'next_run';
}

/** עזר טהור: ספירת כשלונות לתקרה (כמו buildFailedAttemptsWhere). */
function countCappedFailures(messages: MessageLite[]): number {
  return messages.filter(
    (m) => m.status === 'FAILED' && (m.errorCode === null || !CAP_EXCLUDED.includes(m.errorCode)),
  ).length;
}

/** שם לקוחה לתצוגה (שם פרטי + משפחה בלבד). משותף עם רשימת הביטולים (21.14). */
export function formatClientName(client: { firstName: string; lastName: string }): string {
  return `${client.firstName} ${client.lastName}`.trim();
}

/** "תור: <טיפול> · dd/MM HH:mm" (אזור זמן של המרפאה). משותף עם רשימת הביטולים (21.14). */
export function appointmentRelatedLabel(treatmentName: string | null | undefined, startTime: Date): string {
  return `תור: ${treatmentName ?? 'טיפול'} · ${dayMonthFormatter.format(startTime)} ${formatReminderTime(startTime)}`;
}

interface RowInput {
  kind: PendingMessageKind;
  id: string;
  clientId: string | null;
  clientName: string;
  relatedLabel: string;
  plannedSendAt: Date;
  /** §23: מועד אידיאלי — רק כשההזזה שונה מ-`none` (תזכורות). */
  idealSendAt?: Date;
  /** §23: סיבת הזזה לשעות שקט/שבת (תזכורות). */
  shiftReason?: 'quiet_hours' | 'shabbat';
  /** §23 (23.8): שורה ללא מועד שליחה (no_slot) — `plannedSendAt` הוא ערך מיון בלבד. */
  noSendTime?: boolean;
  reasonCode: PendingReasonCode;
  reasonText?: string;
  canCancel: boolean;
  warning?: string;
  createsAdminTask?: boolean;
}

function makeRow(input: RowInput): PendingMessageRow {
  return {
    key: buildPendingKey(input.kind, input.id),
    kind: input.kind,
    clientId: input.clientId,
    clientName: input.clientName,
    typeLabel: PENDING_KIND_LABELS[input.kind],
    relatedLabel: input.relatedLabel,
    plannedSendAt: input.plannedSendAt.toISOString(),
    ...(input.idealSendAt !== undefined ? { idealSendAt: input.idealSendAt.toISOString() } : {}),
    ...(input.shiftReason !== undefined ? { shiftReason: input.shiftReason } : {}),
    ...(input.noSendTime ? { noSendTime: true } : {}),
    reasonCode: input.reasonCode,
    reasonText: input.reasonText ?? PENDING_REASON_TEXT[input.reasonCode],
    canCancel: input.canCancel,
    ...(input.warning !== undefined ? { warning: input.warning } : {}),
    ...(input.createsAdminTask ? { createsAdminTask: true } : {}),
  };
}

/**
 * עזר טהור (§23, 23.6): סיבת שורת תזכורת — לפי `status` / `shift` של `getReminderSchedule` בלבד
 * (בלי לוגיקת מועד מקומית). `no_slot` לא מקבל מועד שליחה; `will_be_skipped` לא נמצא כאן.
 */
function reminderReasonFor(schedule: ReminderSchedule, isFuture: boolean): PendingReasonCode {
  if (schedule.status === 'no_slot') {
    return schedule.noSlotReason === 'earliness_cap' ? 'earliness_cap' : 'too_early_in_day';
  }
  switch (schedule.shift) {
    case 'earlier':
      return 'moved_earlier';
    case 'later':
      return 'moved_later';
    case 'immediate':
      return 'immediate_outside_hours';
    default:
      return reasonFor(null, isFuture);
  }
}

/** עזר טהור (§23, 23.6): שדות ההזזה לשורת תזכורת (ideal רק כש-shift !== 'none'). */
function reminderShiftFields(schedule: ReminderSchedule): Pick<RowInput, 'idealSendAt' | 'shiftReason'> {
  if (schedule.shift === 'none') return {};
  const shiftReason =
    schedule.shiftReason === 'quiet_hours' || schedule.shiftReason === 'shabbat' ? schedule.shiftReason : undefined;
  return {
    idealSendAt: schedule.idealAt,
    ...(shiftReason !== undefined ? { shiftReason } : {}),
  };
}

/**
 * רשימת ההודעות הממתינות לשליחה (קריאה בלבד).
 * `now` מועבר מבחוץ כדי לאפשר בדיקות עם שעון קבוע.
 */
export async function getPendingMessages(now: Date = new Date()): Promise<PendingMessagesResult> {
  const real = isRealMode();
  const apptHorizon = new Date(now.getTime() + PENDING_APPOINTMENT_HORIZON_DAYS * DAY_MS);
  const followUpHorizon = new Date(now.getTime() + PENDING_FOLLOWUP_HORIZON_DAYS * DAY_MS);
  const confirmationSince = new Date(now.getTime() - CONFIRMATION_TTL_MS);

  // ── שלב 1: מועמדים מכל המקורות (במקביל) ──
  const [appointments, confirmationMsgs, followUps, campaigns] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        startTime: { gte: now, lte: apptHorizon },
        status: { in: ELIGIBLE_APPOINTMENT_STATUSES },
        client: { phone: { not: '' } },
        OR: [{ reminder24hSentAt: null }, { reminder3hSentAt: null }],
      },
      select: {
        id: true,
        clientId: true,
        startTime: true,
        createdAt: true,
        reminder24hSentAt: true,
        reminder3hSentAt: true,
        treatment: { select: { name: true } },
        client: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.message.findMany({
      where: {
        sourceType: 'appointment',
        templateId: TEMPLATE_CONFIRMATION,
        direction: 'outbound',
        status: 'PENDING',
        createdAt: { gte: confirmationSince },
      },
      select: { id: true, sourceId: true },
    }),
    prisma.followUp.findMany({
      where: {
        status: 'PENDING',
        messageId: null,
        scheduledDate: { lte: followUpHorizon },
        rule: { is: { recipientType: { in: ['client', 'both'] } } },
        client: { phone: { not: '' } },
      },
      select: {
        id: true,
        clientId: true,
        scheduledDate: true,
        client: { select: { firstName: true, lastName: true, marketingConsentChannel: true } },
        rule: {
          select: {
            clientTemplateId: true,
            recipientType: true,
            treatment: { select: { name: true } },
          },
        },
      },
    }),
    prisma.campaign.findMany({
      where: { status: 'SCHEDULED', scheduledAt: { not: null, lte: followUpHorizon } },
      select: { id: true, name: true, scheduledAt: true, recipientCount: true },
    }),
  ]);

  const apptIds = appointments.map((a) => a.id);
  const confirmationApptIds = [
    ...new Set(confirmationMsgs.map((m) => m.sourceId).filter((id): id is string => id !== null)),
  ];
  const followUpIds = followUps.map((f) => f.id);
  const templateNames = [
    ...new Set(followUps.map((f) => f.rule?.clientTemplateId ?? DEFAULT_FOLLOWUP_TEMPLATE)),
  ];

  // ── שלב 2: נתונים משלימים בשאילתות batch (במקביל, ללא N+1) ──
  const [reminderMsgs, confirmationAppts, followUpMsgs, templates] = await Promise.all([
    prisma.message.findMany({
      where: {
        sourceType: 'appointment',
        sourceId: { in: apptIds },
        templateId: { in: [TEMPLATE_24H, TEMPLATE_3H] },
      },
      select: { sourceId: true, templateId: true, status: true, errorCode: true, content: true },
    }),
    prisma.appointment.findMany({
      where: {
        id: { in: confirmationApptIds },
        status: { in: ELIGIBLE_APPOINTMENT_STATUSES },
        startTime: { gt: now },
        client: { phone: { not: '' } },
      },
      select: {
        id: true,
        clientId: true,
        startTime: true,
        treatment: { select: { name: true } },
        client: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.message.findMany({
      where: { sourceType: 'follow_up', sourceId: { in: followUpIds }, direction: 'outbound' },
      select: { sourceId: true, templateId: true, status: true, errorCode: true, content: true },
    }),
    prisma.whatsAppTemplate.findMany({
      where: { name: { in: templateNames } },
      select: { name: true, category: true },
    }),
  ]);

  // ── שלב 3: חישוב השורות (ללא קריאות DB) ──
  const remindersByAppt = groupBySourceId(reminderMsgs);
  const followUpMsgsByFollowUp = groupBySourceId(followUpMsgs);
  const categoryByTemplate = new Map(templates.map((t) => [t.name, t.category]));
  const confirmationApptById = new Map(confirmationAppts.map((a) => [a.id, a]));
  const rows: PendingMessageRow[] = [];

  // (א) תזכורות 24ש'/3ש'
  for (const apt of appointments) {
    const clientName = formatClientName(apt.client);
    const relatedLabel = appointmentRelatedLabel(apt.treatment?.name, apt.startTime);
    const messages = remindersByAppt.get(apt.id) ?? [];

    const reminderKinds = [
      { kind: 'reminder_24h' as const, schedule: '24h' as const, templateId: TEMPLATE_24H, sentAt: apt.reminder24hSentAt },
      { kind: 'reminder_3h' as const, schedule: '3h' as const, templateId: TEMPLATE_3H, sentAt: apt.reminder3hSentAt },
    ];

    for (const r of reminderKinds) {
      if (r.sentAt !== null) continue;

      const mine = messages.filter((m) => m.templateId === r.templateId);
      const schedule = getReminderSchedule(r.schedule, apt.startTime, apt.createdAt, now);
      if (!schedule.eligible) continue;

      // ביטול תקף (לפי startTime הנוכחי) — התזכורת לא תישלח ולכן לא מוצגת
      if (mine.some((m) => isValidCancellation(m, apt.startTime))) continue;

      // מצב mock: כל Message חי (לא CANCELED/RESTORED) חוסם תזכורת (כמו hasAnyReminderMessage)
      if (!real && mine.some((m) => m.status !== CANCELED_STATUS && m.status !== RESTORED_STATUS)) continue;

      const shiftFields = reminderShiftFields(schedule);

      // §23 (23.6): no_slot — התזכורת לא תישלח (אין מועד שליחה). השורה מוצגת עם סיבתה, בלי ביטול;
      // `plannedSendAt` (= idealAt לצורך מיון בלבד) אינו מועד שליחה. לא בודקים תקרת FAILED (אין מועד להשוות).
      if (schedule.status === 'no_slot') {
        rows.push(
          makeRow({
            kind: r.kind,
            id: apt.id,
            clientId: apt.clientId,
            clientName,
            relatedLabel,
            plannedSendAt: schedule.plannedSendAt,
            noSendTime: true,
            reasonCode: reminderReasonFor(schedule, false),
            canCancel: false,
          }),
        );
        continue;
      }

      // מצב real: תקרת FAILED — מוצגת עם אזהרה וללא ביטול (מועד = effectiveAt)
      if (real && countCappedFailures(mine) >= MAX_FAILED_ATTEMPTS) {
        rows.push(
          makeRow({
            kind: r.kind,
            id: apt.id,
            clientId: apt.clientId,
            clientName,
            relatedLabel,
            plannedSendAt: schedule.plannedSendAt,
            ...shiftFields,
            reasonCode: 'cap_reached',
            canCancel: false,
            warning: CAP_WARNING,
          }),
        );
        continue;
      }

      rows.push(
        makeRow({
          kind: r.kind,
          id: apt.id,
          clientId: apt.clientId,
          clientName,
          relatedLabel,
          plannedSendAt: schedule.plannedSendAt,
          ...shiftFields,
          reasonCode: reminderReasonFor(schedule, schedule.plannedSendAt.getTime() > now.getTime()),
          canCancel: true,
        }),
      );
    }
  }

  // (ב) אישורי תור PENDING
  const { plannedSendAt: confirmationSendAt, deferral: confirmationDeferral } = applyQuietHours(now);
  for (const msg of confirmationMsgs) {
    if (msg.sourceId === null) continue;
    const apt = confirmationApptById.get(msg.sourceId);
    if (!apt) continue;

    rows.push(
      makeRow({
        kind: 'confirmation',
        id: msg.id,
        clientId: apt.clientId,
        clientName: formatClientName(apt.client),
        relatedLabel: appointmentRelatedLabel(apt.treatment?.name, apt.startTime),
        plannedSendAt: confirmationSendAt,
        reasonCode: reasonFor(confirmationDeferral, false),
        canCancel: true,
        ...(real ? {} : { warning: MOCK_CONFIRMATION_WARNING }),
      }),
    );
  }

  // (ג) מעקבים PENDING
  for (const fu of followUps) {
    const messages = followUpMsgsByFollowUp.get(fu.id) ?? [];
    const excluded = real ? LIVE_EXCLUDED_REAL : LIVE_EXCLUDED_MOCK;

    // הודעה חיה קיימת → המעקב יסומן נשלח בריצה הבאה, ולכן לא ממתין
    if (messages.some((m) => !excluded.includes(m.status))) continue;

    const templateName = fu.rule?.clientTemplateId ?? DEFAULT_FOLLOWUP_TEMPLATE;
    const isFuture = fu.scheduledDate.getTime() > now.getTime();
    const base = isFuture ? fu.scheduledDate : now;
    const { plannedSendAt, deferral } = applyQuietHours(base);
    const clientName = formatClientName(fu.client);
    const relatedLabel = `מעקב אחרי: ${fu.rule?.treatment.name ?? 'טיפול'}`;

    const marketingBlocked =
      categoryByTemplate.get(templateName) === MARKETING_CATEGORY &&
      fu.client.marketingConsentChannel === 'none';

    if (real && countCappedFailures(messages) >= MAX_FAILED_ATTEMPTS) {
      rows.push(
        makeRow({
          kind: 'followup',
          id: fu.id,
          clientId: fu.clientId,
          clientName,
          relatedLabel,
          plannedSendAt,
          reasonCode: 'cap_reached',
          canCancel: false,
          warning: CAP_WARNING,
        }),
      );
      continue;
    }

    if (marketingBlocked) {
      rows.push(
        makeRow({
          kind: 'followup',
          id: fu.id,
          clientId: fu.clientId,
          clientName,
          relatedLabel,
          plannedSendAt,
          reasonCode: 'will_be_skipped',
          reasonText: MARKETING_BLOCKED_REASON_TEXT,
          canCancel: true,
          warning: MARKETING_BLOCKED_WARNING,
          createsAdminTask: fu.rule?.recipientType === 'both',
        }),
      );
      continue;
    }

    rows.push(
      makeRow({
        kind: 'followup',
        id: fu.id,
        clientId: fu.clientId,
        clientName,
        relatedLabel,
        plannedSendAt,
        reasonCode: reasonFor(deferral, isFuture),
        canCancel: true,
        createsAdminTask: fu.rule?.recipientType === 'both',
      }),
    );
  }

  // (ד) קמפיינים מתוזמנים (ביטול דרך הביטול הקיים של הקמפיין; אין Audit נפרד — OQ-21.6)
  for (const campaign of campaigns) {
    if (campaign.scheduledAt === null) continue;
    const isFuture = campaign.scheduledAt.getTime() > now.getTime();
    const base = isFuture ? campaign.scheduledAt : now;
    const { plannedSendAt, deferral } = applyQuietHours(base);

    rows.push(
      makeRow({
        kind: 'campaign',
        id: campaign.id,
        clientId: null,
        clientName: campaign.name,
        relatedLabel:
          campaign.recipientCount !== null ? `נמענים: ${campaign.recipientCount}` : 'קמפיין מתוזמן',
        plannedSendAt,
        reasonCode: reasonFor(deferral, isFuture),
        canCancel: true,
      }),
    );
  }

  rows.sort((a, b) => a.plannedSendAt.localeCompare(b.plannedSendAt) || a.key.localeCompare(b.key));

  const truncated = rows.length > PENDING_ROWS_LIMIT;
  return {
    rows: truncated ? rows.slice(0, PENDING_ROWS_LIMIT) : rows,
    mode: real ? 'real' : 'mock',
    truncated,
  };
}

/** קיבוץ שורות הודעה לפי sourceId (ללא שורות בלי sourceId). */
function groupBySourceId(messages: Array<MessageLite & { sourceId: string | null }>): Map<string, MessageLite[]> {
  const map = new Map<string, MessageLite[]>();
  for (const m of messages) {
    if (m.sourceId === null) continue;
    const list = map.get(m.sourceId) ?? [];
    list.push(m);
    map.set(m.sourceId, list);
  }
  return map;
}
