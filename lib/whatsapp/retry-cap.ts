/**
 * lib/whatsapp/retry-cap.ts
 * Task 17.7 (D4) — תקרת ניסיונות FAILED (מקסימום 3) לתור/מעקב, במקום שורת FAILED בכל ריצת cron.
 *
 * הספירה: Message בסטטוס FAILED לאותו sourceType/sourceId (ו-templateId כשצוין — חובה לתורים, כי תזכורת 24h ו-3h
 * חולקות sourceId). לא נספרות הודעות שנסגרו מסיבות שאינן ניסיון שליחה:
 *   - duplicate_run (17.7 / 16.7 — הפסד במירוץ מול ריצה מקבילה)
 *   - appointment_not_eligible / confirmation_expired (17.5 — סגירה של אישור תור שאינו רלוונטי יותר)
 *
 * אין שינוי סכמה ואין ערך סטטוס חדש. `errorCode` הוא nullable: לכן הסינון מפורש עם OR (ב-Prisma `notIn`
 * לא מתאים ל-NULL, והודעה עם errorCode=null צריכה להיספר).
 *
 * פרטיות: הלוג המצטבר מכיל ספירה בלבד, בלי מזהים, טלפונים או תוכן.
 */

import { prisma } from '@/lib/db/prisma';

/** מספר הכשלונות המקסימלי לתור/מעקב לפני שמפסיקים לנסות (קבוע). */
export const MAX_FAILED_ATTEMPTS = 3;

/** קודי FAILED שאינם נספרים בתקרה (לא ניסיון שליחה שנכשל). */
export const CAP_EXCLUDED_ERROR_CODES: readonly string[] = [
  'duplicate_run',
  'appointment_not_eligible',
  'confirmation_expired',
];

export interface FailedCapScope {
  sourceType: string;
  sourceId: string;
  /** כשצוין — סופרים רק הודעות עם תבנית זו (למשל appointment_reminder_24h לעומת _3h). */
  templateId?: string;
}

/** תנאי ה-where של הספירה (מיוצא לבדיקות). */
export function buildFailedAttemptsWhere(scope: FailedCapScope) {
  return {
    sourceType: scope.sourceType,
    sourceId: scope.sourceId,
    status: 'FAILED',
    ...(scope.templateId ? { templateId: scope.templateId } : {}),
    OR: [{ errorCode: null }, { errorCode: { notIn: [...CAP_EXCLUDED_ERROR_CODES] } }],
  };
}

/** מספר הכשלונות (ניסיונות שליחה שנכשלו) עבור התור/מעקב. */
export async function countFailedAttempts(scope: FailedCapScope): Promise<number> {
  return prisma.message.count({ where: buildFailedAttemptsWhere(scope) });
}

/** true כשהגענו לתקרה (ספירה ≥ MAX_FAILED_ATTEMPTS). */
export async function hasReachedFailedCap(scope: FailedCapScope): Promise<boolean> {
  const count = await countFailedAttempts(scope);
  return count >= MAX_FAILED_ATTEMPTS;
}

/** שורת לוג אחת לריצה (צבירה), בלי PII. לא נקראת כש-skipped=0. */
export function logCapSkips(skipped: number): void {
  if (skipped > 0) {
    console.warn(`[whatsapp] ${skipped} הודעות דולגו: מגבלת ${MAX_FAILED_ATTEMPTS} כשלונות`);
  }
}
