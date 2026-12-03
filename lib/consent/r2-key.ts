/**
 * lib/consent/r2-key.ts — גזירת מפתח R2 גולמי משדה pdfStorageKey (משימה 18.6).
 *
 * שורות ישנות ב-DB עשויות להכיל URL ציבורי מלא (נשמר לפני 18.6 כ-`CLOUDFLARE_R2_PUBLIC_URL/key`).
 * שורות חדשות מכילות תמיד מפתח גולמי (`consents/<clientId>/<id>.pdf`). הפונקציה הטהורה הזו
 * מחזירה תמיד מפתח גולמי תקין, או `null` אם לא ניתן לגזור מפתח בטוח. אין כאן I/O.
 */

/** קידומת חובה לכל מפתח של PDF חתום. */
const CONSENT_KEY_PREFIX = 'consents/';

/** תווי בקרה (0x00–0x1F ו-0x7F). */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

/**
 * מחזיר מפתח R2 גולמי מתוך ערך שמור, או `null` אם הערך אינו בטוח/אינו נגזר.
 *
 * @param stored     הערך השמור ב-`pdfStorageKey` (מפתח גולמי או URL מלא).
 * @param publicBase ערך `CLOUDFLARE_R2_PUBLIC_URL` (אופציונלי; נדרש רק לשורות legacy).
 *
 * כללים:
 * - מפתח גולמי (לא מתחיל ב-`http(s)://`) → מוחזר כמו שהוא (אחרי בדיקות התקינות).
 * - URL מלא שמתחיל בקידומת הציבורית (`publicBase`, בלי סלאש סופי) → מוסרים את הקידומת
 *   (גם נתיב הבסיס, אם יש כזה, מ-`pathname`; query/hash אינם נכללים).
 * - URL מלא אחר → `pathname` מפוענח (`decodeURIComponent`).
 * - התוצאה חייבת להתחיל ב-`consents/`, ולא להכיל `..`, `\` או תווי בקרה; אחרת `null`.
 */
export function deriveR2Key(stored: string, publicBase?: string): string | null {
  if (typeof stored !== 'string') return null;
  const value = stored.trim();
  if (!value) return null;

  let key: string | null;

  if (!/^https?:\/\//i.test(value)) {
    key = value;
  } else {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    // תמיד מפתחים מ-pathname (בלי query/hash). בענף הקידומת הציבורית מסירים גם את נתיב הבסיס.
    const base = publicBase?.trim().replace(/\/+$/, '');
    let path = url.pathname;
    if (base && value.toLowerCase().startsWith(`${base.toLowerCase()}/`)) {
      const basePath = basePathnameOf(base);
      if (basePath && path.toLowerCase().startsWith(basePath.toLowerCase())) {
        path = path.slice(basePath.length);
      }
    }
    key = decodeSafe(path);
  }

  if (key === null) return null;

  const normalized = key.replace(/^\/+/, '');

  if (!isSafeConsentKey(normalized)) return null;
  return normalized;
}

/** נתיב הבסיס של כתובת ציבורית (בלי סלאש סופי), או `''` אם אינו תקין/ריק. */
function basePathnameOf(base: string): string {
  try {
    return new URL(base).pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/** פענוח URI שמחזיר `null` במקרה של רצף אחוז פגום (במקום לזרוק). */
function decodeSafe(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function isSafeConsentKey(key: string): boolean {
  if (!key.startsWith(CONSENT_KEY_PREFIX)) return false;
  if (key.includes('..')) return false;
  if (key.includes('\\')) return false;
  if (CONTROL_CHARS.test(key)) return false;
  return true;
}
