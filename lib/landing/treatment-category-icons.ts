/**
 * מיפוי אייקוני lucide לקטגוריות תפריט הטיפולים (משימה 20.10).
 *
 * הפונקציה טהורה ואינה מרנדרת JSX: מחזירה את רכיב האייקון לפי `category.id`.
 * ל-id שאינו מוכר (או אם הקטגוריה תתווסף בעתיד בלי מיפוי) מוחזר האייקון ברירת המחדל `Sparkles`.
 *
 * הנתונים עצמם (שמות, פריטים) נשארים ב-`treatment-menu.ts` ואינם משתנים כאן.
 */

import { Droplets, Sparkles, Waves, Zap, type LucideIcon } from "lucide-react";

/** אייקון ברירת המחדל לקטגוריה ללא מיפוי מפורש. */
export const TREATMENT_CATEGORY_FALLBACK_ICON: LucideIcon = Sparkles;

/**
 * מיפוי מפורש לפי `TreatmentMenuCategory.id`.
 * נשמר כ-Map (ולא כאובייקט) כדי שמפתחות כמו "constructor" לא יתפסו בטעות מתכונות של Object.
 */
const CATEGORY_ICONS: ReadonlyMap<string, LucideIcon> = new Map<string, LucideIcon>([
  ["laser-hair", Zap],
  ["body-contouring", Waves],
  ["advanced-skin", Sparkles],
  ["peeling-care", Droplets],
]);

/** מחזיר את רכיב האייקון של קטגוריית תפריט טיפולים; `Sparkles` ל-id לא מוכר. */
export function getTreatmentCategoryIcon(categoryId: string): LucideIcon {
  return CATEGORY_ICONS.get(categoryId) ?? TREATMENT_CATEGORY_FALLBACK_ICON;
}
