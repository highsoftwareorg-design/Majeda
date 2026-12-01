/**
 * lib/whatsapp/reminders.ts
 * Tasks 6.4 / 6.5 — sub-handlers for appointment reminder scheduling.
 * Task 14.6 — שליחה דרך sendTemplatedMessage (תבניות appointment_reminder_24h / _3h).
 *
 * Called from the consolidated cron handler (app/api/cron/run/route.ts).
 * Each function:
 *   1. Finds appointments in the relevant time window that haven't been reminded yet.
 *   2. Skips quiet hours / Shabbat.
 *   3. Creates a Message record and sends via the template helper.
 *   4. Stamps the reminderXXhSentAt field ONLY when the send succeeded (FAILED → not stamped, retried on a later run).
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
import {
  clientNameOrFallback,
  formatReminderDate,
  formatReminderTime,
  stripLeadingTreatmentWord,
} from '@/lib/whatsapp/template-values';

/** הצורה של תור שנשלף עם לקוח/ה וטיפול (include: client, treatment). */
interface ReminderAppointment {
  id: string;
  startTime: Date;
  client: { id: string; firstName: string; phone: string | null };
  treatment: { name: string } | null;
}

/**
 * ערכי התבנית לפי המפתחות הסמנטיים ב-template-definitions (firstName, treatment, date, time, address).
 * ההלפר ממפה רק את המפתחות שב-variableMap של התבנית, לכן מספקים את כולם.
 */
function buildReminderValues(apt: ReminderAppointment, clinicAddress: string): Record<string, string> {
  return {
    firstName: clientNameOrFallback(apt.client.firstName),
    treatment: stripLeadingTreatmentWord(apt.treatment?.name ?? ''),
    date: formatReminderDate(apt.startTime),
    time: formatReminderTime(apt.startTime),
    address: clinicAddress,
  };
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
    values: buildReminderValues(apt, clinicAddress),
    messageId: message.id,
    clientId: apt.client.id,
  });

  return result.ok;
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

    const delivered = await sendAppointmentReminder(
      apt,
      apt.client.phone,
      'appointment_reminder_24h',
      clinicAddress,
    );
    if (!delivered) {
      skipped++;
      continue;
    }

    await prisma.appointment.update({
      where: { id: apt.id },
      data: { reminder24hSentAt: now },
    });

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

    const delivered = await sendAppointmentReminder(
      apt,
      apt.client.phone,
      'appointment_reminder_3h',
      clinicAddress,
    );
    if (!delivered) {
      skipped++;
      continue;
    }

    await prisma.appointment.update({
      where: { id: apt.id },
      data: { reminder3hSentAt: now },
    });

    sent++;
  }

  return { sent, skipped };
}
