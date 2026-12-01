/**
 * API סנכרון סטטוס אישור של תבנית WhatsApp (משימה 14.3).
 *
 * POST /api/whatsapp/templates/:id/sync — קורא את סטטוס האישור מ-Twilio (GET בלבד)
 * ומעדכן את התבנית. אינו יוצר תבנית ואינו מגיש לאישור Meta (הגשה = CLI בלבד, עם אישור בעלים).
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { getTemplateById } from "@/lib/whatsapp/template-lookup";
import { syncApprovalStatus } from "@/lib/whatsapp/content-api";

type RouteParams = { params: Promise<{ id: string }> };

/** POST /api/whatsapp/templates/:id/sync */
export async function POST(_request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401 });

  const { id } = await params;

  const template = await getTemplateById(id);
  if (!template) {
    return NextResponse.json({ error: "תבנית לא נמצאה" }, { status: 404 });
  }
  if (!template.contentSid) {
    return NextResponse.json(
      { error: "לתבנית אין מזהה Content — אין מה לסנכרן" },
      { status: 409 },
    );
  }

  try {
    const result = await syncApprovalStatus(template.contentSid);
    return NextResponse.json({
      approvalStatus: result.approvalStatus,
      rejectionReason: result.rejectionReason,
      updatedCount: result.updatedCount,
    });
  } catch {
    return NextResponse.json(
      { error: "סנכרון סטטוס האישור מול Twilio נכשל" },
      { status: 502 },
    );
  }
}
