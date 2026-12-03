/**
 * כתובת IP ו-User-Agent לצורך audit trail של חתימה על טופס הסכמה (משימה 18.2, ג').
 *
 * סדר העדיפות ל-IP:
 * 1. `x-vercel-forwarded-for` — הכותרת ש-Vercel קובעת; הלקוח אינו יכול לזייף אותה מאחורי Vercel.
 * 2. `x-forwarded-for` — האיבר **הראשון**. מחוץ ל-Vercel (למשל פיתוח מקומי) הכותרת ניתנת לזיוף.
 * 3. `x-real-ip`.
 *
 * כותרת שקיימת אך אינה תקינה (ריקה, ארוכה מ-64 תווים, או לא IPv4/IPv6) → `null`, ולא נופלים
 * לכותרת הבאה. כותרת שאינה קיימת כלל → מדלגים אליה.
 */

import { isIP } from "net";

export const MAX_IP_LENGTH = 64;
export const MAX_AUDIT_DEVICE_LENGTH = 300;

/** ממשק מינימלי של כותרות (תואם ל-`Headers` ול-`NextRequest.headers`) */
export interface HeaderReader {
  get(name: string): string | null;
}

/** מחזיר את כתובת הלקוח לביקורת, או `null` אם אינה תקינה/חסרה */
export function getClientIp(headers: HeaderReader): string | null {
  const source =
    headers.get("x-vercel-forwarded-for") ??
    headers.get("x-forwarded-for") ??
    headers.get("x-real-ip");
  if (source === null) return null;

  const candidate = source.split(",")[0].trim();
  if (candidate.length === 0 || candidate.length > MAX_IP_LENGTH) return null;

  // בדיקה בסיסית: IPv4 או IPv6 תקינים בלבד (לא ערכים כמו שמות מארח או זבל)
  return isIP(candidate) === 0 ? null : candidate;
}

/** User-Agent לביקורת, חתוך ל-300 תווים */
export function getAuditDevice(headers: HeaderReader): string | null {
  const ua = headers.get("user-agent");
  return ua === null ? null : ua.slice(0, MAX_AUDIT_DEVICE_LENGTH);
}
