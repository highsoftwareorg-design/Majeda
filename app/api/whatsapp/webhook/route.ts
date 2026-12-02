/**
 * הערת אבטחה (§13.6): נתיב זה ציבורי בכוונה (allowlist ב-`lib/auth/public-paths.ts`).
 * האימות הוא חתימת Twilio (`X-Twilio-Signature`) ב-`TwilioWhatsAppService.parseWebhookEvent`
 * (חתימה לא תקינה → null → הבקשה אינה מעובדת). ב-GET האימות הוא `hub.verify_token`.
 * אין להוסיף `auth()` כאן — Twilio/Meta אינם שולחים עוגיית session.
 */

/**
 * app/api/whatsapp/webhook/route.ts
 * Task 6.6 — Webhook לקבלת עדכוני סטטוס ותשובות מהירות מ-WhatsApp (FR-WA-03, FR-WA-06).
 * Task 17.3 — תור עתידי קרוב ביותר, נרמול טקסט הסרה/אישור, עדכוני סטטוס מונוטוניים וקוד שגיאה.
 *
 * GET  — אימות ה-webhook (Meta/Twilio verification challenge).
 * POST — קבלת אירועי WhatsApp: עדכוני סטטוס מסירה/קריאה ותשובות מהירות מלקוחות.
 *
 * הערה אבטחה: האנדפוינט חייב להחזיר 200 תמיד (גם לאחר שגיאה) כדי למנוע
 * retry-storm מ-Twilio/Meta. לוגיקת ה-business רצה בתוך try/catch.
 *
 * הערה פרטיות (§11): אין ללוג מספרי טלפון או פרטי PII. שגיאות טכניות בלבד.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { whatsappService } from "@/lib/whatsapp/index";
import { describeTwilioError } from "@/lib/whatsapp/twilio";
import {
  isChangeRequestText,
  isConfirmText,
  isOptOutText,
} from "@/lib/whatsapp/inbound-text";
import type { AppointmentStatus } from "@prisma/client";

// Token לאימות ה-webhook (Meta hub.verify_token) — חייב להתאים לערך שהוגדר ב-Meta/Twilio.
const VERIFY_TOKEN = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? "";

// ---------------------------------------------------------------------------
// GET — אימות ה-webhook (Meta verification challenge)
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

// ---------------------------------------------------------------------------
// סטטוסי הודעה (FR-WA-03) — מפה מפורשת ומונוטונית
// ---------------------------------------------------------------------------

/**
 * מפת סטטוסי Twilio לסטטוסי Message. סטטוס שאינו במפה (queued, accepted, sending, scheduled, ...)
 * מתעלמים בו — לא נשמר ערך שרירותי ב-DB.
 */
const TWILIO_STATUS_TO_MESSAGE_STATUS: ReadonlyMap<string, string> = new Map([
  ["sent", "SENT"],
  ["delivered", "DELIVERED"],
  ["read", "READ"],
  ["failed", "FAILED"],
  ["undelivered", "FAILED"],
]);

/**
 * סטטוסים קודמים מותרים לכל סטטוס חדש. העדכון מתבצע רק אם הרשומה נמצאת באחד מהם,
 * כך שלעולם לא חוזרים אחורה ולא דורסים סטטוס מתקדם יותר (למשל DELIVERED/READ ב-FAILED).
 * מצב MOCK אינו ברשימה ולכן אינו נדרס.
 */
const ALLOWED_PREVIOUS_STATUSES: Readonly<Record<string, readonly string[]>> = {
  SENT: ["PENDING", "SENDING"],
  DELIVERED: ["PENDING", "SENDING", "SENT"],
  READ: ["PENDING", "SENDING", "SENT", "DELIVERED"],
  FAILED: ["PENDING", "SENDING", "SENT"],
};

/** בניית נתוני העדכון לסטטוס מסוים (חותמות זמן וקוד שגיאה רק כשרלוונטיים). */
function buildStatusUpdateData(
  newStatus: string,
  errorCode: string | undefined
): Record<string, unknown> {
  const data: Record<string, unknown> = { status: newStatus };
  if (newStatus === "DELIVERED") data.deliveredAt = new Date();
  if (newStatus === "READ") data.readAt = new Date();
  if (newStatus === "SENT") data.sentAt = new Date();
  if (newStatus === "FAILED" && errorCode) {
    data.errorCode = errorCode;
    data.errorMessage = describeTwilioError(errorCode);
  }
  return data;
}

/**
 * התור הקרוב ביותר בעתיד (SCHEDULED/CONFIRMED) של הלקוח/ה.
 * תורים שעברו (שנשארו SCHEDULED) אינם נבחרים. אין תור עתידי → null.
 */
async function findNextUpcomingAppointment(clientId: string) {
  return prisma.appointment.findFirst({
    where: {
      clientId,
      status: { in: ["SCHEDULED", "CONFIRMED"] as AppointmentStatus[] },
      startTime: { gte: new Date() },
    },
    orderBy: { startTime: "asc" },
  });
}

// ---------------------------------------------------------------------------
// POST — קבלת אירועי WhatsApp (סטטוס + הודעות נכנסות)
// ---------------------------------------------------------------------------

/**
 * קריאת גוף הבקשה לפי Content-Type (task 14.5).
 * Twilio שולח `application/x-www-form-urlencoded` (שדות טופס: MessageSid, From, Body, ButtonPayload...)
 * ולא JSON — קריאה ב-`req.json()` הייתה זורקת ולא מעבדת אף אירוע בפרודקשן.
 * חתימת Twilio (`X-Twilio-Signature`) מחושבת על פרמטרי הטופס, לכן מחזירים אותם כ-record של מחרוזות.
 * JSON נשאר נתמך (מסלול בדיקות/מוקים).
 */
async function readWebhookBody(req: NextRequest): Promise<unknown> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(await req.text());
    const result: Record<string, string> = {};
    params.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }
  return req.json();
}

export async function POST(req: NextRequest) {
  try {
    const body = await readWebhookBody(req);
    const signature = req.headers.get("x-twilio-signature") ?? "";

    // ניתוח האירוע — מחזיר null אם החתימה אינה תקינה (במצב mock — תמיד תקינה).
    const event = whatsappService.parseWebhookEvent(body, signature);
    if (!event) {
      return NextResponse.json({ received: true });
    }

    // -----------------------------------------------------------------------
    // עדכון סטטוס מסירה/קריאה של הודעה (FR-WA-03) — מונוטוני, סטטוס לא מוכר מתעלמים
    // -----------------------------------------------------------------------
    if (event.type === "status_update" && event.messageId && event.status) {
      const newStatus = TWILIO_STATUS_TO_MESSAGE_STATUS.get(event.status.toLowerCase());

      if (newStatus) {
        // עדכון לפי externalId (Twilio Message SID), רק מסטטוס קודם מותר
        await prisma.message.updateMany({
          where: {
            externalId: event.messageId,
            status: { in: [...ALLOWED_PREVIOUS_STATUSES[newStatus]] },
          },
          data: buildStatusUpdateData(newStatus, event.errorCode),
        });
      }
    }

    // -----------------------------------------------------------------------
    // טיפול בהודעות נכנסות (FR-WA-06) — תשובות מהירות ובקשות הסרה
    // -----------------------------------------------------------------------
    if (event.type === "inbound_message" && event.from && (event.body || event.buttonPayload)) {
      const phone = event.from.replace("whatsapp:", "");
      const client = await prisma.client.findFirst({ where: { phone } });

      // שמירת ההודעה הנכנסת (task 14.5) — ללא תוכן (content=null) למזעור PII; מזהה לקוח/ה אם נמצא.
      // משמשת לחישוב חלון שירות של 24 שעות (lib/whatsapp/session-window.ts).
      await prisma.message.create({
        data: {
          clientId: client?.id ?? null,
          channel: "whatsapp",
          direction: "inbound",
          status: "DELIVERED",
        },
      });

      // זיהוי לפי ButtonPayload (לחיצה על כפתור תבנית) או לפי טקסט חופשי מנורמל (inbound-text.ts).
      const bodyText = event.body ?? "";
      const isConfirm = event.buttonPayload === "appt_confirm" || isConfirmText(bodyText);
      const isChangeRequest =
        event.buttonPayload === "appt_change" || isChangeRequestText(bodyText);
      const isOptOut = event.buttonPayload === "promo_optout" || isOptOutText(bodyText);

      // ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
      // תשובה מהירה "מאשרת" — אישור תור + AppointmentStatusHistory
      // ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
      if (isConfirm) {
        if (client) {
          const appointment = await findNextUpcomingAppointment(client.id);
          if (appointment && appointment.status !== "CONFIRMED") {
            // שמירת שינוי סטטוס + יצירת AppointmentStatusHistory בטרנזקציה אחת
            await prisma.$transaction([
              prisma.appointment.update({
                where: { id: appointment.id },
                data: { status: "CONFIRMED" },
              }),
              prisma.appointmentStatusHistory.create({
                data: {
                  appointmentId: appointment.id,
                  fromStatus: appointment.status,
                  toStatus: "CONFIRMED",
                  changedBy: "whatsapp_reply",
                },
              }),
            ]);
          }
        }
      }

      // ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
      // תשובה מהירה "צריכה לשנות" — סימון בהערות התור
      // ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
      if (isChangeRequest) {
        if (client) {
          const appointment = await findNextUpcomingAppointment(client.id);
          if (appointment) {
            const existingNotes = appointment.notes ?? "";
            await prisma.appointment.update({
              where: { id: appointment.id },
              data: {
                notes: `${existingNotes}\nלקוח/ה ביקש/ה שינוי — לטיפול קבלה`.trim(),
              },
            });
          }
        }
      }

      // ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
      // בקשת הסרה מרשימת תפוצה — STOP / הסר / הסרה / הסירי / הסר אותי (FR-WA-06, SRS §11.3)
      // ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
      if (isOptOut) {
        // עדכון הסכמת הדיוור ל-none — תיעוד מתי ואיך בוטלה ההסכמה (SRS §11.3)
        await prisma.client.updateMany({
          where: { phone },
          data: {
            marketingConsentChannel: "none",
            marketingConsentAt: new Date(),
          },
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    // תמיד מחזירים 200 כדי למנוע retry-storm מ-Twilio/Meta
    console.error("Webhook processing error:", error);
    return NextResponse.json({ received: true });
  }
}
