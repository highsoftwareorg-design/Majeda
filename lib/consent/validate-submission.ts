/**
 * ולידציה בצד שרת לחתימה על טופס הסכמה (משימה 18.1, ממצא אבטחה 2026-12-02).
 *
 * עזר טהור (ללא DB ו-Request): מקבל את גוף הבקשה הגולמי, את שדות התבנית ואת תאריך הלידה
 * של הלקוח/ה, ומחזיר נתונים מנוקים בלבד. הערכים שנשמרים ב-route מגיעים רק מ-`data`,
 * לעולם לא מ-`body` הגולמי.
 *
 * מפתחות השדות בתבנית הם `id` (לא `name`), עם סוגים text | boolean | checkbox | signature.
 */

import { isMinor } from "@/lib/consent/is-minor";

// ---------------------------------------------------------------------------
// קבועים
// ---------------------------------------------------------------------------

/** אורך מקסימלי של ערך טקסט בשדה (אחרי trim) */
export const MAX_TEXT_FIELD_LENGTH = 1000;

/** אורך כולל מקסימלי של data URL של חתימה (~500KB בינארי). בדיקה לפני פענוח. */
export const MAX_SIGNATURE_LENGTH = 700_000;

const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const GUARDIAN_NAME_MIN = 2;
const GUARDIAN_NAME_MAX = 100;
const GUARDIAN_ID_RE = /^\d{5,15}$/;

const ALLOWED_BODY_KEYS = new Set([
  "fieldValues",
  "signatureClientData",
  "guardianName",
  "guardianIdNumber",
]);

/** מפתחות שאסור לקבל כשמות שדות (מניעת זיהום prototype) */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const KNOWN_FIELD_TYPES = new Set(["text", "boolean", "checkbox", "signature"]);

// הודעות שגיאה בעברית (קצרות, ללא החזרת הערכים שהוזנו)
export const SUBMISSION_ERRORS = {
  invalidRequest: "בקשה לא תקינה",
  requiredText: "יש למלא את כל השדות החובה",
  requiredCheckbox: "יש לסמן את כל סעיפי ההסכמה החובה",
  requiredBoolean: "יש לענות על כל השאלות החובה",
  invalidFieldValue: "אחד מערכי הטופס אינו תקין",
  fieldValueTooLong: "אחד מערכי הטופס ארוך מדי",
  signatureRequired: "נדרשת חתימה",
  signatureInvalid: "החתימה אינה בפורמט תקין",
  signatureTooLarge: "החתימה גדולה מדי",
  guardianRequired: "פרטי האפוטרופוס חובה עבור קטין/ה",
  guardianNameInvalid: "שם האפוטרופוס אינו תקין",
  guardianIdInvalid: "מספר הזהות של האפוטרופוס אינו תקין",
} as const;

// ---------------------------------------------------------------------------
// טיפוסים
// ---------------------------------------------------------------------------

export type ConsentFieldType = "text" | "boolean" | "checkbox" | "signature";

export interface ConsentFieldDef {
  id: string;
  type: ConsentFieldType;
  label: string;
  required: boolean;
}

export interface ValidateSubmissionInput {
  /** גוף הבקשה כפי שפוענח מ-JSON (לא מהימן) */
  body: unknown;
  /** `template.fields` מה-DB (לא מהימן) */
  templateFields: unknown;
  /** `client.birthDate` מה-DB */
  birthDate: Date | null | undefined;
  /** מועד הבדיקה (לחישוב גיל) */
  now: Date;
}

export interface ValidatedSubmission {
  fieldValues: Record<string, string | boolean>;
  signatureClientData: string | null;
  guardianName: string | null;
  guardianIdNumber: string | null;
}

export type ValidateSubmissionResult =
  | { ok: true; data: ValidatedSubmission }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// עזרים
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * מנרמל את שדות התבנית כמו ב-`app/sign/[token]/page.tsx`: שדה פגום (ללא id/type/label
 * תקינים, או סוג לא מוכר) מתעלמים ממנו. אם `fields` אינו מערך — רשימה ריקה.
 */
export function normalizeTemplateFields(raw: unknown): ConsentFieldDef[] {
  if (!Array.isArray(raw)) return [];
  const out: ConsentFieldDef[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const { id, type, label, required } = item;
    if (typeof id !== "string" || id.length === 0) continue;
    if (typeof type !== "string" || !KNOWN_FIELD_TYPES.has(type)) continue;
    if (typeof label !== "string") continue;
    out.push({
      id,
      type: type as ConsentFieldType,
      label,
      required: Boolean(required),
    });
  }
  return out;
}

/** בודק חתימה: data URL של PNG בלבד, בגודל מוגבל, עם חתימת PNG תקינה בתוכן המפוענח */
function isValidPngSignature(value: string): boolean {
  if (!value.startsWith(PNG_DATA_URL_PREFIX)) return false;
  const payload = value.slice(PNG_DATA_URL_PREFIX.length);
  if (payload.length === 0 || payload.length % 4 !== 0) return false;
  if (!BASE64_RE.test(payload)) return false;
  const decoded = Buffer.from(payload, "base64");
  return decoded.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}

function fail(error: string): ValidateSubmissionResult {
  return { ok: false, error };
}

// ---------------------------------------------------------------------------
// ולידציה ראשית
// ---------------------------------------------------------------------------

export function validateSubmission(
  input: ValidateSubmissionInput
): ValidateSubmissionResult {
  const { body, birthDate, now } = input;

  // 1. צורת הבקשה: אובייקט פשוט עם מפתחות מותרים בלבד
  if (!isPlainObject(body)) return fail(SUBMISSION_ERRORS.invalidRequest);
  for (const key of Object.keys(body)) {
    if (!ALLOWED_BODY_KEYS.has(key)) return fail(SUBMISSION_ERRORS.invalidRequest);
  }

  const fields = normalizeTemplateFields(input.templateFields);
  const fieldById = new Map<string, ConsentFieldDef>();
  for (const f of fields) fieldById.set(f.id, f);
  const hasSignatureField = fields.some((f) => f.type === "signature");

  // 2. fieldValues: אובייקט פשוט, מפתחות של שדות תבנית שאינם חתימה, וערכים לפי סוג
  const rawValues = body.fieldValues;
  if (!isPlainObject(rawValues)) return fail(SUBMISSION_ERRORS.invalidRequest);

  const valueKeys = Object.keys(rawValues);
  if (valueKeys.length > fields.length) return fail(SUBMISSION_ERRORS.invalidRequest);

  const fieldValues: Record<string, string | boolean> = {};
  for (const key of valueKeys) {
    if (FORBIDDEN_KEYS.has(key)) return fail(SUBMISSION_ERRORS.invalidRequest);
    const def = fieldById.get(key);
    if (!def || def.type === "signature") return fail(SUBMISSION_ERRORS.invalidRequest);

    const value = rawValues[key];
    if (def.type === "text") {
      if (typeof value !== "string") return fail(SUBMISSION_ERRORS.invalidFieldValue);
      const trimmed = value.trim();
      if (trimmed.length > MAX_TEXT_FIELD_LENGTH) {
        return fail(SUBMISSION_ERRORS.fieldValueTooLong);
      }
      fieldValues[key] = trimmed;
    } else {
      // boolean ו-checkbox: בוליאני בדיוק
      if (typeof value !== "boolean") return fail(SUBMISSION_ERRORS.invalidFieldValue);
      fieldValues[key] = value;
    }
  }

  // 3. שדות חובה לפי התבנית
  for (const def of fields) {
    if (!def.required || def.type === "signature") continue;
    const value = fieldValues[def.id];
    if (def.type === "text") {
      if (typeof value !== "string" || value.length === 0) {
        return fail(SUBMISSION_ERRORS.requiredText);
      }
    } else if (def.type === "checkbox") {
      if (value !== true) return fail(SUBMISSION_ERRORS.requiredCheckbox);
    } else if (def.type === "boolean") {
      if (typeof value !== "boolean") return fail(SUBMISSION_ERRORS.requiredBoolean);
    }
  }

  // 4. חתימה
  const rawSignature = body.signatureClientData;
  let signatureClientData: string | null = null;
  if (hasSignatureField) {
    if (rawSignature === undefined || rawSignature === null || rawSignature === "") {
      return fail(SUBMISSION_ERRORS.signatureRequired);
    }
    if (typeof rawSignature !== "string") return fail(SUBMISSION_ERRORS.signatureInvalid);
    if (rawSignature.length > MAX_SIGNATURE_LENGTH) {
      return fail(SUBMISSION_ERRORS.signatureTooLarge);
    }
    if (!isValidPngSignature(rawSignature)) return fail(SUBMISSION_ERRORS.signatureInvalid);
    signatureClientData = rawSignature;
  } else if (
    rawSignature !== undefined &&
    rawSignature !== null &&
    rawSignature !== ""
  ) {
    // בתבנית בלי שדה חתימה לא מקבלים חתימה
    return fail(SUBMISSION_ERRORS.invalidRequest);
  }

  // 5. אפוטרופוס/ית: חובה רק לקטין/ה, לפי הגיל שחושב בשרת מתאריך הלידה ב-DB
  let guardianName: string | null = null;
  let guardianIdNumber: string | null = null;
  if (isMinor(birthDate, now)) {
    const rawName = body.guardianName;
    const rawId = body.guardianIdNumber;
    if (
      typeof rawName !== "string" ||
      rawName.trim().length === 0 ||
      typeof rawId !== "string" ||
      rawId.trim().length === 0
    ) {
      return fail(SUBMISSION_ERRORS.guardianRequired);
    }
    const name = rawName.trim();
    if (name.length < GUARDIAN_NAME_MIN || name.length > GUARDIAN_NAME_MAX) {
      return fail(SUBMISSION_ERRORS.guardianNameInvalid);
    }
    const idDigits = rawId.replace(/[\s-]/g, "");
    if (!GUARDIAN_ID_RE.test(idDigits)) {
      return fail(SUBMISSION_ERRORS.guardianIdInvalid);
    }
    guardianName = name;
    guardianIdNumber = idDigits;
  }
  // בגיר/ה: שדות אפוטרופוס שנשלחו מתעלמים מהם (לא נשמרים, לא נדחים)

  return {
    ok: true,
    data: {
      fieldValues,
      signatureClientData,
      guardianName,
      guardianIdNumber,
    },
  };
}
