/**
 * ולידציה משותפת לטופס "השארת פרטים" בדף הנחיתה (משימה 2.6, הקשחה 18.4).
 * רצה בצד לקוח (טופס הנחיתה) וגם בצד שרת (`lib/actions/contact.ts`) — ללא תלות
 * בספריית סכמות חיצונית (zod וכו׳), כדי להישאר עקבי עם שאר הפרויקט.
 */

/** מגבלות אורך (אחרי trim). חריגה נדחית — אין חיתוך שקט. */
export const CONTACT_NAME_MAX_LENGTH = 80;
export const CONTACT_NOTE_MAX_LENGTH = 500;
export const CONTACT_TREATMENT_MAX_LENGTH = 80;

export type ContactFormValues = {
  name: string;
  phone: string;
  treatmentId: string;
  note: string;
  marketingConsent: boolean;
  /**
   * שדה honeypot נסתר (18.4). אדם אינו רואה ואינו ממלא אותו; בוטים שממלאים
   * כל שדה ימלאו אותו. ערך לא ריק → השרת מחזיר הצלחה מדומה ללא שמירה.
   */
  website?: string;
};

export type ContactFormErrors = Partial<
  Record<
    keyof Omit<ContactFormValues, "marketingConsent" | "website">,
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

export function validateContactForm(
  values: ContactFormValues
): ContactFormErrors {
  const errors: ContactFormErrors = {};
  const name = values.name.trim();
  const note = values.note.trim();
  const treatmentId = values.treatmentId.trim();

  if (!name) {
    errors.name = "נא להזין שם מלא";
  } else if (name.length > CONTACT_NAME_MAX_LENGTH) {
    errors.name = `השם ארוך מדי (עד ${CONTACT_NAME_MAX_LENGTH} תווים)`;
  }

  if (!values.phone.trim()) {
    errors.phone = "נא להזין מספר טלפון";
  } else if (!isValidIsraeliPhone(values.phone)) {
    errors.phone = "מספר טלפון לא תקין — נא להזין מספר ישראלי תקין (לדוגמה: 050-1234567)";
  }

  if (treatmentId.length > CONTACT_TREATMENT_MAX_LENGTH) {
    errors.treatmentId = `שם הטיפול ארוך מדי (עד ${CONTACT_TREATMENT_MAX_LENGTH} תווים)`;
  }

  if (note.length > CONTACT_NOTE_MAX_LENGTH) {
    errors.note = `ההערה ארוכה מדי (עד ${CONTACT_NOTE_MAX_LENGTH} תווים)`;
  }

  return errors;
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
 * כל השדות הטקסטואליים חייבים להיות מחרוזות והבוליאני חייב להיות boolean
 * (אחרת `null`). מחרוזות נחתכות ברווחים בקצוות; **לא** נחתכות לאורך מקסימלי —
 * החריגה נדחית על ידי `validateContactForm`.
 */
export function normalizeContactFormValues(input: unknown): ContactFormValues | null {
  if (!isPlainRecord(input)) return null;

  const { name, phone, treatmentId, note, marketingConsent, website } = input;

  if (
    typeof name !== "string" ||
    typeof phone !== "string" ||
    typeof treatmentId !== "string" ||
    typeof note !== "string" ||
    typeof marketingConsent !== "boolean"
  ) {
    return null;
  }

  if (website !== undefined && typeof website !== "string") return null;

  return {
    name: name.trim(),
    phone: phone.trim(),
    treatmentId: treatmentId.trim(),
    note: note.trim(),
    marketingConsent,
    website: website ?? "",
  };
}
