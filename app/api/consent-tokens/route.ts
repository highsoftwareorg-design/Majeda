/**
 * API ליצירת קישורי חתימה חד-פעמיים לטפסי הסכמה (משימה 7.4, FR-CF-06 חלק א').
 *
 * POST /api/consent-tokens
 *   Body: { clientId: string, templateId: string, appointmentId?: string }
 *
 *   - אם קיים כבר SignedConsent לא חתום (signedAt=null) בתוקף לאותו
 *     clientId+templateId+appointmentId — מחזיר את ה-token הקיים (אידמפוטנטי).
 *   - אחרת — יוצר SignedConsent חדש עם signingToken (UUID), תוקף 72 שעות,
 *     ושולח הודעת WhatsApp (תבנית consent_signing_link) דרך sendTemplatedMessage עם קישור החתימה.
 *   - תבנית שאינה פעילה (isActive=false) → 409, גם במסלול הטוקן הקיים (משימה 18.8).
 *
 * הערה (פרטיות — §11): אין להדפיס ללוג מזהי לקוחות או מידע רפואי.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { sendTemplatedMessage } from "@/lib/whatsapp/send-with-template";
import { clientNameOrFallback } from "@/lib/whatsapp/template-values";
import { auth } from "@/lib/auth/auth";

/**
 * כתובת האפליקציה לבניית קישור החתימה (`/sign/<token>`).
 * סדר עדיפות: NEXT_PUBLIC_APP_URL ואז NEXT_PUBLIC_SITE_URL. ערך ריק/רווחים נחשב כחסר.
 * סלאש סופי מוסר. אין fallback ל-localhost — אם אין כתובת מחזירים null והבקשה נכשלת.
 */
function resolveAppUrl(): string | null {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    "";
  const normalized = raw.replace(/\/+$/, "");
  return normalized || null;
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "גוף הבקשה אינו JSON תקין" },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "נתונים חסרים" }, { status: 400 });
  }

  const data = body as Record<string, unknown>;
  const clientId =
    typeof data.clientId === "string" ? data.clientId.trim() : "";
  const templateId =
    typeof data.templateId === "string" ? data.templateId.trim() : "";
  const appointmentId =
    typeof data.appointmentId === "string" && data.appointmentId.trim()
      ? data.appointmentId.trim()
      : null;

  if (!clientId || !templateId) {
    return NextResponse.json(
      { error: "clientId ו-templateId חובה" },
      { status: 400 }
    );
  }

  try {
    // שליפת הלקוח והתבנית במקביל — לפני חיפוש ה-existing, כדי ש"תבנית פעילה בלבד"
    // יחול גם על מסלול הטוקן הקיים (אחרת היה מוחזר קישור לתבנית שבוטלה).
    const [client, template] = await Promise.all([
      prisma.client.findUnique({ where: { id: clientId } }),
      prisma.consentTemplate.findUnique({ where: { id: templateId } }),
    ]);

    if (!client) {
      return NextResponse.json(
        { error: "לקוח/ה לא נמצאו" },
        { status: 404 }
      );
    }

    if (!template) {
      return NextResponse.json(
        { error: "תבנית הסכמה לא נמצאה" },
        { status: 404 }
      );
    }

    // תבנית שבוטלה (isActive=false) — לא יוצרים קישור חתימה ולא מחזירים טוקן קיים.
    // בדיקה "לא פעיל" (ולא "פעיל") כדי להיכשל סגור גם אם הערך חסר.
    if (!template.isActive) {
      return NextResponse.json(
        {
          error:
            "תבנית ההסכמה אינה פעילה — לא ניתן ליצור קישור חתימה",
        },
        { status: 409 }
      );
    }

    // בדיקה אם קיים SignedConsent לא חתום ובתוקף לאותו שילוב
    const existing = await prisma.signedConsent.findFirst({
      where: {
        clientId,
        templateId,
        appointmentId: appointmentId ?? null,
        signedAt: null,
        signingTokenExpiresAt: { gt: new Date() },
      },
    });

    if (existing && existing.signingToken) {
      return NextResponse.json({
        signingToken: existing.signingToken,
        signedConsentId: existing.id,
        existing: true,
      });
    }

    // כתובת האפליקציה חייבת להיות מוגדרת לפני יצירת טוקן/רשומה/הודעה —
    // אחרת נישאר עם טוקן יתום ו-Message ללא שליחה. ללא fallback ל-localhost.
    const appUrl = resolveAppUrl();
    if (!appUrl) {
      console.error(
        "[POST /api/consent-tokens] NEXT_PUBLIC_APP_URL / NEXT_PUBLIC_SITE_URL אינם מוגדרים"
      );
      return NextResponse.json(
        {
          error:
            "כתובת האתר (NEXT_PUBLIC_APP_URL) לא מוגדרת — לא ניתן ליצור קישור חתימה",
        },
        { status: 500 }
      );
    }

    // יצירת טוקן חתימה חד-פעמי (72 שעות תוקף)
    const signingToken = crypto.randomUUID();
    const signingTokenExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

    // יצירת רשומת SignedConsent
    const signedConsent = await prisma.signedConsent.create({
      data: {
        clientId,
        templateId,
        appointmentId: appointmentId ?? null,
        templateVersion: template.version,
        signingToken,
        signingTokenExpiresAt,
        fieldValues: {},
      },
    });

    // שליחת הודעת WhatsApp עם קישור החתימה
    const signingUrl = `${appUrl}/sign/${signingToken}`;
    const clientName =
      `${client.firstName} ${client.lastName}`.trim();

    if (client.phone) {
      // רישום הודעה ב-DB לפני השליחה
      const message = await prisma.message.create({
        data: {
          clientId,
          channel: "whatsapp",
          templateId: "consent_signing_link",
          content: { name: clientName, signingUrl },
          direction: "outbound",
          status: "PENDING",
          sourceType: "consent",
          sourceId: signedConsent.id,
        },
      });

      // שליחה דרך העזר המאוחד (תבנית מאושרת / חלון 24 שעות / Mock לפי WHATSAPP_MODE).
      // העזר אינו זורק: כשל שליחה מסומן ב-Message כ-FAILED וה-token נשמר בכל מקרה.
      await sendTemplatedMessage({
        to: client.phone,
        templateName: "consent_signing_link",
        values: {
          firstName: clientNameOrFallback(client.firstName),
          signingUrl,
        },
        messageId: message.id,
        clientId,
      });
    }

    return NextResponse.json(
      {
        signingToken,
        signedConsentId: signedConsent.id,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/consent-tokens] Error:", error);
    return NextResponse.json({ error: "שגיאה פנימית" }, { status: 500 });
  }
}
