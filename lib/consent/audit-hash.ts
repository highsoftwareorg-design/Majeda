/**
 * hash ביקורת לחתימה על טופס הסכמה (משימה 18.2, ב').
 *
 * - **גרסה 2 (נוכחית):** SHA-256 על JSON קנוני (מפתחות ממוינים רקורסיבית) הכולל את הזהות
 *   והגרסה של התבנית, הגדרות השדות כפי שנשלפו, הערכים הנקיים, החתימות, פרטי האפוטרופוס
 *   וזמן החתימה. מכסה את כל מה שנשמר עבור הטופס.
 * - **גרסה 1 (ישנה, לאימות בלבד):** הנוסחה שהייתה לפני 18.2: SHA-256 של
 *   `JSON.stringify({ fieldValues, signatureClientData, signedAt })`. שורות שנחתמו בה נשארות
 *   ניתנות לאימות; לא משנים את התוצאה שלהן ולא מעדכנים שורות קיימות.
 *
 * הגרסה אינה נשמרת בעמודה נפרדת (אין שינוי סכמה); היא נגזרת באימות: `verifyAuditHash` מנסה
 * קודם גרסה 2 ואחר כך גרסה 1.
 *
 * מגבלה ידועה לגרסה 1: JSONB ב-PostgreSQL אינו שומר סדר מפתחות, ולכן אימות גרסה 1 מתוך
 * שורה שנשלפה מה-DB עלול להיכשל אם סדר המפתחות ב-`fieldValues` השתנה. לא משנים זאת כאן.
 */

import crypto from "crypto";
import { normalizeTemplateFields } from "@/lib/consent/validate-submission";

export type AuditHashVersion = 1 | 2;

/** קלט לחישוב גרסה 2 (הערכים כפי שנשמרים בפועל, לאחר הוולידציה) */
export interface AuditHashV2Input {
  signedConsentId: string;
  templateId: string;
  templateVersion: number;
  /** `template.fields` כפי שנשלפו מה-DB (לא מהימנים; מנורמלים בפונקציה) */
  templateFields: unknown;
  fieldValues: unknown;
  signatureClientData: string | null | undefined;
  signatureTherapistData: string | null | undefined;
  guardianName: string | null | undefined;
  guardianIdNumber: string | null | undefined;
  signedAt: Date | string;
}

/** קלט לחישוב גרסה 1 (נוסחה ישנה בלבד) */
export interface AuditHashV1Input {
  fieldValues: unknown;
  signatureClientData: unknown;
  signedAt: Date | string;
}

/** שורה מה-DB לאימות (שדות החתימה + ה-hash השמור). התבנית מועברת בנפרד ל-`verifyAuditHash` */
export type AuditHashRow = Omit<AuditHashV2Input, "templateFields"> & {
  auditHash: string | null;
};

function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function toIsoString(value: Date | string): string {
  return new Date(value).toISOString();
}

/** מסדר מפתחות של אובייקטים בצורה רקורסיבית, כך ש-JSON.stringify יהיה דטרמיניסטי */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      out[key] = canonicalize(source[key]);
    }
    return out;
  }
  return value;
}

function computeV2(input: AuditHashV2Input): string {
  const templateFields = normalizeTemplateFields(input.templateFields).map((f) => ({
    id: f.id,
    type: f.type,
    label: f.label,
    required: f.required,
  }));

  const payload = {
    v: 2,
    signedConsentId: input.signedConsentId,
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    templateFields,
    fieldValues: input.fieldValues ?? {},
    signatureClientData: input.signatureClientData ?? null,
    signatureTherapistData: input.signatureTherapistData ?? null,
    guardianName: input.guardianName ?? null,
    guardianIdNumber: input.guardianIdNumber ?? null,
    signedAt: toIsoString(input.signedAt),
  };

  return sha256Hex(JSON.stringify(canonicalize(payload)));
}

/**
 * הנוסחה הישנה (גרסה 1), זהה בדיוק לקוד שהיה ב-route לפני 18.2.
 * שמורה לצורך אימות שורות חתומות קיימות בלבד.
 */
export function computeAuditHashV1(input: AuditHashV1Input): string {
  return sha256Hex(
    JSON.stringify({
      fieldValues: input.fieldValues,
      signatureClientData: input.signatureClientData,
      signedAt: toIsoString(input.signedAt),
    })
  );
}

/** מחשב את ה-hash לחתימה חדשה (תמיד גרסה 2) */
export function computeAuditHash(input: AuditHashV2Input): {
  hash: string;
  version: 2;
} {
  return { hash: computeV2(input), version: 2 };
}

/**
 * מאמת hash שמור מול השורה והתבנית. מחזיר את הגרסה שהתאימה, או `valid:false` אם אין התאמה.
 * ניסיון גרסה 2 קודם, ואחר כך גרסה 1.
 */
export function verifyAuditHash(
  row: AuditHashRow,
  template: { fields: unknown }
): { valid: boolean; version: AuditHashVersion | null } {
  if (!row.auditHash) return { valid: false, version: null };

  const v2 = computeV2({ ...row, templateFields: template.fields });
  if (v2 === row.auditHash) return { valid: true, version: 2 };

  const v1 = computeAuditHashV1({
    fieldValues: row.fieldValues,
    signatureClientData: row.signatureClientData,
    signedAt: row.signedAt,
  });
  if (v1 === row.auditHash) return { valid: true, version: 1 };

  return { valid: false, version: null };
}
