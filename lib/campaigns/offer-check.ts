/**
 * lib/campaigns/offer-check.ts
 * Task 14.7 — בדיקת נוסח הצעה מול התבנית של הקמפיין (נקראת מ-POST / PATCH של /api/campaigns).
 *
 * חובה: נוסח הצעה (`offerText`) כשהתבנית היא MARKETING עם contentSid.
 * השימוש ב-getTemplateById (סובלני ל-P2022) — לפני המיגרציה התבנית נחשבת "לא שיווקית" ולא נחסמת כאן;
 * השליחה עצמה נחסמת בכל מקרה אם התבנית אינה מאושרת (ראו template-send.ts).
 */

import { getTemplateById } from "@/lib/whatsapp/template-lookup";
import { OFFER_TEXT_REQUIRED_ERROR } from "@/lib/campaigns/validation";

/**
 * מחזיר הודעת שגיאה בעברית אם הנוסח חסר לתבנית שיווק עם contentSid, אחרת null.
 * templateId ריק → אין דרישה.
 */
export async function findOfferError(
  templateId: string | null | undefined,
  offerText: string | null | undefined
): Promise<string | null> {
  if (!templateId) return null;
  const template = await getTemplateById(templateId);
  const requiresOffer = template !== null && template.category === "MARKETING" && !!template.contentSid;
  if (!requiresOffer) return null;
  return offerText?.trim() ? null : OFFER_TEXT_REQUIRED_ERROR;
}
