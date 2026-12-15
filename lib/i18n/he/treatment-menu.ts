/**
 * משימה 25.8 — שכבת התרגום של תפריט הטיפולים בעברית.
 * זהות (identity): הכותרות והתיאורים נלקחים ישירות מ-`lib/landing/treatment-menu.ts`, כך שאין
 * עותק עברי נוסף שיכול לסטות מהמקור. שמות הטיפולים והמכשירים אינם מתורגמים בשום שפה.
 */

import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";
import type { TreatmentCategoryId, TreatmentMenuOverlay } from "../types";

export const treatmentMenuHe: TreatmentMenuOverlay = {
  categories: Object.fromEntries(
    TREATMENT_MENU.map((category) => [category.id, category.title]),
  ) as Record<TreatmentCategoryId, string>,
  descriptions: Object.fromEntries(
    TREATMENT_MENU.flatMap((category) => category.items.map((item) => [item.name, item.description])),
  ),
};
