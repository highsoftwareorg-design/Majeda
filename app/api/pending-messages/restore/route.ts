/**
 * API לשחזור ביטול של הודעה ממתינה (משימה 21.13, §21).
 *
 * POST /api/pending-messages/restore — גוף: { key: "kind:id" } (המפתח המורכב מ-GET /api/pending-messages).
 *
 * מיפוי לפונקציות השחזור (21.13):
 *  - reminder_24h | reminder_3h → restoreReminder(appointmentId, kind, actorId)
 *  - confirmation               → restorePendingConfirmation(messageId, actorId)
 *  - followup                   → restoreFollowUp(followUpId, actorId)
 *  - campaign                   → 400 (שחזור קמפיין מחוץ להיקף, ראו 21.14)
 *
 * תוצאות: restored / already_restored → 200 (אידמפוטנטי); not_found → 404; not_restorable → 409 עם הודעה בעברית.
 * הערה (פרטיות — §11): התשובה והלוגים אינם כוללים טלפון, שם, גוף הודעה או פרטי שגיאה.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { parsePendingKey } from "@/lib/pending-messages/constants";
import {
  restoreFollowUp,
  restorePendingConfirmation,
  restoreReminder,
  type PendingRestoreReason,
  type PendingRestoreResult,
} from "@/lib/pending-messages/cancellation";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/** הודעות עברית לסיבות אי-שחזור (409). */
const RESTORE_REASON_MESSAGES: Record<PendingRestoreReason, string> = {
  no_active_cancel: "אין ביטול פעיל לשחזור",
  stale_cancel: "הביטול אינו תקף עוד (מועד התור השתנה) ולכן אינו ניתן לשחזור",
  already_sent: "ההודעה כבר נשלחה או נמצאת בשליחה",
  appointment_not_eligible: "התור אינו פעיל (בוטל, התחיל או חסר טלפון), לא ניתן לשחזר את ההודעה",
  confirmation_expired: "אישור התור פג תוקף (מעל 24 שעות מיצירתו) ולא ניתן לשחזרו",
  followup_not_system_cancel: "המעקב לא בוטל דרך ההודעות הממתינות ולכן אינו ניתן לשחזור",
  followup_overdue: "מועד המעקב כבר עבר לפני יותר מ-24 שעות; לא ניתן לשחזר",
};

/** מזהה המבצע מה-session: `user.id`, אחרת `email`. ריק → null. */
function getActorId(session: { user?: unknown }): string | null {
  const user = session.user as { id?: unknown; email?: unknown } | undefined;
  if (typeof user?.id === "string" && user.id.trim().length > 0) return user.id;
  if (typeof user?.email === "string" && user.email.trim().length > 0) return user.email;
  return null;
}

/** ממפה תוצאת שחזור (21.13) לתשובת HTTP. */
function toHttp(result: PendingRestoreResult) {
  switch (result.outcome) {
    case "restored":
    case "already_restored":
      return NextResponse.json({ success: true, outcome: result.outcome }, { status: 200, headers: NO_STORE_HEADERS });
    case "not_found":
      return NextResponse.json({ error: "ההודעה לא נמצאה" }, { status: 404, headers: NO_STORE_HEADERS });
    case "not_restorable":
      return NextResponse.json(
        { error: RESTORE_REASON_MESSAGES[result.reason] },
        { status: 409, headers: NO_STORE_HEADERS }
      );
  }
}

/**
 * POST /api/pending-messages/restore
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
        return toHttp(await restoreReminder(parsed.id, parsed.kind, actorId));
      case "confirmation":
        return toHttp(await restorePendingConfirmation(parsed.id, actorId));
      case "followup":
        return toHttp(await restoreFollowUp(parsed.id, actorId));
      case "campaign":
        return NextResponse.json(
          { error: "שחזור קמפיין אינו נתמך" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
    }
  } catch (err) {
    // רק שם סוג השגיאה — בלי message/stack, שעלולים להכיל נתוני לקוח.
    console.error(
      "[POST /api/pending-messages/restore]",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { error: "שגיאה בשחזור ההודעה — נסה שוב" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
