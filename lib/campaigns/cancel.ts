/**
 * lib/campaigns/cancel.ts
 * ביטול קמפיין (משימה 21.9, §21) — לוגיקה משותפת ל-`DELETE /api/campaigns/:id`
 * ול-`POST /api/pending-messages/cancel` (סוג `campaign`), כדי למנוע שכפול.
 *
 * ביטול = עדכון `Campaign.status` ל-`CANCELLED` (ללא מחיקה פיזית). אין Audit נפרד לקמפיין (OQ-21.6).
 * ללא לוגים בקובץ זה ואין בו PII.
 */

import { prisma } from "@/lib/db/prisma";

/** סטטוסים שבהם מותר לבטל קמפיין */
export const CAMPAIGN_CANCELLABLE_STATUSES = ["DRAFT", "SCHEDULED"] as const;

/** תוצאת ביטול קמפיין. */
export type CampaignCancelResult =
  | { outcome: "canceled" }
  | { outcome: "already_canceled" }
  | { outcome: "not_found" }
  | { outcome: "not_cancelable" }
  | { outcome: "failed" };

/**
 * מבטל קמפיין לפי מזהה.
 * - לא קיים → not_found.
 * - כבר CANCELLED → already_canceled (אידמפוטנטי).
 * - לא DRAFT/SCHEDULED (SENDING/SENT) → not_cancelable.
 * - שגיאת DB בעדכון → failed.
 */
export async function cancelCampaign(id: string): Promise<CampaignCancelResult> {
  try {
    // עדכון מותנה אטומי: הסטטוס נבדק באותה פעם שבה מתבצע העדכון (ללא מירוץ עם SENDING).
    const updated = await prisma.campaign.updateMany({
      where: { id, status: { in: [...CAMPAIGN_CANCELLABLE_STATUSES] } },
      data: { status: "CANCELLED" },
    });
    if (updated.count === 1) return { outcome: "canceled" };

    // לא עודכן — מסווגים את הסיבה בקריאה נוספת אחת.
    const existing = await prisma.campaign.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!existing) return { outcome: "not_found" };
    // ביטול חוזר של קמפיין שכבר מבוטל — אידמפוטנטי
    if (existing.status === "CANCELLED") return { outcome: "already_canceled" };
    return { outcome: "not_cancelable" };
  } catch {
    return { outcome: "failed" };
  }
}
