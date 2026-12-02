/**
 * lib/whatsapp/inbound-text.ts
 * Task 17.3 (ב) — נרמול טקסט נכנס ורשימות ההתאמה לתשובות מהירות והסרה (FR-WA-06).
 *
 * פונקציות טהורות בלבד (ללא DB/רשת). כל רשימות ההתאמה מנורמלות באותה פונקציה בזמן טעינת המודול,
 * כך ש"מאשר/ת", "מאשרת!" ו-" מאשרת " מזוהים באותה צורה.
 * ההתאמה היא התאמה מלאה (לא `includes`) — תוכן חופשי שמכיל מילת מפתח לא מזוהה.
 */

/**
 * מנרמל טקסט נכנס להשוואה: trim, lowercase, הסרת פיסוק וסמלים (כולל `/`, גרש וגרשיים עבריים),
 * וצמצום רווחים לרווח יחיד.
 */
export function normalizeInboundText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** יוצר סט מנורמל ממילות מפתח (מסיר כפילויות שנוצרות לאחר הנרמול). */
function buildKeywordSet(keywords: readonly string[]): ReadonlySet<string> {
  return new Set(keywords.map(normalizeInboundText).filter((k) => k.length > 0));
}

/** אישור תור בטקסט חופשי (ללא ButtonPayload). */
const CONFIRM_KEYWORDS = buildKeywordSet(["מאשר", "מאשרת", "מאשר/ת", "confirmed", "כן"]);

/** בקשת שינוי תור בטקסט חופשי (ללא ButtonPayload). */
const CHANGE_KEYWORDS = buildKeywordSet([
  "צריכה לשנות",
  "צריך לשנות",
  "צריך/ה לשנות",
  "שינוי",
]);

/** בקשת הסרה מרשימת תפוצה (STOP / הסר / הסרה / הסירי / הסר אותי). */
const OPT_OUT_KEYWORDS = buildKeywordSet(["stop", "הסר", "הסרה", "הסירי", "הסר אותי"]);

/** האם הטקסט הנכנס הוא אישור תור (לאחר נרמול). */
export function isConfirmText(text: string): boolean {
  return CONFIRM_KEYWORDS.has(normalizeInboundText(text));
}

/** האם הטקסט הנכנס הוא בקשת שינוי תור (לאחר נרמול). */
export function isChangeRequestText(text: string): boolean {
  return CHANGE_KEYWORDS.has(normalizeInboundText(text));
}

/** האם הטקסט הנכנס הוא בקשת הסרה מרשימת תפוצה (לאחר נרמול). */
export function isOptOutText(text: string): boolean {
  return OPT_OUT_KEYWORDS.has(normalizeInboundText(text));
}
