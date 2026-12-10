/**
 * GET /api/appointments/[id]/messages — סיכום סטטוס הודעות לתור (משימה 24.6, §24).
 *
 * מחזיר `{ confirmation, reminder24h, reminder3h }` (ראו `summarizeAppointmentMessages` ב-24.5).
 * התגובה מכילה רק מצב/טקסט תצוגה/קוד שגיאה/מועד דחייה — בלי טלפון, שם, תוכן הודעה או errorMessage גולמי.
 *
 * 401 — לא מחובר · 404 — תור לא קיים.
 *
 * הערה (פרטיות — §11): אין להדפיס ללוג נתוני לקוח/הודעה; הנתיב אינו כותב לוג.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/db/prisma";
import { summarizeAppointmentMessages } from "@/lib/messages/appointment-message-status";

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401 });
  }

  const { id } = await params;

  const appointment = await prisma.appointment.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!appointment) {
    return NextResponse.json({ error: "תור לא נמצא" }, { status: 404 });
  }

  const rows = await prisma.message.findMany({
    where: { sourceType: "appointment", sourceId: id },
    select: {
      templateId: true,
      status: true,
      errorCode: true,
      createdAt: true,
    },
  });

  const summary = summarizeAppointmentMessages(rows, new Date());
  return NextResponse.json(summary);
}
