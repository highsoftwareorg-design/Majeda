/**
 * חישוב האם הלקוח/ה קטין/ה (גיל < 18) — משותף לעמוד החתימה ולוולידציה בשרת (משימה 18.1).
 *
 * החישוב זהה למה שהיה מוטמע ב-`app/sign/[token]/page.tsx`: הגיל נקבע לפי תאריך לועזי מקומי,
 * וכשיום ההולדת טרם חל בשנה הנוכחית מפחיתים שנה אחת.
 */

export const ADULT_AGE = 18;

/**
 * @param birthDate תאריך הלידה (null/undefined = לא ידוע → לא קטין/ה, כמו בלקוח היום)
 * @param now מועד הבדיקה (מוזרק לצורך בדיקתיות)
 */
export function isMinor(
  birthDate: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!birthDate) return false;
  const hadBirthdayThisYear =
    now >= new Date(now.getFullYear(), birthDate.getMonth(), birthDate.getDate());
  const age =
    now.getFullYear() -
    birthDate.getFullYear() -
    (hadBirthdayThisYear ? 0 : 1);
  return age < ADULT_AGE;
}
