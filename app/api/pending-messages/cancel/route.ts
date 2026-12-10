/**
 * API לביטול הודעה ממתינה בודדת (משימה 21.9, §21).
 *
 * POST /api/pending-messages/cancel — גוף: { key: "kind:id" } (המפתח המורכב מ-GET /api/pending-messages).
 *
 * מיפוי לפונקציות הביטול (21.3):
 *  - reminder_24h | reminder_3h → cancelReminder(appointmentId, kind, actorId)
 *  - confirmation               → cancelPendingConfirmation(messageId, actorId)
 *  - followup                   → cancelFollowUp(followUpId, actorId)
 *  - campaign                   → cancelCampaign(campaignId) (אותה לוגיקה כמו DELETE /api/campaigns/:id)
 *
 * תוצאות: canceled / already_canceled → 200 (אידמפוטנטי); not_found → 404; not_cancelable → 409.
 * הערה (פרטיות — §11): התשובה והלוגים אינם כוללים טלפון, שם, גוף הודעה או פרטי שגיאה.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { parsePendingKey } from "@/lib/pending-messages/constants";
import {
  cancelFollowUp,
  cancelPendingConfirmation,
  cancelReminder,
  type PendingCancelResult,
} from "@/lib/pending-messages/cancellation";
import { cancelCampaign, type CampaignCancelResult } from "@/lib/campaigns/cancel";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const NOT_CANCELABLE_MESSAGE = "ההודעה כבר נשלחה או נמצאת בשליחה";
const NOT_CANCELABLE_CAMPAIGN_MESSAGE = "לא ניתן לבטל קמפיין שנמצא בשליחה או שכבר נשלח";

/** מזהה המבצע מה-session: `user.id`, אחרת `email`. ריק → null. */
function getActorId(session: { user?: unknown }): string | null {
  const user = session.user as { id?: unknown; email?: unknown } | undefined;
  if (typeof user?.id === "string" && user.id.trim().length > 0) return user.id;
  if (typeof user?.email === "string" && user.email.trim().length > 0) return user.email;
  return null;
}

/** ממפה תוצאת ביטול הודעה (21.3) לתשובת HTTP. */
function toHttp(result: PendingCancelResult | CampaignCancelResult, notCancelableMessage: string) {
  switch (result.outcome) {
    case "canceled":
    case "already_canceled":
      return NextResponse.json({ success: true, outcome: result.outcome }, { status: 200, headers: NO_STORE_HEADERS });
    case "not_found":
      return NextResponse.json({ error: "ההודעה לא נמצאה" }, { status: 404, headers: NO_STORE_HEADERS });
    case "not_cancelable":
      return NextResponse.json({ error: notCancelableMessage }, { status: 409, headers: NO_STORE_HEADERS });
    case "failed":
      return NextResponse.json({ error: "שגיאה בביטול ההודעה — נסה שוב" }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

/**
 * POST /api/pending-messages/cancel
 * ללא session → 401 בלי לגעת ב-DB. גוף/מפתח לא תקינים → 400.
 */
export async function POST(request: Request) {
  const session = await auth();
  const actorId = session ? getActorId(session) : null;
  if (!session || !actorId) {
    return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "גוף הבקשה אינו JSON תקין" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parsed = parsePendingKey(
    typeof body === "object" && body !== null ? (body as { key?: unknown }).key : undefined
  );
  if (!parsed) {
    return NextResponse.json({ error: "מפתח ההודעה אינו תקין" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    switch (parsed.kind) {
      case "reminder_24h":
      case "reminder_3h":
        return toHttp(await cancelReminder(parsed.id, parsed.kind, actorId), NOT_CANCELABLE_MESSAGE);
      case "confirmation":
        return toHttp(await cancelPendingConfirmation(parsed.id, actorId), NOT_CANCELABLE_MESSAGE);
      case "followup":
        return toHttp(await cancelFollowUp(parsed.id, actorId), NOT_CANCELABLE_MESSAGE);
      case "campaign":
        return toHttp(await cancelCampaign(parsed.id), NOT_CANCELABLE_CAMPAIGN_MESSAGE);
    }
  } catch (err) {
    // רק שם סוג השגיאה — בלי message/stack, שעלולים להכיל נתוני לקוח.
    console.error(
      "[POST /api/pending-messages/cancel]",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { error: "שגיאה בביטול ההודעה — נסה שוב" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
