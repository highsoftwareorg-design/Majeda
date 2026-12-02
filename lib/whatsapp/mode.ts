/**
 * lib/whatsapp/mode.ts
 * Task 17.8 (D5) — עזר מצב השליחה: real (Twilio) לעומת mock.
 *
 * אותו תנאי כמו `lib/whatsapp/index.ts` (WHATSAPP_MODE === "real"). נקרא בזמן ריצה (לא בטעינת מודול),
 * כך שניתן לבדוק עם vi.stubEnv. כל ערך אחר (או חסר) = mock: לא נוצרות חותמות/claim, לא נספרות תקרות
 * FAILED, ולא נוגעים בתורים/מעקבים הממתינים (ראו PLAN §17 Notes, D5).
 */

export function isRealMode(): boolean {
  return process.env.WHATSAPP_MODE === "real";
}
