/**
 * משימה 25.1 — קריאה/כתיבה טהורה של עוגיית השפה `majida_lang` (ללא גישה ל-document).
 *
 * התכונות לפי החלטה 5 ב-PLAN §25: `Path=/`, `SameSite=Lax`, `Max-Age=31536000` (שנה),
 * `Secure` ב-HTTPS, ללא `HttpOnly` (הלקוח כותב וקורא). ללא PII.
 */

import { DEFAULT_LANG, LANG_COOKIE, type Lang, isLang } from "./types";

/** שנה בשניות. */
export const LANG_COOKIE_MAX_AGE = 31536000;

/**
 * מפרסר מחרוזת `document.cookie` (או כותרת Cookie) ומחזיר את שפת העוגייה.
 * ערך חסר, לא תקין, או חסר עוגייה — מחזיר `DEFAULT_LANG`.
 */
export function parseLangFromCookieString(cookieString: string | null | undefined): Lang {
  if (!cookieString) return DEFAULT_LANG;

  for (const part of cookieString.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name !== LANG_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    return isLang(value) ? value : DEFAULT_LANG;
  }

  return DEFAULT_LANG;
}

/**
 * בונה את מחרוזת ההגדרה של העוגייה לכתיבה ב-`document.cookie`.
 * `secure` צריך להיות `true` כשהאתר מוגש ב-HTTPS.
 */
export function buildLangCookie(lang: Lang, options: { secure: boolean }): string {
  const attrs = [
    `${LANG_COOKIE}=${lang}`,
    "Path=/",
    `Max-Age=${LANG_COOKIE_MAX_AGE}`,
    "SameSite=Lax",
  ];
  if (options.secure) attrs.push("Secure");
  return attrs.join("; ");
}
