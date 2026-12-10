/**
 * API להודעות ממתינות — קריאה בלבד (משימה 21.8, §21).
 *
 * GET /api/pending-messages — רשימת ההודעות הממתינות (תזכורות, אישורי תור, מעקבים, קמפיינים מתוזמנים).
 *
 * הערה (פרטיות — §11): התשובה והלוגים אינם כוללים טלפון, שם מלא או גוף הודעה.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { getPendingMessages } from "@/lib/pending-messages/list";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/pending-messages
 *
 * ללא session → 401 בלי לגעת ב-DB. בשגיאת שרת → 500 גנרי בעברית (ללא פרטי השגיאה).
 */
export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json(
      { error: "נדרשת התחברות" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await getPendingMessages();
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    // רק שם סוג השגיאה — בלי message/stack, שעלולים להכיל נתוני לקוח.
    console.error(
      "[GET /api/pending-messages]",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { error: "שגיאה בשליפת ההודעות הממתינות — נסה שוב" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
