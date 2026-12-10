import { connection } from "next/server";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth";
import { getPendingMessages } from "@/lib/pending-messages/list";
import { getCanceledMessages } from "@/lib/pending-messages/canceled";
import { isRealMode } from "@/lib/whatsapp/mode";
import { PendingMessagesView } from "@/components/pending-messages/PendingMessagesView";

/**
 * מסך "הודעות ממתינות" (משימות 21.11 + 21.14, §21).
 *
 * שרת: `auth()` (הפניה להתחברות בלי session) → `getPendingMessages()` ו-`getCanceledMessages()` ישירות (קריאה בלבד).
 * הדף מוצג גם במצב mock (OQ-21.2) עם באנר אזהרה שההודעות אינן נשלחות בפועל.
 * כשל בטעינה של חצי מהמסך לא מפיל את החצי השני (שגיאה נפרדת לכל לשונית).
 *
 * פרטיות (SRS §11): ה-DTO שמגיע לרכיבים אינו כולל טלפון; הלוג בשגיאה מכיל רק שם סוג השגיאה.
 */
export default async function PendingMessagesPage() {
  // Signals to Next.js that this route runs at request time (not prerendered).
  await connection();

  const session = await auth();
  if (!session) {
    redirect("/login");
  }

  const pending = {
    rows: [] as Awaited<ReturnType<typeof getPendingMessages>>["rows"],
    truncated: false,
    loadError: false,
  };
  const canceled = {
    rows: [] as Awaited<ReturnType<typeof getCanceledMessages>>["rows"],
    truncated: false,
    loadError: false,
  };

  try {
    const result = await getPendingMessages();
    pending.rows = result.rows;
    pending.truncated = result.truncated;
  } catch (err) {
    pending.loadError = true;
    console.error(
      "[pending-messages page]",
      err instanceof Error ? err.name : "UnknownError",
    );
  }

  try {
    const result = await getCanceledMessages();
    canceled.rows = result.rows;
    canceled.truncated = result.truncated;
  } catch (err) {
    canceled.loadError = true;
    console.error(
      "[pending-messages page canceled]",
      err instanceof Error ? err.name : "UnknownError",
    );
  }

  return (
    <div dir="rtl">
      <PendingMessagesView
        mode={isRealMode() ? "real" : "mock"}
        pending={pending}
        canceled={canceled}
      />
    </div>
  );
}
