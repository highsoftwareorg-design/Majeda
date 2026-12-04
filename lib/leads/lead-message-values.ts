/**
 * חיטוי ובניית ערכי התבנית `admin_new_lead` להודעת WhatsApp לבעלים על פנייה
 * חדשה מטופס יצירת הקשר (משימה 19.3, החלטה 4 ב-§19).
 *
 * פונקציות טהורות בלבד: ללא prisma, ללא Twilio וללא קריאות רשת.
 * זהו המקום היחיד שמכיר את מבנה המשתנים של התבנית
 * (`leadName`, `leadPhone`, `leadTreatment`, `leadNote`). כך החלפה לנוסח
 * הגיבוי `admin_new_lead_v2` נעשית במקום אחד בלבד.
 *
 * הטקסט בטופס מגיע מגורם לא מהימן ונשלח מהמספר העסקי של המרפאה. לכן ערך
 * משתנה חייב להיות שורה אחת, בלי `{{` / `}}`, ובלי קישורים או כתובות אימייל
 * שעלולים לשמש לפישינג.
 */

import {
  isValidIsraeliPhone,
  normalizeIsraeliPhone,
} from "@/lib/validations/contact";

/** אורך מקסימלי להערה בהודעה, כולל "…" בסוף אם נחתכה. */
export const LEAD_NOTE_MESSAGE_MAX_LENGTH = 200;
/** אורך מקסימלי לשם הפונה בהודעה, כולל "…" אם נחתך. */
export const LEAD_NAME_MESSAGE_MAX_LENGTH = 80;
/** אורך מקסימלי לשם הטיפול בהודעה, כולל "…" אם נחתך. */
export const LEAD_TREATMENT_MESSAGE_MAX_LENGTH = 80;
/** אורך מקסימלי לטלפון בהודעה. מספר ישראלי מנורמל הוא 10 ספרות. */
const LEAD_PHONE_MESSAGE_MAX_LENGTH = 20;

/** ערך שמוצג כשאין מידע (ריק, "other", או טקסט שהתרוקן אחרי חיטוי). */
export const LEAD_VALUE_NOT_SPECIFIED = "לא צוין";
/** תחליף לקישורים וכתובות אימייל בטקסט חופשי. */
export const LEAD_LINK_REPLACEMENT = "[קישור הוסר]";

/** הערך שהטופס שולח כשהלקוחה בוחרת "אחר" בתפריט הטיפולים. */
const OTHER_TREATMENT_VALUE = "other";
const TRUNCATION_MARK = "…";

/**
 * תווי בקרה: C0 (כולל \r \n \t), DEL, C1, וכן U+2028 / U+2029 (מפרידי שורה
 * ופסקה). נבנה מ-`fromCharCode` כדי שהקובץ יישאר ASCII בלבד.
 */
const LINE_SEPARATOR_CHARS = String.fromCharCode(0x2028, 0x2029);
const CONTROL_CHARS_PATTERN = new RegExp(
  `[\\x00-\\x1F\\x7F-\\x9F${LINE_SEPARATOR_CHARS}]`,
  "g"
);
/**
 * תווי כיוון דו-כיווני (הטמעה, דריסה ובידוד, U+202A-U+202E ו-U+2066-U+2069).
 * הם משנים את סדר ההצגה של ההודעה ולכן מוסרים.
 */
const BIDI_CONTROL_PATTERN = new RegExp(
  `[${String.fromCharCode(0x202a)}-${String.fromCharCode(0x202e)}` +
    `${String.fromCharCode(0x2066)}-${String.fromCharCode(0x2069)}]`,
  "g"
);
/** `{{` או `}}`: תחביר תבנית שאסור שיופיע בתוך ערך משתנה. */
const DOUBLE_BRACE_TEST = /\{\{|\}\}/;
const DOUBLE_BRACE_GLOBAL = /\{\{|\}\}/g;
/** כתובת אימייל. */
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** כתובת שמתחילה ב-http:// או https:// או ב-www. (עד רווח). */
const URL_PATTERN = /(?:https?:\/\/|www\.)\S*/gi;
/**
 * דומיין חשוף עם סיומת לטינית (למשל `example.co.il/path`).
 * הכלל רחב בכוונה: חיתוך מיותר (למשל "Dr.Levy") עדיף על קישור שנשאר.
 */
const BARE_DOMAIN_PATTERN =
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/\S*)?/gi;

/**
 * מסיר `{{` ו-`}}` עד שלא נשאר אף אחד. הסרה אחת יכולה ליצור תחביר חדש
 * (למשל `{}}{` הופך ל-`{{` אחרי מחיקת `}}`), ולכן חוזרים על הפעולה.
 */
function stripTemplateBraces(text: string): string {
  let result = text;
  while (DOUBLE_BRACE_TEST.test(result)) {
    result = result.replace(DOUBLE_BRACE_GLOBAL, "");
  }
  return result;
}

/** מחליף אימיילים וקישורים ב-`[קישור הוסר]`. סדר: אימייל לפני קישור. */
function replaceLinks(text: string): string {
  return text
    .replace(EMAIL_PATTERN, LEAD_LINK_REPLACEMENT)
    .replace(URL_PATTERN, LEAD_LINK_REPLACEMENT)
    .replace(BARE_DOMAIN_PATTERN, LEAD_LINK_REPLACEMENT);
}

/**
 * חותך טקסט לאורך מקסימלי כולל "…". אם החיתוך נופל באמצע זוג surrogate
 * (אימוג'י), מורידים את התו השבור כדי לא לשלוח תו פגום.
 */
function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  let cut = text.slice(0, maxLength - TRUNCATION_MARK.length);
  const lastCode = cut.charCodeAt(cut.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}${TRUNCATION_MARK}`;
}

/**
 * חיטוי טקסט חופשי לערך משתנה של WhatsApp: שורה אחת, בלי תחביר תבנית,
 * בלי קישורים, ובאורך מקסימלי. ערך שהתרוקן מחזיר `LEAD_VALUE_NOT_SPECIFIED`.
 */
export function sanitizeLeadText(
  raw: string | null | undefined,
  maxLength: number
): string {
  if (typeof raw !== "string") return LEAD_VALUE_NOT_SPECIFIED;

  let text = raw
    .replace(BIDI_CONTROL_PATTERN, "")
    .replace(CONTROL_CHARS_PATTERN, " ");
  text = stripTemplateBraces(text);
  text = replaceLinks(text);
  text = text.replace(/\s+/g, " ").trim();
  text = truncateText(text, maxLength);

  return text === "" ? LEAD_VALUE_NOT_SPECIFIED : text;
}

/**
 * טלפון: אם הוא מספר ישראלי תקין, מחזירים את הצורה המנורמלת `05XXXXXXXX`.
 * אחרת הוא עובר חיטוי טקסט רגיל (הטופס כבר בודק את הפורמט, זו רשת ביטחון).
 */
function sanitizeLeadPhone(raw: string | null | undefined): string {
  if (typeof raw !== "string") return LEAD_VALUE_NOT_SPECIFIED;
  const trimmed = raw.trim();
  if (isValidIsraeliPhone(trimmed)) return normalizeIsraeliPhone(trimmed);
  return sanitizeLeadText(trimmed, LEAD_PHONE_MESSAGE_MAX_LENGTH);
}

/**
 * שם הטיפול. הטופס שולח את שם הטיפול מתוך `TREATMENT_MENU` (לא מזהה DB),
 * או את הערך `"other"` (או ריק כשלא נבחר טיפול). שני המקרים האחרונים
 * מוצגים כ-`LEAD_VALUE_NOT_SPECIFIED`.
 */
function sanitizeLeadTreatment(raw: string | null | undefined): string {
  if (typeof raw !== "string") return LEAD_VALUE_NOT_SPECIFIED;
  if (raw.trim().toLowerCase() === OTHER_TREATMENT_VALUE) {
    return LEAD_VALUE_NOT_SPECIFIED;
  }
  return sanitizeLeadText(raw, LEAD_TREATMENT_MESSAGE_MAX_LENGTH);
}

/** קלט לבניית ערכי התבנית, כפי שמגיע מטופס יצירת הקשר. */
export type LeadTemplateInput = {
  /** שם הפונה (שדה `name` בטופס). */
  name?: string | null;
  /** טלפון הפונה (שדה `phone` בטופס). */
  phone?: string | null;
  /**
   * שם הטיפול מהתפריט הסטטי, או `"other"`, או ריק. למרות השם, זה לא מזהה DB:
   * השם נשאר `treatmentId` כדי להתאים לשדה הטופס ולתכנון (§19, 19.5/19.7).
   */
  treatmentId?: string | null;
  /** הערה חופשית מהפונה (שדה `note` בטופס). */
  note?: string | null;
};

/** ארבעת הערכים של התבנית `admin_new_lead`, לפי הסדר של `variableMap`. */
export type LeadTemplateValues = {
  leadName: string;
  leadPhone: string;
  leadTreatment: string;
  leadNote: string;
};

/**
 * בונה את ערכי התבנית `admin_new_lead` מקלט הטופס. כל ערך מוחזר כשורה אחת,
 * בלי `{{`/`}}`, בלי קישורים ובאורך מקסימלי. ערך ריק מחליף ב-"לא צוין"
 * (ערך ריק ב-WhatsApp גורם לדחיית השליחה).
 */
export function buildLeadTemplateValues(
  input: LeadTemplateInput
): LeadTemplateValues {
  return {
    leadName: sanitizeLeadText(input.name, LEAD_NAME_MESSAGE_MAX_LENGTH),
    leadPhone: sanitizeLeadPhone(input.phone),
    leadTreatment: sanitizeLeadTreatment(input.treatmentId),
    leadNote: sanitizeLeadText(input.note, LEAD_NOTE_MESSAGE_MAX_LENGTH),
  };
}
