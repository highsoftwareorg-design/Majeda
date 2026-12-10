/**
 * lib/pending-messages/constants.ts
 * Task 21.1 — קבועים, טיפוסים ועזרים טהורים (ללא Prisma, ללא DB) למסך "הודעות ממתינות".
 *
 * ללא שינוי סכמה ומיגרציה: ביטול = שורת `Message` בסטטוס `CANCELED` (Message.status הוא String חופשי,
 * ללא enum — ראו prisma/schema.prisma). `RESTORED` הוא ערך מחרוזת נוסף לשחזור ביטול (UPDATE, לא מחיקה).
 *
 * מפתח שורה ב-UI/API: מחרוזת יציבה `kind:id` (למשל `reminder_24h:<appointmentId>`), לא מזהה DB של שורה.
 *
 * פרטיות (SRS §11): אין כאן טלפון, גוף הודעה או מזהה שיחה. `content` של שורת ביטול מכיל רק
 * startTime, canceledBy, canceledAt (ובשחזור restoredBy/restoredAt) — בלי PII.
 */

/** סטטוס שורת `Message` של ביטול ידני על ידי האדמין (חוסם שליחה כשהוא "תקף"). */
export const CANCELED_STATUS = 'CANCELED' as const;

/** סטטוס שורת `Message` של ביטול ששוחזר (לא חוסם שליחה, לא נספר). */
export const RESTORED_STATUS = 'RESTORED' as const;

/** errorCode לשורת ביטול (מזהה קצר, ללא PII). */
export const CANCELED_ERROR_CODE = 'canceled_by_admin' as const;

/** errorMessage לשורת ביטול (עברית). */
export const CANCELED_ERROR_MESSAGE = 'בוטלה ידנית על ידי הבעלת';

/** סוגי הודעות ממתינות (מפתח ה-UI/API הוא `kind:id`). */
export const PENDING_MESSAGE_KINDS = [
  'confirmation',
  'reminder_24h',
  'reminder_3h',
  'followup',
  'campaign',
] as const;

export type PendingMessageKind = (typeof PENDING_MESSAGE_KINDS)[number];

/**
 * סיבת מצב השורה (קוד יציב; הטקסט בעברית נמצא ב-`PENDING_REASON_TEXT`).
 * §23 (23.5): קודים לתזכורות — `moved_earlier` / `moved_later` (הזזה לשעת שליחה מותרת), `too_early_in_day`
 * (תזכורת 3ש' בלי מועמד באותו יום), `earliness_cap` (תזכורת 24ש' — תקרת 48ש' חסמה, ללא נסיגה תקפה),
 * `immediate_outside_hours` (כלל 12: שליחה מיידית בקביעה, מחוץ לשעות). `will_be_skipped` נשאר רק למעקב שיווקי חסום.
 */
export const PENDING_REASON_CODES = [
  'waiting_for_time',
  'next_run',
  'deferred_quiet_hours',
  'deferred_shabbat',
  'moved_earlier',
  'moved_later',
  'too_early_in_day',
  'earliness_cap',
  'immediate_outside_hours',
  'will_be_skipped',
  'cap_reached',
] as const;

export type PendingReasonCode = (typeof PENDING_REASON_CODES)[number];

/** תוויות עברית לסוג השורה (`kind`). */
export const PENDING_KIND_LABELS: Record<PendingMessageKind, string> = {
  confirmation: 'אישור תור',
  reminder_24h: 'תזכורת 24 שעות',
  reminder_3h: 'תזכורת 3 שעות',
  followup: 'מעקב אחרי טיפול',
  campaign: 'קמפיין שיווקי',
};

/** תוויות עברית לתבנית (`templateId` של Message) — לתצוגה בציר הזמן ובשורות. */
export const TEMPLATE_LABELS: Record<string, string> = {
  appointment_confirmation: 'אישור תור',
  appointment_reminder_24h: 'תזכורת 24 שעות',
  appointment_reminder_3h: 'תזכורת 3 שעות',
  post_treatment_followup: 'מעקב אחרי טיפול',
};

/** טקסט עברית לכל סיבת מצב (`reasonCode`). */
export const PENDING_REASON_TEXT: Record<PendingReasonCode, string> = {
  waiting_for_time: 'ממתין לשעת השליחה',
  next_run: 'תישלח בריצה הקרובה',
  deferred_quiet_hours: 'נדחה ל-08:00 (מחוץ לשעות שליחה)',
  deferred_shabbat: 'נדחה לאחר השבת',
  moved_earlier: 'הוקדמה לשעת שליחה מותרת (שעות שקט/שבת)',
  moved_later: 'נדחתה לשעת שליחה מותרת (שעות שקט/שבת)',
  too_early_in_day: 'לא תישלח – מוקדם מדי ביום (תזכורת 3 שעות נשלחת רק באותו יום; תזכורת 24 שעות ואישור התור נשלחים)',
  earliness_cap: 'לא תישלח – אין שעת שליחה מותרת בתוך 48 שעות לפני התור',
  immediate_outside_hours:
    'תישלח מיד – אין שעת שליחה מותרת לפני התור (מחוץ לשעות שקט, לפי החלטת הבעלת)',
  will_be_skipped: 'לא תישלח',
  cap_reached: 'נכשלה 3 פעמים, לא תישלח',
};

/** שורה בדף הממתינות (DTO לתצוגה). אסור שיכיל טלפון. */
export interface PendingMessageRow {
  /** מפתח יציב `kind:id`. */
  key: string;
  kind: PendingMessageKind;
  clientId: string | null;
  /** שם פרטי + משפחה בלבד (קמפיין: שם הקמפיין). */
  clientName: string;
  /** תווית סוג בעברית. */
  typeLabel: string;
  /** פירוט קשור, למשל "תור: <טיפול> · dd/MM HH:mm" או "מעקב אחרי: <טיפול>". */
  relatedLabel: string;
  /**
   * מועד שליחה מתוכנן (ISO). §23: לתזכורות = מועד השליחה בפועל (`effectiveAt`). לשורות
   * `too_early_in_day` / `earliness_cap` (לא תישלחנה) זהו ערך מיון בלבד (= idealAt) — אינו מועד שליחה.
   */
  plannedSendAt: string;
  /** §23: המועד האידיאלי (ISO) כשההזזה שונה מ-`none` — להצגה כ"המועד האידיאלי היה …". */
  idealSendAt?: string;
  /** §23: סיבת ההזזה לשעות שקט/שבת (להצגת נוסח מתאים בלבד; כלל 12 ו-no_slot אינם מוגדרים כאן). */
  shiftReason?: 'quiet_hours' | 'shabbat';
  /**
   * §23 (23.8): `true` לשורת תזכורת no_slot (`too_early_in_day` / `earliness_cap`) — לא תישלח, לכן אין מועד שליחה.
   * ה-UI מסתיר את המועד ומציג רק את הסיבה. `plannedSendAt` נשאר ערך מיון בלבד (ללא שינוי במיון).
   */
  noSendTime?: boolean;
  reasonCode: PendingReasonCode;
  /** טקסט הסיבה בעברית (`PENDING_REASON_TEXT[reasonCode]`, או טקסט מותאם). */
  reasonText: string;
  canCancel: boolean;
  /** אזהרה אופציונלית בעברית (למשל "אין טלפון", "תבנית שיווקית ללא הסכמת דיוור"). */
  warning?: string;
  /** מעקב עם כלל `both`: ביטול ימנע גם יצירת משימת התקשרות (תוספת 21.12; מאוכלס ב-list.ts). */
  createsAdminTask?: boolean;
}

/** מבנה מינימלי של שורת `Message` הנדרש לבדיקת ביטול תקף (תואם ל-Prisma Message). */
export interface CancellationRowLike {
  status: string;
  /** `Message.content` (Json?) — לא מאומת מראש; הבדיקה מתבצעת בזהירות. */
  content: unknown;
}

/**
 * האם שורת ביטול היא "תקפה" (חוסמת שליחה).
 * - חייבת להיות `status === "CANCELED"` (RESTORED או סטטוס אחר — לא תקף).
 * - ללא `currentStartTime` (מעקבים): מספיק status="CANCELED".
 * - עם `currentStartTime` (תזכורות/אישורי תור): `content.startTime` חייב להיות קיים ותקין
 *   ושווה ל-`currentStartTime` לפי getTime(). תור שהועבר (startTime שונה) → שורה מיושנת → לא תקפה.
 */
export function isValidCancellation(row: CancellationRowLike, currentStartTime?: Date): boolean {
  if (row.status !== CANCELED_STATUS) return false;
  if (currentStartTime === undefined) return true;

  const content = row.content;
  if (content === null || typeof content !== 'object' || Array.isArray(content)) return false;

  const storedStart = (content as Record<string, unknown>).startTime;
  if (typeof storedStart !== 'string') return false;

  const storedMs = new Date(storedStart).getTime();
  if (Number.isNaN(storedMs)) return false;

  return storedMs === currentStartTime.getTime();
}

/** בונה מפתח שורה יציב `kind:id`. */
export function buildPendingKey(kind: PendingMessageKind, id: string): string {
  return `${kind}:${id}`;
}

/** מזהה תקין: תווים בטוחים בלבד (cuid/uuid), באורך סביר. */
const PENDING_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * מפענח מפתח `kind:id`. מחזיר `null` למפתח לא תקין (סוג לא מוכר, חסר id, id לא בטוח).
 */
export function parsePendingKey(key: unknown): { kind: PendingMessageKind; id: string } | null {
  if (typeof key !== 'string') return null;

  const separatorIndex = key.indexOf(':');
  if (separatorIndex <= 0) return null;

  const kind = key.slice(0, separatorIndex);
  const id = key.slice(separatorIndex + 1);

  if (!(PENDING_MESSAGE_KINDS as readonly string[]).includes(kind)) return null;
  if (!PENDING_ID_PATTERN.test(id)) return null;

  return { kind: kind as PendingMessageKind, id };
}
