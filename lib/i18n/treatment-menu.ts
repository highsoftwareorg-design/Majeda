/**
 * משימה 25.8 — תפריט הטיפולים לפי שפה.
 *
 * `getLocalizedMenu(lang)` מחזיר את מבנה `TREATMENT_MENU` (אותו טיפוס, אותו סדר, אותם `id`, `name`,
 * `device`) עם `title` של הקטגוריה ו-`description` של כל פריט לפי השפה. ה-`name` וה-`device` לעולם
 * לא מוחלפים. המערכים נבנים פעם אחת (מודול) כדי שההפניה תהיה יציבה בין רינדורים.
 */

import { TREATMENT_MENU, type TreatmentMenuCategory } from "@/lib/landing/treatment-menu";
import { treatmentMenuAr } from "./ar/treatment-menu";
import { treatmentMenuHe } from "./he/treatment-menu";
import type { Lang, TreatmentMenuOverlay } from "./types";

function buildMenu(overlay: TreatmentMenuOverlay): TreatmentMenuCategory[] {
  return TREATMENT_MENU.map((category) => ({
    ...category,
    // נפילה לעברית רק אם מפתח חסר; בדיקת השלמות מכוסה בבדיקות (אין מפתח חסר בפועל).
    title: overlay.categories[category.id as keyof TreatmentMenuOverlay["categories"]] ?? category.title,
    items: category.items.map((item) => ({
      ...item,
      description: overlay.descriptions[item.name] ?? item.description,
    })),
  }));
}

const MENUS: Record<Lang, TreatmentMenuCategory[]> = {
  ar: buildMenu(treatmentMenuAr),
  he: buildMenu(treatmentMenuHe),
};

export function getLocalizedMenu(lang: Lang): TreatmentMenuCategory[] {
  return MENUS[lang];
}
