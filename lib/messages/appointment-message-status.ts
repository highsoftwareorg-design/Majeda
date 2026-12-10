/**
 * lib/messages/appointment-message-status.ts
 * Task 24.5 (d-i, d-ii) — סיכום סטטוס הודעות לתור: אישור / תזכורת 24ש' / תזכורת 3ש'.
 *
 * עזר טהור: ללא Prisma, ללא fetch, ללא לוגים. הקלט הוא שורות `Message` של התור (שדות מצומצמים),
 * והפלט הוא מצב תצוגה לכל סוג. בלי טלפון, בלי שם, בלי תוכן הודעה.
 *
 * כלל בחירה: לכל סוג נבחרת השורה האחרונה לפי `createdAt` (שורת הצלחה מאוחרת גוברת על FAILED מוקדם,
 * ו-FAILED מאוחר גובר על הצלחה מוקדמת). שורות בסטטוס לא מוכר או בתבנית לא מוכרת מתעלמים מהן.
 *
 * הערה: `RESTORED` שהוא האחרון לפי `createdAt` מחזיר `none` (אין מצב שליחה עדכני לתצוגה) — ראו Notes §24.
 *
 * שעות: הפורמט HH:mm נעשה בשעון ישראל (`formatInTimeZone`), בלי תלות באזור הזמן של המכונה.
 */

import { formatInTimeZone } from 'date-fns-tz';
import { isAllowedSendTime, nextAllowedSendTime } from '@/lib/whatsapp/quiet-hours';

const ISRAEL_TZ = 'Asia/Jerusalem';

export type AppointmentMessageKind = 'confirmation' | 'reminder24h' | 'reminder3h';

/** מזהי התבניות של כל סוג (כפי שנרשמים ב-`Message.templateId`). */
export const APPOINTMENT_MESSAGE_TEMPLATE_IDS: Record<AppointmentMessageKind, string> = {
  confirmation: 'appointment_confirmation',
  reminder24h: 'appointment_reminder_24h',
  reminder3h: 'appointment_reminder_3h',
};

export interface AppointmentMessageRow {
  templateId: string | null;
  status: string;
  errorCode: string | null;
  createdAt: Date;
}

export type AppointmentMessageState =
  | 'sent'
  | 'mock'
  | 'pending_deferred'
  | 'sending'
  | 'failed'
  | 'canceled'
  | 'none';

export interface AppointmentMessageStatusItem {
  state: AppointmentMessageState;
  /** טקסט תצוגה בעברית. */
  text: string;
  /** קוד השגיאה של השורה האחרונה (כשהמצב failed). */
  errorCode: string | null;
  /** true = אפשר להציג "שליחה חוזרת" (רק לאישור תור שנכשל ושהקוד שלו אינו חסום). */
  retryable: boolean;
  /** מועד השליחה הבא המותר (כשהמצב pending_deferred). */
  deferredUntil: Date | null;
}

export interface AppointmentMessageSummary {
  confirmation: AppointmentMessageStatusItem;
  reminder24h: AppointmentMessageStatusItem;
  reminder3h: AppointmentMessageStatusItem;
}

/** טקסטי תצוגה (קבועים). */
export const APPOINTMENT_MESSAGE_STATUS_TEXT = {
  sent: 'נשלחה',
  pending_deferred: 'ממתינה לשעת שליחה',
  sending: 'בשליחה',
  failed: 'נכשלה',
  mock: 'מצב בדיקה – לא נשלחה',
  canceled: 'בוטלה',
  none: 'אין הודעה',
} as const;

/**
 * קודי שגיאה שאינם מאפשרים שליחה חוזרת. זהה ל-`CAP_EXCLUDED_ERROR_CODES` ב-`lib/whatsapp/retry-cap.ts`
 * (לא מיובא משם כדי לא לטעון את Prisma לעזר טהור); הבדיקה מוודאת את השוויון.
 */
export const RETRY_BLOCKED_ERROR_CODES: readonly string[] = [
  'duplicate_run',
  'appointment_not_eligible',
  'confirmation_expired',
];

const SENT_STATUSES = new Set(['SENT', 'DELIVERED', 'READ']);
const KNOWN_STATUSES = new Set([
  'PENDING',
  'SENDING',
  'SENT',
  'DELIVERED',
  'READ',
  'MOCK',
  'FAILED',
  'CANCELED',
  'RESTORED',
]);

const KIND_BY_TEMPLATE: Record<string, AppointmentMessageKind> = {
  [APPOINTMENT_MESSAGE_TEMPLATE_IDS.confirmation]: 'confirmation',
  [APPOINTMENT_MESSAGE_TEMPLATE_IDS.reminder24h]: 'reminder24h',
  [APPOINTMENT_MESSAGE_TEMPLATE_IDS.reminder3h]: 'reminder3h',
};

function emptyItem(): AppointmentMessageStatusItem {
  return {
    state: 'none',
    text: APPOINTMENT_MESSAGE_STATUS_TEXT.none,
    errorCode: null,
    retryable: false,
    deferredUntil: null,
  };
}

function itemFromRow(
  kind: AppointmentMessageKind,
  row: AppointmentMessageRow,
  now: Date,
): AppointmentMessageStatusItem {
  const status = row.status;

  if (SENT_STATUSES.has(status)) {
    return { ...emptyItem(), state: 'sent', text: APPOINTMENT_MESSAGE_STATUS_TEXT.sent };
  }
  if (status === 'MOCK') {
    return { ...emptyItem(), state: 'mock', text: APPOINTMENT_MESSAGE_STATUS_TEXT.mock };
  }
  if (status === 'PENDING') {
    if (isAllowedSendTime(now)) {
      return { ...emptyItem(), state: 'sending', text: APPOINTMENT_MESSAGE_STATUS_TEXT.sending };
    }
    const deferredUntil = nextAllowedSendTime(now);
    const hhmm = formatInTimeZone(deferredUntil, ISRAEL_TZ, 'HH:mm');
    return {
      ...emptyItem(),
      state: 'pending_deferred',
      text: `${APPOINTMENT_MESSAGE_STATUS_TEXT.pending_deferred} (${hhmm})`,
      deferredUntil,
    };
  }
  if (status === 'SENDING') {
    return { ...emptyItem(), state: 'sending', text: APPOINTMENT_MESSAGE_STATUS_TEXT.sending };
  }
  if (status === 'FAILED') {
    const errorCode = row.errorCode;
    const retryable =
      kind === 'confirmation' &&
      !(errorCode !== null && RETRY_BLOCKED_ERROR_CODES.includes(errorCode));
    return {
      ...emptyItem(),
      state: 'failed',
      text: APPOINTMENT_MESSAGE_STATUS_TEXT.failed,
      errorCode,
      retryable,
    };
  }
  if (status === 'CANCELED') {
    return { ...emptyItem(), state: 'canceled', text: APPOINTMENT_MESSAGE_STATUS_TEXT.canceled };
  }
  // RESTORED (או סטטוס שאינו מוכר לתצוגה)
  return emptyItem();
}

/**
 * מחשב את סיכום הסטטוס לתור. `rows` — כל שורות ה-`Message` של התור (sourceType='appointment').
 * שורות בתבנית לא מוכרת או בסטטוס לא מוכר מתעלמים מהן.
 */
export function summarizeAppointmentMessages(
  rows: readonly AppointmentMessageRow[],
  now: Date,
): AppointmentMessageSummary {
  const latest: Partial<Record<AppointmentMessageKind, AppointmentMessageRow>> = {};

  for (const row of rows) {
    if (!row.templateId || !KNOWN_STATUSES.has(row.status)) continue;
    const kind = KIND_BY_TEMPLATE[row.templateId];
    if (!kind) continue;
    const current = latest[kind];
    if (!current || row.createdAt.getTime() >= current.createdAt.getTime()) {
      latest[kind] = row;
    }
  }

  const build = (kind: AppointmentMessageKind): AppointmentMessageStatusItem => {
    const row = latest[kind];
    return row ? itemFromRow(kind, row, now) : emptyItem();
  };

  return {
    confirmation: build('confirmation'),
    reminder24h: build('reminder24h'),
    reminder3h: build('reminder3h'),
  };
}
