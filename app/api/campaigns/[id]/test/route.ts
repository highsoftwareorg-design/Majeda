/**
 * שליחת הודעת בדיקה לאדמין (משימה 9.3, FR-MK-02; עודכן ב-14.7).
 *
 * POST /api/campaigns/:id/test
 *   שולח את תבנית השיווק המאושרת של הקמפיין למספר ADMIN_PHONE עם נמען לדוגמה "שרה (בדיקה)".
 *   כמו שליחה אמיתית: רק תבנית APPROVED עם contentSid (Content API) — בלי טקסט חופשי.
 *   אם התבנית לא מאושרת → 400 עם הודעה בעברית, והודעה לא נשלחת.
 *   נוצרת רשומת Message ללא clientId (הודעת אדמין, לא לקוחה) — כך שאינה נספרת בדוח הקמפיין.
 *   הערה: שעות שקט אינן חלות על הודעת בדיקה לאדמין (לא נמען לקוחה).
 *
 * הערה (פרטיות — §11): אין להדפיס ללוג את מספר הטלפון או את תוכן ההודעה.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/db/prisma";
import { getTemplateByName } from "@/lib/whatsapp/template-lookup";
import {
  buildCampaignValues,
  resolveApprovedMarketingTemplate,
  sendMarketingTemplate,
} from "@/lib/campaigns/template-send";
import { SAMPLE_TEST_RECIPIENT_NAME } from "@/lib/campaigns/preview";

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401 });

  const { id } = await params;

  const adminPhone = process.env.ADMIN_PHONE?.trim();
  if (!adminPhone) {
    return NextResponse.json({ error: "מספר האדמין לא הוגדר בשרת" }, { status: 500 });
  }

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: {
      id: true,
      offerText: true,
      offerLink: true,
      template: { select: { name: true } },
    },
  });
  if (!campaign) {
    return NextResponse.json({ error: "קמפיין לא נמצא" }, { status: 404 });
  }
  if (!campaign.template) {
    return NextResponse.json({ error: "לקמפיין אין תבנית לשליחה" }, { status: 400 });
  }

  // אותה בדיקת אישור כמו בשליחה אמיתית (14.7) — בלי שליחה חופשית
  const dbTemplate = await getTemplateByName(campaign.template.name);
  const resolution = resolveApprovedMarketingTemplate(dbTemplate, campaign);
  if (!resolution.ok) {
    return NextResponse.json({ error: resolution.error }, { status: 400 });
  }
  const template = resolution.template;

  const values = buildCampaignValues(SAMPLE_TEST_RECIPIENT_NAME, campaign);

  const message = await prisma.message.create({
    data: {
      clientId: null,
      channel: "whatsapp",
      templateId: template.contentSid,
      content: { ...values },
      direction: "outbound",
      status: "PENDING",
      sourceType: "campaign",
      sourceId: campaign.id,
    },
  });

  try {
    await sendMarketingTemplate({
      to: adminPhone,
      messageId: message.id,
      template,
      values,
    });
    return NextResponse.json({ ok: true, messageId: message.id });
  } catch {
    await prisma.message.update({
      where: { id: message.id },
      data: { status: "FAILED", errorCode: "send_failed", errorMessage: "שליחת הבדיקה נכשלה" },
    });
    return NextResponse.json({ error: "שליחת הבדיקה נכשלה" }, { status: 502 });
  }
}
