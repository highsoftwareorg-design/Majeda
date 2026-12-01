/**
 * lib/whatsapp/notifications.ts
 * Task 6.3 — שליחת הודעת אישור מיידית בעת קביעת תור (FR-WA-01).
 * Task 14.6 — השליחה דרך sendTemplatedMessage. appointment_confirmation עדיין ללא תבנית מאושרת:
 *   בתוך חלון 24 שעות נשלח טקסט חופשי (fallbackBody), מחוץ לחלון → FAILED (no_approved_template).
 *   TODO: להגדיר תבנית UTILITY לאישור תור (ולאשר ב-Meta) ואז להוסיף אותה ל-template-definitions.
 *
 * שימוש:
 *   import { sendAppointmentConfirmation } from "@/lib/whatsapp/notifications";
 *   sendAppointmentConfirmation(appointmentId).catch(console.error);
 */

import { prisma } from "@/lib/db/prisma";
import { isQuietHour, isShabbat } from "@/lib/whatsapp/quiet-hours";
import {
  getClinicAddress,
  sendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE,
  MISSING_CLINIC_ADDRESS_MESSAGE,
} from "@/lib/whatsapp/send-with-template";
import {
  clientNameOrFallback,
  stripLeadingTreatmentWord,
} from "@/lib/whatsapp/template-values";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

const ISRAEL_TZ = "Asia/Jerusalem";
const TEMPLATE_NAME = "appointment_confirmation";

/**
 * שולח הודעת אישור WhatsApp ללקוח/ה לאחר קביעת תור.
 * - יוצר רשומת Message ב-DB (תמיד).
 * - בשעות שקטות / שבת — משאיר כ-PENDING לשליחה מאוחרת ע"י cron.
 * - במצב mock (WHATSAPP_MODE != "real") — Message.status=MOCK.
 * - כתובת מרפאה חסרה (CLINIC_ADDRESS) — Message FAILED (missing_clinic_address), בלי שליחה.
 */
export async function sendAppointmentConfirmation(
  appointmentId: string
): Promise<void> {
  // 1. שליפת התור + לקוח + טיפול מה-DB
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      client: true,
      treatment: true,
    },
  });

  // אם אין תור, או ללקוח/ה אין טלפון — אין מה לשלוח
  if (!appointment || !appointment.client?.phone) return;

  const startTime = appointment.startTime;
  const zonedTime = toZonedTime(startTime, ISRAEL_TZ);
  const dateStr = format(zonedTime, "dd/MM/yyyy");
  const timeStr = format(zonedTime, "HH:mm");
  const treatmentName = appointment.treatment?.name ?? "הטיפול";
  // therapist הוא שדה טקסט חופשי (לא קישור ל-User בשלב זה)
  const therapistName = appointment.therapist ?? "";
  const clientName =
    `${appointment.client.firstName} ${appointment.client.lastName}`.trim();
  const clinicAddress = getClinicAddress();

  // 2. כתובת חסרה — לא שולחים ערך ריק; רושמים Message FAILED
  if (!clinicAddress) {
    await prisma.message.create({
      data: {
        clientId: appointment.client.id,
        channel: "whatsapp",
        templateId: TEMPLATE_NAME,
        content: { appointmentId },
        direction: "outbound",
        status: "FAILED",
        errorCode: MISSING_CLINIC_ADDRESS_CODE,
        errorMessage: MISSING_CLINIC_ADDRESS_MESSAGE,
        sourceType: "appointment",
        sourceId: appointmentId,
      },
    });
    return;
  }

  const wazeLink = `https://waze.com/ul?q=${encodeURIComponent(clinicAddress)}`;

  const variables: Record<string, string> = {
    name: clientName,
    date: dateStr,
    time: timeStr,
    treatment: treatmentName,
    therapist: therapistName,
    address: clinicAddress,
    wazeLink,
  };

  // 3. יצירת רשומת Message בסטטוס PENDING
  const message = await prisma.message.create({
    data: {
      clientId: appointment.client.id,
      channel: "whatsapp",
      templateId: TEMPLATE_NAME,
      content: variables,
      direction: "outbound",
      status: "PENDING",
      sourceType: "appointment",
      sourceId: appointmentId,
    },
  });

  // 4. בדיקת שעות שקטות / שבת — לא שולחים; ה-cron יטפל בהמשך
  const now = new Date();
  if (isQuietHour(now) || isShabbat(now)) {
    return;
  }

  // 5. טקסט חופשי לתוך חלון 24 שעות (אין תבנית מאושרת לאישור תור — ראו TODO בראש הקובץ)
  const firstName = clientNameOrFallback(appointment.client.firstName);
  const treatmentPhrase = stripLeadingTreatmentWord(appointment.treatment?.name ?? "");
  const fallbackBody =
    `שלום ${firstName}, התור שלך ב-MAJIDA Beauté Center` +
    (treatmentPhrase ? ` לטיפול ${treatmentPhrase}` : "") +
    ` נקבע ליום ${dateStr} בשעה ${timeStr}. כתובת: ${clinicAddress}.`;

  // 6. שליחה דרך העזר המאוחד (mock או Twilio לפי WHATSAPP_MODE)
  await sendTemplatedMessage({
    to: appointment.client.phone,
    templateName: TEMPLATE_NAME,
    values: {
      firstName,
      treatment: treatmentPhrase,
      date: dateStr,
      time: timeStr,
      address: clinicAddress,
    },
    messageId: message.id,
    clientId: appointment.client.id,
    fallbackBody,
  });
}
