/**
 * POST /api/appointments/[id]/messages/retry — שליחה חוזרת לאישור תור שנכשל (משימה 24.7, §24).
 *
 * התשובה בהצלחה: סיכום הודעות התור המעודכן (מבנה 24.6). שגיאות: `{ error }` בעברית.
 * 401 — לא מחובר · 404 — תור לא קיים · 409 — מצב שאינו מאפשר שליחה חוזרת כרגע (ראו lib/whatsapp/retry-confirmation.ts)
 * · 422 — התור/הלקוחה אינם זכאים · 500 — כשל בשליחה.
 *
 * הערה (פרטיות — §11): אין להדפיס ללוג נתוני לקוח/הודעה.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { retryAppointmentConfirmation } from "@/lib/whatsapp/retry-confirmation";

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401 });
  }

  const { id } = await params;
  const result = await retryAppointmentConfirmation(id, new Date());

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.summary);
}
