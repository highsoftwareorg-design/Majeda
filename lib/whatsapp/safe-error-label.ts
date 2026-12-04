/**
 * lib/whatsapp/safe-error-label.ts
 * תווית אבחון בטוחה לשגיאת שליחה (ללא PII), לשימוש בלוג בלבד.
 *
 * מחזירה: שם השגיאה, `code` ו-`status` (אם קיימים), ורק עבור הודעות מרשימה סגורה של שגיאות
 * תצורה (ללא מספרי טלפון/שמות) — גם את ההודעה. כל הודעה אחרת (למשל של Twilio, שעלולה לכלול
 * מספר טלפון) לא נכללת. זה מאפשר להבין "send_error" בלי לחשוף נתוני לקוחות.
 */

const SAFE_MESSAGE_PATTERNS: readonly RegExp[] = [
  /^accountSid must start with AC/i,
  /^username is required/i,
  /^password is required/i,
  /^\[TwilioWhatsApp\] חסר/,
  /^\[whatsapp\/content-api\] חסרים משתני סביבה/,
];

export function safeErrorLabel(err: unknown): string {
  if (typeof err !== "object" || err === null) return "non-object error";
  const { name, code, status, message } = err as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
    message?: unknown;
  };
  const parts: string[] = [`name=${typeof name === "string" ? name : "unknown"}`];
  if (code !== undefined && code !== null && code !== "") parts.push(`code=${String(code)}`);
  if (status !== undefined && status !== null) parts.push(`status=${String(status)}`);
  if (typeof message === "string" && SAFE_MESSAGE_PATTERNS.some((p) => p.test(message))) {
    parts.push(`message=${message.slice(0, 120)}`);
  }
  return parts.join(" ");
}
