"use client";

/**
 * כרטיס טיפול בודד של תפריט הטיפולים בדף הנחיתה (משימה 20.12).
 *
 * הרכיב מציג את הכרטיס בלבד (ללא דיאלוג). ההורה (20.14) מרכיב אותו בתוך `<ul data-treatment-cards>`
 * ומטפל בפתיחת `TreatmentDetailDialog` (20.13) דרך `onSelect`.
 *
 * מבנה: `<li data-treatment-card>` עוטף **בתוך** הרכיב (לא בהורה), כך שכל כרטיס נושא את ה-`li`
 * שלו והורה שמעביר כרטיס לא צריך לדעת על מבנה ה-DOM הפנימי. ההורה אחראי רק על ה-`<ul>`.
 *
 * תוכן הכרטיס: עיגול אייקון (לפי הקטגוריה, `getTreatmentCategoryIcon`), מכשיר/מותג (אם קיים) ב-`<bdi>`
 * כ-eyebrow, שם הטיפול, ושורת "לפרטים" עם חץ. **ללא תיאור (בדיאלוג בלבד), ללא מחירים, ללא תמונות.**
 *
 * נגישות:
 * - כולו `<button type="button">` אחד (יעד מגע >= 44px; `min-h-11` ורוחב מלא). `aria-haspopup="dialog"`.
 * - השם הנגיש = מכשיר (אם קיים) + שם הטיפול + "לפרטים". כל האייקונים `aria-hidden`.
 * - לא מסתמך על hover בלבד: בנייד העיצוב שלם; ה-hover/focus הם שיפור ויזואלי בלבד.
 * - ה-`ref` מועבר לכפתור (React 19: `ref` הוא prop רגיל). ההורה משתמש בו כדי להחזיר פוקוס לכרטיס
 *   שפתח את הדיאלוג (ראו הערה ב-`TreatmentCardProps.ref`).
 *
 * עיצוב: לוגי בלבד (`ps-/pe-/start/end`, `text-start`, `items-start`). ללא `transition: all`:
 * `transition-[transform,border-color,color]` ב-`--duration-card` (350ms) ו-`--ease-luxe`.
 * Hover/focus-visible = `translateY(-4px)` + `border-gold-dark` + צל רך דרך `::after` (`after:opacity-0`
 * -> `opacity-100`; הצל מוכן מראש ב-`shadow-lift`, בלי אנימציית `box-shadow`). כל תנועה תחת
 * `motion-safe:`; `hover:` כבר עטוף ב-`@media (hover: hover)` ב-Tailwind v4 (אין hover דביק במגע).
 * תחת `motion-reduce` אין מעבר כלל (שינוי צבע מיידי). **ללא תמונות ו-zoom בכרטיסים** (OQ-22.5).
 * צבעים וטוקנים קיימים בלבד: טקסט charcoal/gold-deep על porcelain/60 מעל champagne-wash
 * (ניגודיות AA, ראו `styles/tokens.css`).
 */

import type { Ref } from "react";
import { ArrowLeft } from "lucide-react";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { useDictionary } from "@/lib/i18n/use-language";
import { getTreatmentCategoryIcon } from "@/lib/landing/treatment-category-icons";
import type { TreatmentMenuCategory, TreatmentMenuItem } from "@/lib/landing/treatment-menu";
import { cn } from "@/lib/utils";

export interface TreatmentCardProps {
  /** הטיפול שהכרטיס מייצג (שם, מכשיר אופציונלי, תיאור - התיאור אינו מוצג בכרטיס). */
  item: TreatmentMenuItem;
  /**
   * הקטגוריה שהטיפול שייך לה: `id` לבחירת האייקון, `title` לשימוש ההורה (למשל כותרת הדיאלוג).
   * מסוג `Pick` כדי שההורה יוכל להעביר את `TREATMENT_MENU[i]` כמות שהוא.
   */
  category: Pick<TreatmentMenuCategory, "id" | "title">;
  /**
   * נקרא בלחיצה על הכרטיס. ההורה פותח את הדיאלוג עם `item` ו-`category`.
   * (הכפתור עצמו אינו Radix `DialogTrigger`: הדיאלוג נשלט ע"י ההורה, אחד לכל הדף.)
   */
  onSelect: (item: TreatmentMenuItem, category: Pick<TreatmentMenuCategory, "id" | "title">) => void;
  /**
   * `ref` לכפתור הכרטיס, לצורך החזרת פוקוס אחרי סגירת הדיאלוג.
   * Radix Dialog מחזיר פוקוס אוטומטית רק ל-`triggerRef` שמוגדר ע"י `DialogTrigger`; כאן הדיאלוג
   * נשלט ואין `DialogTrigger`, ולכן ב-20.13/20.14 יש להעביר את הפוקוס ידנית ב-`onCloseAutoFocus`
   * (`preventDefault()` ואז `triggerRef.current?.focus()` לפי הכרטיס שנבחר).
   */
  ref?: Ref<HTMLButtonElement>;
  className?: string;
}

const LANDING = { ar: landingAr, he: landingHe };

export function TreatmentCard({ item, category, onSelect, ref, className }: TreatmentCardProps) {
  // משימה 25.8: טקסט הקישור "לפרטים" מהמילון. שם הטיפול והמכשיר אינם מתורגמים.
  const copy = useDictionary(LANDING).treatments;
  const Icon = getTreatmentCategoryIcon(category.id);

  return (
    <li data-treatment-card className={cn("flex h-full", className)}>
      <button
        ref={ref}
        type="button"
        aria-haspopup="dialog"
        onClick={() => onSelect(item, category)}
        className={cn(
          "group relative isolate flex h-full min-h-11 w-full flex-col items-start gap-4 rounded-frame border border-hairline-light bg-porcelain/60 p-6 text-start",
          "transition-[transform,border-color,color] duration-(--duration-card) ease-luxe motion-reduce:transition-none",
          // צל רך: ::after שקוף מראש עם shadow-lift, מופעה ב-opacity בלבד (ללא transition של box-shadow).
          // -z-10 בתוך הקונטקסט של isolate: הצל נשאר מאחורי התוכן ולא נוגע בלחיצות.
          "after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-frame after:content-[''] after:opacity-0 after:shadow-lift",
          "after:transition-opacity after:duration-(--duration-card) after:ease-luxe motion-reduce:after:transition-none",
          "hover:border-gold-dark focus-visible:border-gold-dark",
          "hover:after:opacity-100 focus-visible:after:opacity-100",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark",
          // תנועה רק כשאין הפחתת תנועה. הערה: `motion-reduce:transform-none` לבדו לא מספיק כאן,
          // כי מצב hover (pseudo-class) בעל ספציפיות גבוהה יותר מ-`motion-reduce:` ויגבר עליו.
          "motion-safe:hover:[transform:translateY(-4px)] motion-safe:focus-visible:[transform:translateY(-4px)]",
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-12 shrink-0 items-center justify-center rounded-full border border-gold-dark bg-champagne"
        >
          <Icon aria-hidden="true" className="size-6 text-gold-deep" />
        </span>

        {item.device ? (
          <bdi className="text-caption font-bold tracking-(--type-label-tracking) text-gold-deep uppercase">
            {item.device}
          </bdi>
        ) : null}

        <span className="min-w-0 font-heading text-lead font-bold text-charcoal">{item.name}</span>

        <span className="mt-auto flex items-center gap-2 text-caption font-bold text-gold-deep">
          {copy.cardLink}
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        </span>
      </button>
    </li>
  );
}
