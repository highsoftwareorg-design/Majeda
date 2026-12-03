/**
 * עזרי ייצוא משותפים (משימות 10.1, 10.2) — בניית CSV, פורמט תאריכים לפי שעון ישראל,
 * ותגובת הורדה. הקובץ נוצר בזיכרון ומוחזר ישירות ללקוח — לא נשמר בשרת (§11, פרטיות).
 */

import { formatInTimeZone } from "date-fns-tz";

export const ISRAEL_TZ = "Asia/Jerusalem";

/** BOM של UTF-8 — מבטיח שאקסל יזהה עברית בקובץ CSV. */
export const UTF8_BOM = "﻿";

/** פורמט תאריך DD/MM/YYYY לפי שעון ישראל. */
export function formatIsraelDate(date: Date): string {
  return formatInTimeZone(date, ISRAEL_TZ, "dd/MM/yyyy");
}

/** פורמט שעה HH:mm לפי שעון ישראל. */
export function formatIsraelTime(date: Date): string {
  return formatInTimeZone(date, ISRAEL_TZ, "HH:mm");
}

/** תווים שבתחילת תא עלולים להתפרש כנוסחה ב-Excel/LibreOffice: = + - @ טאב CR. */
const FORMULA_LEADING_CHARS = /^[=+\-@\t\r]/;

/**
 * טלפון (אפשר `+` מוביל) — חריג בטוח, לא מנוטרל. מותרות ספרות בלבד, מופרדות ברווח בודד
 * או במקף בודד בין קבוצות ספרות (בלי מפריד בתחילה, בסוף או כפול). כך ביטוי חשבוני
 * כמו `+5-3` או `+1 -1` אינו נחשב טלפון ומנוטרל.
 */
const SAFE_PHONE_RE = /^\+?\d+(?:[ -]\d+)*$/;

/** מספר ספרות מינימלי לטלפון (למשל 0501234 = 7 ספרות). */
const MIN_PHONE_DIGITS = 7;

/** מספר שלילי פשוט (למשל -5 או -5.5) — חריג בטוח, לא מנוטרל. */
const SAFE_NEGATIVE_NUMBER_RE = /^-\d+(\.\d+)?$/;

/**
 * מנטרל הזרקת נוסחאות (CSV/XLSX injection) בתא יחיד.
 *
 * ממיר את הערך למחרוזת (`null`/`undefined` → ""). אם התו הראשון — או התו הראשון
 * אחרי רווחים מובילים — הוא אחד מ-`=` `+` `-` `@` טאב או CR, מוסיפים `'` בתחילה,
 * כך שתוכנה לא תתפרש כנוסחה. החריגים הבטוחים (טלפון ומספר שלילי) נשמרים ללא שינוי.
 * ערך שכבר מתחיל ב-`'` אינו מושפע (הוא לא מתחיל בתו מסוכן), ולכן לא מוכפל.
 */
export function neutralizeCell(value: unknown): string {
  const text = String(value ?? "");
  const probe = text.replace(/^ +/, "");
  if (!FORMULA_LEADING_CHARS.test(probe)) return text;
  if (isSafePhone(text) || SAFE_NEGATIVE_NUMBER_RE.test(text)) return text;
  return `'${text}`;
}

/** האם הערך נראה כטלפון: תבנית מותרת ולפחות MIN_PHONE_DIGITS ספרות. */
function isSafePhone(text: string): boolean {
  if (!SAFE_PHONE_RE.test(text)) return false;
  return text.replace(/\D/g, "").length >= MIN_PHONE_DIGITS;
}

/**
 * בונה תוכן CSV מכותרות ושורות. כל שדה עטוף במרכאות (כולל כפילות מרכאות פנימיות),
 * כך שפסיקים ושבירות שורה בתוך ערכים לא שוברים את המבנה.
 * כל תא (כולל הכותרות) עובר `neutralizeCell` לפני העטיפה במרכאות.
 */
export function buildCsv(headers: string[], rows: string[][]): string {
  const toLine = (values: string[]) =>
    values
      .map((v) => `"${neutralizeCell(v).replace(/"/g, '""')}"`)
      .join(",");
  return UTF8_BOM + [toLine(headers), ...rows.map(toLine)].join("\r\n");
}

/** תגובת הורדת CSV (UTF-8 עם BOM). */
export function csvResponse(content: string, filename: string): Response {
  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

/** תגובת הורדת קובץ XLSX. */
export function xlsxResponse(buffer: ArrayBuffer | Uint8Array, filename: string): Response {
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
