/**
 * ולידציה משותפת לטופס "השארת פרטים" בדף הנחיתה (משימה 2.6, הקשחה 18.4).
 * הטופס אינו יוצר רשומת `Client` (החלטת בעלים, §19): הוולידציה משרתת את הודעת
 * ה-WhatsApp לבעלים בלבד. רצה בצד לקוח (טופס הנחיתה) וגם בצד שרת
 * (`lib/actions/contact.ts`) — ללא תלות בספריית סכמות חיצונית (zod וכו׳),
 * כדי להישאר עקבי עם שאר הפרויקט.
 */

import { formatMessage } from "@/lib/i18n/format";
import { contactHe } from "@/lib/i18n/he/contact";

/** מגבלות אורך (אחרי trim). חריגה נדחית — אין חיתוך שקט. */
export const CONTACT_NAME_MAX_LENGTH = 80;
export const CONTACT_NOTE_MAX_LENGTH = 500;
export const CONTACT_TREATMENT_MAX_LENGTH = 80;

export type ContactFormValues = {
  name: string;
  phone: string;
  treatmentId: string;
  note: string;
  /**
   * שדה honeypot נסתר (18.4). אדם אינו רואה ואינו ממלא אותו; בוטים שממלאים
   * כל שדה ימלאו אותו. ערך לא ריק → השרת מחזיר הצלחה מדומה ללא שמירה.
   */
  website?: string;
};

export type ContactFormErrors = Partial<
  Record<
    keyof Omit<ContactFormValues, "website">,
    string
  >
>;

/**
 * בדיקת פורמט טלפון ישראלי בסיסי: תומך ב-05XXXXXXXX (10 ספרות)
 * וב-+9725XXXXXXXX / 9725XXXXXXXX (עם קידומת מדינה).
 * רווחים ומקפים בין הספרות מתעלמים מהם.
 */
export function isValidIsraeliPhone(rawPhone: string): boolean {
  const normalized = rawPhone.replace(/[\s-]/g, "");
  const localPattern = /^05\d{8}$/; // 05XXXXXXXX
  const intlPattern = /^\+?9725\d{8}$/; // +9725XXXXXXXX / 9725XXXXXXXX
  return localPattern.test(normalized) || intlPattern.test(normalized);
}

/** קוד שגיאת ולידציה לשדה בודד (ללא מחרוזות; התרגום נעשה בשכבת התצוגה לפי שפה). */
export type ContactValidationCode =
  | "name_required"
  | "name_too_long"
  | "phone_required"
  | "phone_invalid"
  | "treatment_too_long"
  | "note_too_long";

/** קודי שגיאה לפי שדה. שדה תקין אינו מופיע באובייקט. */
export type ContactFormErrorCodes = Partial<
  Record<
    keyof Omit<ContactFormValues, "website">,
    ContactValidationCode
  >
>;

/**
 * ולידציה שמחזירה קודים בלבד (משימה 25.9). אותה לוגיקה ואותן מגבלות כמו `validateContactForm`.
 */
export function validateContactFormCodes(
  values: ContactFormValues
): ContactFormErrorCodes {
  const errors: ContactFormErrorCodes = {};
  const name = values.name.trim();
  const note = values.note.trim();
  const treatmentId = values.treatmentId.trim();

  if (!name) {
    errors.name = "name_required";
  } else if (name.length > CONTACT_NAME_MAX_LENGTH) {
    errors.name = "name_too_long";
  }

  if (!values.phone.trim()) {
    errors.phone = "phone_required";
  } else if (!isValidIsraeliPhone(values.phone)) {
    errors.phone = "phone_invalid";
  }

  if (treatmentId.length > CONTACT_TREATMENT_MAX_LENGTH) {
    errors.treatmentId = "treatment_too_long";
  }

  if (note.length > CONTACT_NOTE_MAX_LENGTH) {
    errors.note = "note_too_long";
  }

  return errors;
}

/**
 * עטיפה עברית של `validateContactFormCodes` (חתימה והודעות ללא שינוי). ההודעות באות
 * מה-namespace `contact` בעברית, כדי שלא יהיה כפל טקסט.
 */
export function validateContactForm(
  values: ContactFormValues
): ContactFormErrors {
  const codes = validateContactFormCodes(values);
  const errors: ContactFormErrors = {};

  for (const field of Object.keys(codes) as (keyof ContactFormErrorCodes)[]) {
    const code = codes[field];
    if (code) errors[field] = contactCodeToHebrew(code);
  }

  return errors;
}

/** מיפוי קוד ולידציה להודעה העברית (מ-`contactHe`). */
function contactCodeToHebrew(code: ContactValidationCode): string {
  const e = contactHe.errors;
  switch (code) {
    case "name_required":
      return e.nameRequired;
    case "name_too_long":
      return formatMessage(e.nameTooLong, { max: CONTACT_NAME_MAX_LENGTH });
    case "phone_required":
      return e.phoneRequired;
    case "phone_invalid":
      return e.phoneInvalid;
    case "treatment_too_long":
      return formatMessage(e.treatmentTooLong, { max: CONTACT_TREATMENT_MAX_LENGTH });
    case "note_too_long":
      return formatMessage(e.noteTooLong, { max: CONTACT_NOTE_MAX_LENGTH });
  }
}

export function isContactFormValid(errors: ContactFormErrors): boolean {
  return Object.keys(errors).length === 0;
}

/**
 * נרמול מספר טלפון ישראלי לפורמט אחיד (05XXXXXXXX) לצורך שמירה/זיהוי
 * ייחודי במסד הנתונים (משימה 2.7) — כדי שאותו מספר שהוזן בפורמטים שונים
 * (עם/בלי +972, עם/בלי רווחים ומקפים) יזוהה כאותו לקוח ולא ייצור כפילות.
 * יש לקרוא לפונקציה רק אחרי שעבר `isValidIsraeliPhone`.
 */
export function normalizeIsraeliPhone(rawPhone: string): string {
  const digitsOnly = rawPhone.replace(/[\s-]/g, "").replace(/^\+/, "");
  if (digitsOnly.startsWith("972")) {
    return `0${digitsOnly.slice(3)}`;
  }
  return digitsOnly;
}

function isPlainRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

/**
 * האם שדה ה-honeypot מולא (אחרי trim). נבדק לפני כל שאר הבדיקות בשרת,
 * כדי שתשובת הבוט תהיה זהה להצלחה אמיתית.
 */
export function isHoneypotFilled(input: unknown): boolean {
  if (!isPlainRecord(input)) return false;
  const website = input.website;
  return typeof website === "string" && website.trim() !== "";
}

/**
 * מנרמל קלט לא מהימן (למשל מ-Server Action) לצורת `ContactFormValues`:
 * כל השדות הטקסטואליים חייבים להיות מחרוזות (אחרת `null`). מחרוזות נחתכות ברווחים
 * בקצוות; **לא** נחתכות לאורך מקסימלי — החריגה נדחית על ידי `validateContactForm`.
 *
 * שדות לא מוכרים נתעלמים בשקט (לא נדחים). במיוחד קלט שעדיין מכיל `marketingConsent`
 * (תיבה שהוסרה, החלטת בעלים §19 / OPEN-1) מתעלמים ממנו: הפונקציה בונה אובייקט חדש
 * ורק מהשדות המוכרים, ולכן ערך כזה לא נדחה כשגיאת טיפוס ולא מגיע לפלט.
 */
export function normalizeContactFormValues(input: unknown): ContactFormValues | null {
  if (!isPlainRecord(input)) return null;

  const { name, phone, treatmentId, note, website } = input;

  if (
    typeof name !== "string" ||
    typeof phone !== "string" ||
    typeof treatmentId !== "string" ||
    typeof note !== "string"
  ) {
    return null;
  }

  if (website !== undefined && typeof website !== "string") return null;

  return {
    name: name.trim(),
    phone: phone.trim(),
    treatmentId: treatmentId.trim(),
    note: note.trim(),
    website: website ?? "",
  };
}
