/**
 * lib/whatsapp/reminders.ts
 * Tasks 6.4 / 6.5 — sub-handlers for appointment reminder scheduling.
 * Task 14.6 — שליחה דרך sendTemplatedMessage (תבניות appointment_reminder_24h / _3h).
 *
 * Called from the consolidated cron handler (app/api/cron/run/route.ts).
 * Each function:
 *   1. Finds appointments in the relevant time window that haven't been reminded yet.
 *   2. Skips quiet hours / Shabbat.
 *   2א. (17.7) תקרת 3 כשלונות לתור/סוג תזכורת (retry-cap.ts) — הושגה → דילוג לפני ה-claim, בלי שורה חדשה.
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
 * חלון התזכורת (17.6): בסיס ±30 דקות סביב הזמן הנומינלי, עם catch-up עד ה-cutoff:
 *   24h: התור מרוחק ב-[12h, 24h30m] מהריצה. 3h: מרוחק ב-[1h, 3h30m] מהריצה.
 *   אחרי ה-cutoff לעולם לא שולחים. תזכורת שהנומינלי שלה נפל בשעות שקט/שבת נשלחת בריצה המותרת הראשונה בחלון.
 *   תור שנקבע אחרי גבול העליון של החלון (startTime − נומינלי + 30 דקות) לא מקבל catch-up (ראו isBookedTooLateForReminder).
 *
 * כתובת המרפאה: `CLINIC_ADDRESS`. חסרה → Message FAILED (missing_clinic_address), בלי שליחה וללא ערך ריק.
 * פרטיות: Message.content שומר רק מזהה תור (ללא שם/טלפון).
 */

import { prisma } from '@/lib/db/prisma';
import { isQuietHour, isShabbat } from '@/lib/whatsapp/quiet-hours';
import {
  getClinicAddress,
  sendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE,
  MISSING_CLINIC_ADDRESS_MESSAGE,
} from '@/lib/whatsapp/send-with-template';
import { buildAppointmentTemplateValues } from '@/lib/whatsapp/template-values';
import { hasReachedFailedCap, logCapSkips } from '@/lib/whatsapp/retry-cap';
import { isRealMode } from '@/lib/whatsapp/mode';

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
  const row = await prisma.message.findFirst({
    where: { sourceType: 'appointment', sourceId: appointmentId, templateId: templateName },
    select: { id: true },
  });
  return row !== null;
}

/** סוג התזכורת — קובע איזו חותמת נתפסת/משתחררת. */
export type ReminderKind = '24h' | '3h';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** הזמן הנומינלי לפני התור (24h / 3h). */
const NOMINAL_LEAD_MS: Record<ReminderKind, number> = {
  '24h': 24 * HOUR_MS,
  '3h': 3 * HOUR_MS,
};

/** cutoff: התור קרוב מדי (פחות מזה לפני התור) — לא שולחים לעולם. */
const CUTOFF_LEAD_MS: Record<ReminderKind, number> = {
  '24h': 12 * HOUR_MS,
  '3h': 1 * HOUR_MS,
};

/** חלון בסיס ±30 דקות: הגבול העליון הוא הזמן הנומינלי + 30 דקות. */
export const REMINDER_WINDOW_SLACK_MS = 30 * MINUTE_MS;

/**
 * חלון השאילתה לתזכורת בזמן `now`: startTime בין now+cutoff ל-now+נומינלי+30 דקות.
 * שווה ערך ל-[cutoff, נומינלי+30m] של (startTime − now).
 */
export function getReminderWindow(kind: ReminderKind, now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() + CUTOFF_LEAD_MS[kind]),
    to: new Date(now.getTime() + NOMINAL_LEAD_MS[kind] + REMINDER_WINDOW_SLACK_MS),
  };
}

/**
 * עזר טהור: האם תור מזכה לתזכורת בזמן `now`. גבולות הכלה (>= ו-<=).
 * 24h: startTime − now ∈ [12h, 24h30m]. 3h: startTime − now ∈ [1h, 3h30m].
 */
export function getReminderEligibility(kind: ReminderKind, startTime: Date, now: Date): boolean {
  const { from, to } = getReminderWindow(kind, now);
  const t = startTime.getTime();
  return t >= from.getTime() && t <= to.getTime();
}

/**
 * תור שנקבע אחרי גבול העליון של החלון (startTime − נומינלי + 30 דקות) לא מקבל catch-up:
 * ללא ההגנה הזו תור שנקבע 20 שעות לפני היה מקבל מיד גם "תזכורת 24h" (כבר קיבל אישור תור).
 * הסינון ב-JS אחרי findMany (אי אפשר להשוות עמודה לעמודה ב-Prisma where).
 */
export function isBookedTooLateForReminder(kind: ReminderKind, startTime: Date, createdAt: Date): boolean {
  const upperEdge = startTime.getTime() - NOMINAL_LEAD_MS[kind] + REMINDER_WINDOW_SLACK_MS;
  return createdAt.getTime() > upperEdge;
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

// ─── 24h reminder ────────────────────────────────────────────────────────────

/**
 * Send 24h appointment reminders.
 * Window (17.6): appointments starting 12h to 24h30m from now (cutoff 12h; ±30 דקות סביב 24h + catch-up).
 * Guard field: reminder24hSentAt — null means not yet sent.
 */
export async function sendReminders24h(): Promise<{ sent: number; skipped: number; mocked: number }> {
  const now = new Date();
  const { from: windowStart, to: windowEnd } = getReminderWindow('24h', now);

  const appointments = await prisma.appointment.findMany({
    where: {
      startTime: { gte: windowStart, lte: windowEnd },
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      reminder24hSentAt: null,
    },
    include: { client: true, treatment: true },
  });

  const clinicAddress = getClinicAddress();
  if (!isRealMode() && !clinicAddress && appointments.length > 0) {
    console.warn('[whatsapp/reminders] mock: כתובת מרפאה חסרה — דילוג בלי שורת FAILED (ללא PII)');
  }
  let sent = 0;
  let skipped = 0;
  let capSkipped = 0;
  let mocked = 0;

  for (const apt of appointments) {
    if (!apt.client?.phone) {
      skipped++;
      continue;
    }
    if (isBookedTooLateForReminder('24h', apt.startTime, apt.createdAt)) {
      skipped++;
      continue;
    }
    if (isQuietHour(now) || isShabbat(now)) {
      skipped++;
      continue;
    }
    // 17.8 (mock): שורת MOCK אחת לתור/תבנית — בלי claim, בלי חותמת ובלי תקרת FAILED
    if (!isRealMode()) {
      if (!clinicAddress || (await hasAnyReminderMessage(apt.id, 'appointment_reminder_24h'))) {
        skipped++;
        continue;
      }
      const logged = await sendAppointmentReminder(apt, apt.client.phone, 'appointment_reminder_24h', clinicAddress);
      if (logged) mocked++;
      else skipped++;
      continue;
    }
    // 17.7: תקרת 3 כשלונות
    if (await hasReachedFailedCap({ sourceType: 'appointment', sourceId: apt.id, templateId: 'appointment_reminder_24h' })) {
      capSkipped++;
      skipped++;
      continue;
    }

    const delivered = await claimAndSendReminder(
      apt,
      apt.client.phone,
      '24h',
      'appointment_reminder_24h',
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
  return { sent, skipped, mocked };
}

// ─── 3h reminder ─────────────────────────────────────────────────────────────

/**
 * Send 3h appointment reminders.
 * Window (17.6): appointments starting 1h to 3h30m from now (cutoff 1h; ±30 דקות סביב 3h + catch-up).
 * Guard field: reminder3hSentAt — null means not yet sent.
 */
export async function sendReminders3h(): Promise<{ sent: number; skipped: number; mocked: number }> {
  const now = new Date();
  const { from: windowStart, to: windowEnd } = getReminderWindow('3h', now);

  const appointments = await prisma.appointment.findMany({
    where: {
      startTime: { gte: windowStart, lte: windowEnd },
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      reminder3hSentAt: null,
    },
    include: { client: true, treatment: true },
  });

  const clinicAddress = getClinicAddress();
  if (!isRealMode() && !clinicAddress && appointments.length > 0) {
    console.warn('[whatsapp/reminders] mock: כתובת מרפאה חסרה — דילוג בלי שורת FAILED (ללא PII)');
  }
  let sent = 0;
  let skipped = 0;
  let capSkipped = 0;
  let mocked = 0;

  for (const apt of appointments) {
    if (!apt.client?.phone) {
      skipped++;
      continue;
    }
    if (isBookedTooLateForReminder('3h', apt.startTime, apt.createdAt)) {
      skipped++;
      continue;
    }
    if (isQuietHour(now) || isShabbat(now)) {
      skipped++;
      continue;
    }
    // 17.8 (mock): שורת MOCK אחת לתור/תבנית — בלי claim, בלי חותמת ובלי תקרת FAILED
    if (!isRealMode()) {
      if (!clinicAddress || (await hasAnyReminderMessage(apt.id, 'appointment_reminder_3h'))) {
        skipped++;
        continue;
      }
      const logged = await sendAppointmentReminder(apt, apt.client.phone, 'appointment_reminder_3h', clinicAddress);
      if (logged) mocked++;
      else skipped++;
      continue;
    }
    // 17.7: תקרת 3 כשלונות
    if (await hasReachedFailedCap({ sourceType: 'appointment', sourceId: apt.id, templateId: 'appointment_reminder_3h' })) {
      capSkipped++;
      skipped++;
      continue;
    }

    const delivered = await claimAndSendReminder(
      apt,
      apt.client.phone,
      '3h',
      'appointment_reminder_3h',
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
  return { sent, skipped, mocked };
}
