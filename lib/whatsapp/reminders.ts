/**
 * lib/whatsapp/reminders.ts
 * Tasks 6.4 / 6.5 — sub-handlers for appointment reminder scheduling.
 * Task 14.6 — שליחה דרך sendTemplatedMessage (תבניות appointment_reminder_24h / _3h).
 * §23 (23.4) — מועד השליחה נקבע ע"י `getReminderSchedule` (← `computeReminderSendTime`), והחלטת "לשלוח עכשיו"
 * ע"י `isReminderDueNow`. שאילתת ה-DB רחבה; הסינון לפי מועד נעשה ב-JS.
 *
 * Called from the consolidated cron handler (app/api/cron/run/route.ts).
 * Each function:
 *   1. Finds appointments in a broad time range that haven't been reminded yet (ראו getReminderScanRange).
 *   1א. (23.4) סינון מועד: `isReminderDueNow(getReminderSchedule(...), now)` — כולל זכאות (כלל 7), הזזה לשעות
 *       מותרות, כלל 12 (immediate) ו-no_slot (לא נשלח). תור שלא due נספר ב-skipped.
 *   2א. (17.7) תקרת 3 כשלונות לתור/סוג תזכורת (retry-cap.ts) — הושגה → דילוג לפני ה-claim, בלי שורה חדשה.
 *   2ב. (21.4) ביטול ידני תקף (CANCELED + content.startTime תואם ל-startTime הנוכחי, ב-real וב-mock) → דילוג לפני
 *      ה-claim ובלי Message חדשה. ביטול מיושן (תור הועבר) ו-RESTORED אינם חוסמים.
 *   3. Claims the appointment atomically (16.6): updateMany({ where: { id, reminderXXhSentAt: null } }) BEFORE sending.
 *      count=0 → another run already claimed it → skipped (no Message, no send).
 *   4. Creates a Message record and sends via the template helper.
 *   17.8 (mock, WHATSAPP_MODE !== "real"): בלי claim, בלי חותמת reminderXXhSentAt ובלי תקרת FAILED. בדיקה מקדימה:
 *      קיימת כבר Message לתור/תבנית (בכל סטטוס) → דילוג; אחרת שורת MOCK אחת. כך לא נוצרת הצפה כל 5 דקות.
 *   5. Keeps the claim only when the send succeeded. FAILED / exception → claim released (reminderXXhSentAt back to null)
 *      so the next run inside the window retries (same retry behavior as 14.6). Sequential runs are protected by the claim.
 *
 * הערה (16.6): ללא מיגרציה/unique במסד. ה-claim הוא תנאי אטומי על שורת התור; שחרור מותנה לחותמת של אותה תפיסה בלבד.
 * ריצות שמקבילות זו לזו מוגנות על ידי ה-claim; השחרור הוא best-effort (אם נפל בין claim לשחרור — התור יישאר תפוס עד שחרור ידני).
 *
 * §23: מועד השליחה בפועל = effectiveAt (הקדמה/דחייה לשעות מותרות, ראו reminder-send-time.ts). לא נשלחת לפני effectiveAt
 * (עד CRON_TICK_MS לפני סוף חלון), ולא אחרי latestSendAt. ה-cron צריך לרוץ כ-5 דקות (ראו docs/cron-setup.md).
 *
 * כתובת המרפאה: `CLINIC_ADDRESS`. חסרה → Message FAILED (missing_clinic_address), בלי שליחה וללא ערך ריק.
 * פרטיות: Message.content שומר רק מזהה תור (ללא שם/טלפון).
 */

import { prisma } from '@/lib/db/prisma';
import {
  computeReminderSendTime,
  CRON_TICK_MS,
  MAX_24H_EARLINESS_MS,
  MIN_LEAD_3H_MS,
  REMINDER_CATCHUP_SLACK_MS,
  type ReminderKind,
  type ReminderNoSlotReason,
  type ReminderShift,
  type ReminderShiftReason,
} from '@/lib/whatsapp/reminder-send-time';
import { isAllowedSendTime } from '@/lib/whatsapp/quiet-hours';
import {
  getClinicAddress,
  sendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE,
  MISSING_CLINIC_ADDRESS_MESSAGE,
} from '@/lib/whatsapp/send-with-template';
import { buildAppointmentTemplateValues } from '@/lib/whatsapp/template-values';
import { hasReachedFailedCap, logCapSkips } from '@/lib/whatsapp/retry-cap';
import { isRealMode } from '@/lib/whatsapp/mode';
import {
  CANCELED_STATUS,
  RESTORED_STATUS,
  isValidCancellation,
} from '@/lib/pending-messages/constants';

/** הצורה של תור שנשלף עם לקוח/ה וטיפול (include: client, treatment). */
interface ReminderAppointment {
  id: string;
  startTime: Date;
  client: { id: string; firstName: string; phone: string | null };
  treatment: { name: string } | null;
}

/**
 * יוצר Message ושולח תזכורת אחת. מחזיר true רק כשההודעה נשלחה/נרשמה (ok).
 * כתובת חסרה → Message FAILED בלי קריאה לשירות השליחה.
 */
async function sendAppointmentReminder(
  apt: ReminderAppointment,
  phone: string,
  templateName: 'appointment_reminder_24h' | 'appointment_reminder_3h',
  clinicAddress: string | null,
): Promise<boolean> {
  if (!clinicAddress) {
    await prisma.message.create({
      data: {
        clientId: apt.client.id,
        channel: 'whatsapp',
        templateId: templateName,
        content: { appointmentId: apt.id },
        direction: 'outbound',
        status: 'FAILED',
        errorCode: MISSING_CLINIC_ADDRESS_CODE,
        errorMessage: MISSING_CLINIC_ADDRESS_MESSAGE,
        sourceType: 'appointment',
        sourceId: apt.id,
      },
    });
    return false;
  }

  const message = await prisma.message.create({
    data: {
      clientId: apt.client.id,
      channel: 'whatsapp',
      templateId: templateName,
      content: { appointmentId: apt.id },
      direction: 'outbound',
      status: 'PENDING',
      sourceType: 'appointment',
      sourceId: apt.id,
    },
  });

  const result = await sendTemplatedMessage({
    to: phone,
    templateName,
    values: buildAppointmentTemplateValues(
      {
        clientFirstName: apt.client.firstName,
        treatmentName: apt.treatment?.name,
        startTime: apt.startTime,
      },
      clinicAddress,
    ),
    messageId: message.id,
    clientId: apt.client.id,
  });

  return result.ok;
}

/**
 * 17.8 (mock): האם כבר קיימת Message לתור/תבנית בכל סטטוס (MOCK/PENDING/FAILED/...).
 * ב-real לא נקראת — שם ההגנה היא ה-claim בלבד.
 */
async function hasAnyReminderMessage(appointmentId: string, templateName: string): Promise<boolean> {
  // 21.4: שורות CANCELED/RESTORED אינן נספרות (ביטול מיושן או ששוחזר לא חוסם תזכורת במצב mock).
  const row = await prisma.message.findFirst({
    where: {
      sourceType: 'appointment',
      sourceId: appointmentId,
      templateId: templateName,
      status: { notIn: [CANCELED_STATUS, RESTORED_STATUS] },
    },
    select: { id: true },
  });
  return row !== null;
}

/** שורת ביטול כפי שנשלפת ל-21.4 (ללא טלפון/גוף הודעה). */
interface CancellationRecord {
  sourceId: string | null;
  status: string;
  content: unknown;
}

/**
 * 21.4: שליפה אחת לריצה של שורות CANCELED לתורים המועמדים לתזכורת מסוג אחד (templateId).
 * RESTORED לא נשלף. מחזיר מפה appointmentId → שורות ביטול.
 */
async function loadCancellationsByAppointment(
  appointmentIds: string[],
  templateName: string,
): Promise<Map<string, CancellationRecord[]>> {
  const byAppointment = new Map<string, CancellationRecord[]>();
  if (appointmentIds.length === 0) return byAppointment;

  const rows: CancellationRecord[] = await prisma.message.findMany({
    where: {
      sourceType: 'appointment',
      templateId: templateName,
      status: CANCELED_STATUS,
      sourceId: { in: appointmentIds },
    },
    select: { sourceId: true, status: true, content: true },
  });

  for (const row of rows) {
    if (row.sourceId === null) continue;
    const list = byAppointment.get(row.sourceId) ?? [];
    list.push(row);
    byAppointment.set(row.sourceId, list);
  }
  return byAppointment;
}

/**
 * 21.4: האם לתור יש ביטול תקף לתזכורת הזו. תקף = CANCELED וגם content.startTime שווה ל-startTime הנוכחי
 * (תור שהועבר → הביטול המיושן לא חוסם, והתזכורת נשלחת למועד החדש).
 */
function hasValidCancellation(
  cancellations: Map<string, CancellationRecord[]>,
  apt: ReminderAppointment,
): boolean {
  const rows = cancellations.get(apt.id);
  if (!rows) return false;
  return rows.some((row) => isValidCancellation(row, apt.startTime));
}

/** סוג התזכורת — קובע איזו חותמת נתפסת/משתחררת. (מוגדר ב-reminder-send-time.ts; מיוצא מכאן לתאימות.) */
export type { ReminderKind };

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** הזמן הנומינלי לפני התור (24h / 3h). */
const NOMINAL_LEAD_MS: Record<ReminderKind, number> = {
  '24h': 24 * HOUR_MS,
  '3h': 3 * HOUR_MS,
};

/**
 * 23.4: כמה מעבר ל-(now + נומינלי) הסריקה הרחבה מגיעה. 24ש': תקרת ההקדמה (48ש'). 3ש': יום קלנדרי אחד
 * (מועד השליחה של 3ש' הוא באותו יום של התור, לכן startTime − effectiveAt < 24ש').
 */
const SCAN_EXTRA_MS: Record<ReminderKind, number> = {
  '24h': MAX_24H_EARLINESS_MS,
  '3h': 24 * HOUR_MS,
};

/** שם התבנית לכל סוג תזכורת. */
const REMINDER_TEMPLATE: Record<ReminderKind, 'appointment_reminder_24h' | 'appointment_reminder_3h'> = {
  '24h': 'appointment_reminder_24h',
  '3h': 'appointment_reminder_3h',
};

/** cutoff: התור קרוב מדי (פחות מזה לפני התור) — לא שולחים לעולם. (משמש את getReminderSchedule כ-latestSendAt של 24ש'.) */
const CUTOFF_LEAD_MS: Record<ReminderKind, number> = {
  '24h': 12 * HOUR_MS,
  '3h': 1 * HOUR_MS,
};

/** חלון בסיס ±30 דקות: הגבול העליון הוא הזמן הנומינלי + 30 דקות. */
export const REMINDER_WINDOW_SLACK_MS = 30 * MINUTE_MS;

/**
 * @deprecated §23 (23.3/23.4): חלון §17 הישן. לא משמש את ה-cron ואת `getReminderSchedule` / `isReminderDueNow`.
 * נשמר רק לבדיקות הישנות (`reminders-schedule.test.ts`); להסיר יחד עם הבדיקות.
 *
 * חלון השאילתה הישן לתזכורת בזמן `now`: startTime בין now+cutoff ל-now+נומינלי+30 דקות.
 */
export function getReminderWindow(kind: ReminderKind, now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() + CUTOFF_LEAD_MS[kind]),
    to: new Date(now.getTime() + NOMINAL_LEAD_MS[kind] + REMINDER_WINDOW_SLACK_MS),
  };
}

/**
 * @deprecated §23 (23.3/23.4): חלון §17 הישן; ראו `getReminderWindow`. לא בשימוש ב-cron.
 *
 * עזר טהור: האם תור מזכה לתזכורת בזמן `now`. גבולות הכלה (>= ו-<=).
 * 24h: startTime − now ∈ [12h, 24h30m]. 3h: startTime − now ∈ [1h, 3h30m].
 */
export function getReminderEligibility(kind: ReminderKind, startTime: Date, now: Date): boolean {
  const { from, to } = getReminderWindow(kind, now);
  const t = startTime.getTime();
  return t >= from.getTime() && t <= to.getTime();
}

/**
 * @deprecated §23 (23.3/23.4): זכאות §17 הישנה; במסלול החדש הזכאות ב-`getReminderSchedule` (כלל 7).
 * לא בשימוש ב-cron.
 *
 * תור שנקבע אחרי גבול העליון של החלון (startTime − נומינלי + 30 דקות) לא מקבל catch-up.
 */
export function isBookedTooLateForReminder(kind: ReminderKind, startTime: Date, createdAt: Date): boolean {
  const upperEdge = startTime.getTime() - NOMINAL_LEAD_MS[kind] + REMINDER_WINDOW_SLACK_MS;
  return createdAt.getTime() > upperEdge;
}

/** סיבת דחייה של מועד התזכורת מחוץ לחלון השליחה המותר (הזזה בלבד; כלל 12 ו-no_slot אינם "דחייה"). */
export type ReminderDeferral = 'quiet_hours' | 'shabbat' | null;

/** תוצאת תכנון תזכורת (ללא PII — רק תאריכים ודגלים). */
export interface ReminderSchedule {
  /** האם התור זכאי לתזכורת מסוג זה (כלל 7 ב-§23): נקבע לפני effectiveAt+slack, ועוד לא עבר latestSendAt. */
  eligible: boolean;
  /** = idealAt (startTime − 24ש' / 3ש'). */
  earliestSendAt: Date;
  /**
   * = effectiveAt (המועד בפועל). כש-`status === 'no_slot'` אין מועד שליחה — השדה מחזיר את idealAt
   * לתאימות; יש לבדוק `status` לפני הצגה.
   */
  plannedSendAt: Date;
  /** הגבול האחרון לשליחה: 24ש' = startTime−12ש'; 3ש', כלל 12 ו-24ש' `later` (כלל 2א) = startTime − MIN_LEAD_3H_MS. */
  latestSendAt: Date;
  /** הסיבה להזזה לשעות שקט / שבת (שבת קודמת כשחופפות); null אם לא הוזז (כולל כלל 12 ו-no_slot). */
  deferral: ReminderDeferral;
  /** true אם התזכורת לא תישלח: לא זכאית, `no_slot`, או המועד בפועל אחרי latestSendAt. */
  willBeSkipped: boolean;
  /** = startTime − 24ש' / 3ש' (מילישניות מוחלטות). */
  idealAt: Date;
  /** כיוון ההזזה: none / earlier / later / immediate (כלל 12). */
  shift: ReminderShift;
  /** סיבת ההזזה: quiet_hours / shabbat / no_window (כלל 12) / null. */
  shiftReason: ReminderShiftReason;
  /** ok, או no_slot (3ש' — אין מועמד באותו יום; 24ש' — תקרת 48ש' נחצתה והחלון הבא מאוחר מדי). */
  status: 'ok' | 'no_slot';
  noSlotReason?: ReminderNoSlotReason;
  /** האם רגע השליחה בפועל מחוץ לשעות המותרות (רק immediate של כלל 12). */
  outsideAllowedHours: boolean;
}

/**
 * מחשב את לוח התזכורת של תור בזמן `now`. המועדים והכללים מגיעים מ-`computeReminderSendTime`
 * (reminder-send-time.ts); כאן מתווספים רק `latestSendAt` ו-`eligible` (כלל 7). לא נוגע במסד ולא שולח.
 * `bookedAt` = `createdAt` של התור. הפונקציה לא קוראת ל-`Date.now()` — `now` מועבר מבחוץ.
 */
export function getReminderSchedule(
  kind: ReminderKind,
  startTime: Date,
  createdAt: Date,
  now: Date,
): ReminderSchedule {
  const send = computeReminderSendTime(kind, startTime, { bookedAt: createdAt });
  const immediate = send.shift === 'immediate';

  // 24ש' רגיל: עד 12 שעות לפני התור (ניסיונות חוזרים). 3ש', כלל 12, ותזכורת 24ש' שנדחתה לחלון הבא
  // (`later`, תיקון מנהל כלל 2א — ראו Notes §23): עד MIN_LEAD לפני התור.
  const useLongCutoff = kind === '24h' && !immediate && send.shift !== 'later';
  const latestSendAt = new Date(startTime.getTime() - (useLongCutoff ? CUTOFF_LEAD_MS['24h'] : MIN_LEAD_3H_MS));

  // כלל 7: תור שנקבע אחרי המועד (+30 דקות) לא מקבל תזכורת. no_slot — אין מועד להשוות אליו.
  const timingOk =
    send.effectiveAt === null || createdAt.getTime() <= send.effectiveAt.getTime() + REMINDER_CATCHUP_SLACK_MS;
  const eligible = timingOk && now.getTime() <= latestSendAt.getTime();

  const plannedSendAt = send.effectiveAt ?? send.idealAt;
  const deferral: ReminderDeferral =
    send.shiftReason === 'quiet_hours' || send.shiftReason === 'shabbat' ? send.shiftReason : null;
  const willBeSkipped =
    !eligible || send.status === 'no_slot' || plannedSendAt.getTime() > latestSendAt.getTime();

  return {
    eligible,
    earliestSendAt: send.idealAt,
    plannedSendAt,
    latestSendAt,
    deferral,
    willBeSkipped,
    idealAt: send.idealAt,
    shift: send.shift,
    shiftReason: send.shiftReason,
    status: send.status,
    noSlotReason: send.noSlotReason,
    outsideAllowedHours: send.outsideAllowedHours,
  };
}

/**
 * עזר טהור (כלל 6 ב-§23): האם התזכורת "due" ברגע `now` — והאם הריצה הזו שולחת אותה.
 * - לא זכאית / no_slot → לא.
 * - immediate (כלל 12) → due מ-effectiveAt (= bookedAt), **ללא** שער שעות מותרות.
 * - earlier (סוף חלון) → due מ-effectiveAt − CRON_TICK_MS, ורק כש-`isAllowedSendTime(now)`.
 * - none / later → due מ-effectiveAt, ורק כש-`isAllowedSendTime(now)`.
 */
export function isReminderDueNow(schedule: ReminderSchedule, now: Date): boolean {
  if (!schedule.eligible || schedule.status !== 'ok') return false;
  const nowMs = now.getTime();
  const plannedMs = schedule.plannedSendAt.getTime();

  if (schedule.shift === 'immediate') return nowMs >= plannedMs;

  const dueFromMs = schedule.shift === 'earlier' ? plannedMs - CRON_TICK_MS : plannedMs;
  return nowMs >= dueFromMs && isAllowedSendTime(now);
}

/**
 * 23.4: טווח שאילתה רחב ל-startTime: [now + MIN_LEAD_3H_MS, now + נומינלי + SCAN_EXTRA_MS].
 * ה-from הוא הגבול התחתון המינימלי של כל הכללים (latestSendAt הנמוך ביותר = startTime − 2ש'), לכן אף תור
 * שיכול להישלח לא מחוץ לטווח. הסינון המדויק נעשה ב-JS (`getReminderSchedule` + `isReminderDueNow`).
 */
export function getReminderScanRange(kind: ReminderKind, now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() + MIN_LEAD_3H_MS),
    to: new Date(now.getTime() + NOMINAL_LEAD_MS[kind] + SCAN_EXTRA_MS[kind]),
  };
}

/** תוצאת ריצת תזכורות. `canceled` (21.4, תוספתי) = מספר התורים שדולגו בגלל ביטול תקף (תת-קבוצה של skipped). */
export interface ReminderRunResult {
  sent: number;
  skipped: number;
  mocked: number;
  canceled: number;
}

/** 21.4: לוג מצטבר בלבד (ספירה), ללא מזהים/PII. */
function logCanceledSkips(canceled: number): void {
  if (canceled > 0) {
    console.info(`[whatsapp/reminders] ${canceled} תזכורות דולגו: בוטלו ידנית (ביטול תקף)`);
  }
}

/**
 * claim אטומי לפני שליחה (16.6): `updateMany` עם תנאי `reminderXXhSentAt: null`.
 * ה-DB מבצע את העדכון המותנה כפעולה אחת; ריצה מקבילה שמגיעה אחרי מקבלת count=0.
 * הערך שנכתב הוא `claimedAt` (= now של הריצה) — כך ששחרור פוגע רק בתפיסה של אותה ריצה.
 */
async function claimAppointmentReminder(
  appointmentId: string,
  kind: ReminderKind,
  claimedAt: Date,
): Promise<boolean> {
  const result =
    kind === '24h'
      ? await prisma.appointment.updateMany({
          where: { id: appointmentId, reminder24hSentAt: null },
          data: { reminder24hSentAt: claimedAt },
        })
      : await prisma.appointment.updateMany({
          where: { id: appointmentId, reminder3hSentAt: null },
          data: { reminder3hSentAt: claimedAt },
        });
  return result.count > 0;
}

/** שחרור claim (שליחה נכשלה / חריגה) — מאפס את החותמת רק אם היא עדיין של התפיסה הזו. */
async function releaseAppointmentReminder(
  appointmentId: string,
  kind: ReminderKind,
  claimedAt: Date,
): Promise<void> {
  if (kind === '24h') {
    await prisma.appointment.updateMany({
      where: { id: appointmentId, reminder24hSentAt: claimedAt },
      data: { reminder24hSentAt: null },
    });
  } else {
    await prisma.appointment.updateMany({
      where: { id: appointmentId, reminder3hSentAt: claimedAt },
      data: { reminder3hSentAt: null },
    });
  }
}

/**
 * claim → שליחה → שחרור אם לא נשלח.
 * מחזיר true רק כשההודעה נשלחה. false = תור שנתפס בידי ריצה אחרת, או שליחה נכשלה (ייבדק שוב בריצה הבאה).
 * חריגה: השחרור מתבצע ואז החריגה נזרקת (כמו קודם — ללא שינוי התנהגות בטיפול בשגיאות).
 */
async function claimAndSendReminder(
  apt: ReminderAppointment,
  phone: string,
  kind: ReminderKind,
  templateName: 'appointment_reminder_24h' | 'appointment_reminder_3h',
  clinicAddress: string | null,
  claimedAt: Date,
): Promise<boolean> {
  const claimed = await claimAppointmentReminder(apt.id, kind, claimedAt);
  if (!claimed) return false;

  let delivered = false;
  try {
    delivered = await sendAppointmentReminder(apt, phone, templateName, clinicAddress);
  } catch (err) {
    await releaseAppointmentReminder(apt.id, kind, claimedAt);
    throw err;
  }
  if (!delivered) {
    await releaseAppointmentReminder(apt.id, kind, claimedAt);
  }
  return delivered;
}

// ─── שליחת תזכורות (משותף ל-24h / 3h) ────────────────────────────────────────

/**
 * 23.4: לולאת הריצה לסוג תזכורת אחד. סדר הבדיקות: טלפון → מועד (due: זכאות, הזזה, כלל 12, no_slot)
 * → ביטול תקף (21.4) → mock (17.8) → תקרת FAILED (17.7) → claim → שליחה → שחרור בכשל.
 */
async function sendRemindersForKind(kind: ReminderKind): Promise<ReminderRunResult> {
  const now = new Date();
  const templateName = REMINDER_TEMPLATE[kind];
  const { from, to } = getReminderScanRange(kind, now);
  // חותמת הסוג: reminder24hSentAt / reminder3hSentAt — תור שכבר נשלח לא נבחר שוב (גם catch-up).
  const sentFieldNull = kind === '24h' ? { reminder24hSentAt: null } : { reminder3hSentAt: null };

  const appointments = await prisma.appointment.findMany({
    where: {
      startTime: { gte: from, lte: to },
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      ...sentFieldNull,
    },
    include: { client: true, treatment: true },
  });

  const clinicAddress = getClinicAddress();
  if (!isRealMode() && !clinicAddress && appointments.length > 0) {
    console.warn('[whatsapp/reminders] mock: כתובת מרפאה חסרה — דילוג בלי שורת FAILED (ללא PII)');
  }
  // 21.4: ביטולים תקפים — שליפה אחת לכל הריצה (real ו-mock)
  const cancellations = await loadCancellationsByAppointment(
    appointments.map((a) => a.id),
    templateName,
  );
  let sent = 0;
  let skipped = 0;
  let capSkipped = 0;
  let canceledSkipped = 0;
  let mocked = 0;

  for (const apt of appointments) {
    if (!apt.client?.phone) {
      skipped++;
      continue;
    }
    // 23.4: מועד השליחה בפועל (§23) — לא שעות שקט/שבת מקומיות. לא due → דילוג בלי Message ובלי חותמת.
    const schedule = getReminderSchedule(kind, apt.startTime, apt.createdAt, now);
    if (!isReminderDueNow(schedule, now)) {
      skipped++;
      continue;
    }
    // 21.4: ביטול תקף → דילוג לפני cap/claim, בלי Message ובלי חותמת
    if (hasValidCancellation(cancellations, apt)) {
      canceledSkipped++;
      skipped++;
      continue;
    }
    // 17.8 (mock): שורת MOCK אחת לתור/תבנית — בלי claim, בלי חותמת ובלי תקרת FAILED
    if (!isRealMode()) {
      if (!clinicAddress || (await hasAnyReminderMessage(apt.id, templateName))) {
        skipped++;
        continue;
      }
      const logged = await sendAppointmentReminder(apt, apt.client.phone, templateName, clinicAddress);
      if (logged) mocked++;
      else skipped++;
      continue;
    }
    // 17.7: תקרת 3 כשלונות
    if (await hasReachedFailedCap({ sourceType: 'appointment', sourceId: apt.id, templateId: templateName })) {
      capSkipped++;
      skipped++;
      continue;
    }

    const delivered = await claimAndSendReminder(
      apt,
      apt.client.phone,
      kind,
      templateName,
      clinicAddress,
      now,
    );
    if (!delivered) {
      skipped++;
      continue;
    }

    sent++;
  }

  logCapSkips(capSkipped);
  logCanceledSkips(canceledSkipped);
  return { sent, skipped, mocked, canceled: canceledSkipped };
}

// ─── 24h reminder ────────────────────────────────────────────────────────────

/**
 * Send 24h appointment reminders (§23 / 23.4).
 * מועד השליחה = effectiveAt של `computeReminderSendTime` (הקדמה/דחייה לשעות מותרות, תקרת 48ש', כלל 12).
 * Guard field: reminder24hSentAt — null means not yet sent.
 */
export async function sendReminders24h(): Promise<ReminderRunResult> {
  return sendRemindersForKind('24h');
}

// ─── 3h reminder ─────────────────────────────────────────────────────────────

/**
 * Send 3h appointment reminders (§23 / 23.4).
 * מועד השליחה = effectiveAt (המועד המותר הקרוב, באותו יום קלנדרי של התור, לפחות שעתיים לפני).
 * Guard field: reminder3hSentAt — null means not yet sent.
 */
export async function sendReminders3h(): Promise<ReminderRunResult> {
  return sendRemindersForKind('3h');
}
