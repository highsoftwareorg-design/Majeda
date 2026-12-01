/**
 * lib/whatsapp/reminders.ts
 * Tasks 6.4 / 6.5 — sub-handlers for appointment reminder scheduling.
 * Task 14.6 — שליחה דרך sendTemplatedMessage (תבניות appointment_reminder_24h / _3h).
 *
 * Called from the consolidated cron handler (app/api/cron/run/route.ts).
 * Each function:
 *   1. Finds appointments in the relevant time window that haven't been reminded yet.
 *   2. Skips quiet hours / Shabbat.
 *   3. Claims the appointment atomically (16.6): updateMany({ where: { id, reminderXXhSentAt: null } }) BEFORE sending.
 *      count=0 → another run already claimed it → skipped (no Message, no send).
 *   4. Creates a Message record and sends via the template helper.
 *   5. Keeps the claim only when the send succeeded. FAILED / exception → claim released (reminderXXhSentAt back to null)
 *      so the next run inside the window retries (same retry behavior as 14.6). Sequential runs are protected by the claim.
 *
 * הערה (16.6): ללא מיגרציה/unique במסד. ה-claim הוא תנאי אטומי על שורת התור; שחרור מותנה לחותמת של אותה תפיסה בלבד.
 * ריצות שמקבילות זו לזו מוגנות על ידי ה-claim; השחרור הוא best-effort (אם נפל בין claim לשחרור — התור יישאר תפוס עד שחרור ידני).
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

/** סוג התזכורת — קובע איזו חותמת נתפסת/משתחררת. */
type ReminderKind = '24h' | '3h';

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
 * Window: appointments starting between 23:50 and 24:10 from now.
 * Guard field: reminder24hSentAt — null means not yet sent.
 */
export async function sendReminders24h(): Promise<{ sent: number; skipped: number }> {
  const now = new Date();
  // 23:50 from now
  const windowStart = new Date(now.getTime() + (24 * 60 - 10) * 60 * 1000);
  // 24:10 from now
  const windowEnd = new Date(now.getTime() + (24 * 60 + 10) * 60 * 1000);

  const appointments = await prisma.appointment.findMany({
    where: {
      startTime: { gte: windowStart, lte: windowEnd },
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      reminder24hSentAt: null,
    },
    include: { client: true, treatment: true },
  });

  const clinicAddress = getClinicAddress();
  let sent = 0;
  let skipped = 0;

  for (const apt of appointments) {
    if (!apt.client?.phone) {
      skipped++;
      continue;
    }
    if (isQuietHour(now) || isShabbat(now)) {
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

  return { sent, skipped };
}

// ─── 3h reminder ─────────────────────────────────────────────────────────────

/**
 * Send 3h appointment reminders.
 * Window: appointments starting between 2:50 and 3:10 from now.
 * Guard field: reminder3hSentAt — null means not yet sent.
 */
export async function sendReminders3h(): Promise<{ sent: number; skipped: number }> {
  const now = new Date();
  // 2:50 from now
  const windowStart = new Date(now.getTime() + (3 * 60 - 10) * 60 * 1000);
  // 3:10 from now
  const windowEnd = new Date(now.getTime() + (3 * 60 + 10) * 60 * 1000);

  const appointments = await prisma.appointment.findMany({
    where: {
      startTime: { gte: windowStart, lte: windowEnd },
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      reminder3hSentAt: null,
    },
    include: { client: true, treatment: true },
  });

  const clinicAddress = getClinicAddress();
  let sent = 0;
  let skipped = 0;

  for (const apt of appointments) {
    if (!apt.client?.phone) {
      skipped++;
      continue;
    }
    if (isQuietHour(now) || isShabbat(now)) {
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

  return { sent, skipped };
}
