/**
 * API לרשימת הביטולים של הודעות ממתינות — קריאה בלבד (משימה 21.14, §21).
 *
 * GET /api/pending-messages/canceled — ביטולים תקפים מ-30 הימים האחרונים (ללא טלפון, שם לקוחה בלבד).
 *
 * הערה (פרטיות — §11): התשובה והלוגים אינם כוללים טלפון, גוף הודעה או מזהה מבצע.
 */

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { getCanceledMessages } from "@/lib/pending-messages/canceled";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/pending-messages/canceled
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
    const result = await getCanceledMessages();
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    // רק שם סוג השגיאה — בלי message/stack, שעלולים להכיל נתוני לקוח.
    console.error(
      "[GET /api/pending-messages/canceled]",
      err instanceof Error ? err.name : "UnknownError"
    );
    return NextResponse.json(
      { error: "שגיאה בשליפת הביטולים — נסה שוב" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
