"use client";

/**
 * סקשן "הטיפולים שלנו" של דף הנחיתה (משימות 20.11-20.14).
 *
 * זרימה: מבקרת בוחרת תחום בשורת הלשוניות (`TreatmentCategoryTabs`), רואה את הטיפולים של התחום
 * כרשת כרטיסים (`TreatmentCard`), ולחיצה על כרטיס פותחת את פרטי הטיפול בדיאלוג יחיד
 * (`TreatmentDetailDialog`). אין אקורדיון ואין כפתורי סינון.
 *
 * מבנה: כל פאנלי הקטגוריות מרונדרים (`forceMount`) באותה תא גריד (`col-start-1 row-start-1`).
 * רק הפאנל הפעיל גלוי; הלא-פעילים שקופים, מוזזים מטה (8px), לא ניתנים ללחיצה, `invisible`
 * (אחרי המעבר) עם `aria-hidden` ו-`inert`. כך גובה האזור נקבע לפי הפאנל הגבוה ביותר והוא אינו
 * קופץ בין קטגוריות (layout shift = 0). קטגוריה קצרה משאירה מרווח ריק (ראו OPEN-20.4 ב-PLAN.md).
 *
 * מצב הדיאלוג: הפריט והקטגוריה שנבחרו נשמרים ב-state גם בסגירה, כדי שאנימציית היציאה של
 * הדיאלוג תרוץ (הדיאלוג מחזיר null כשאין פריט). החזרת הפוקוס: `returnFocusRef` מצביע לכרטיס
 * שפתח את הדיאלוג (ה-refs של הכרטיסים נאספים ב-`cardRefs`).
 *
 * עיצוב: רצועה בהירה (champagne-wash, `data-band="light"`), eyebrow `01 / הטיפולים`, כותרת
 * David Libre, תמונת אווירה בראש הסקשן (`SECTION_IMAGES.treatments`, ללא תמונות של אנשים או
 * מכשירים בכרטיסים). תוכן מלא מ-`TREATMENT_MENU` (ללא מחירים, ללא הבטחות תוצאה).
 *
 * תנועה: מעברי `opacity`/`translate`/`visibility` בלבד, `--duration-quick`, `motion-reduce` מיידי.
 */

import { useRef, useState } from "react";
import Image from "next/image";
import { SECTION_IMAGES } from "@/lib/landing/section-images";
import {
  TREATMENT_MENU,
  type TreatmentMenuCategory,
  type TreatmentMenuItem,
} from "@/lib/landing/treatment-menu";
import { Tabs } from "radix-ui";
import { TreatmentCategoryTabs } from "@/components/landing/TreatmentCategoryTabs";
import { TreatmentCard } from "@/components/landing/TreatmentCard";
import { TreatmentDetailDialog } from "@/components/landing/TreatmentDetailDialog";
import { cn } from "@/lib/utils";

type CategoryRef = Pick<TreatmentMenuCategory, "id" | "title">;

interface SelectedTreatment {
  item: TreatmentMenuItem;
  category: CategoryRef;
}

export function TreatmentMenuSection() {
  const [activeCategoryId, setActiveCategoryId] = useState(TREATMENT_MENU[0].id);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  // נשמר גם בסגירה, כדי שאנימציית היציאה של הדיאלוג תרוץ.
  const [selected, setSelected] = useState<SelectedTreatment | null>(null);

  // הכרטיס שפתח את הדיאלוג (להחזרת פוקוס) ומפת כל הכרטיסים לפי מפתח.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());

  function handleSelect(item: TreatmentMenuItem, category: CategoryRef) {
    returnFocusRef.current = cardRefs.current.get(cardKey(category.id, item.name)) ?? null;
    setSelected({ item, category });
    setIsDialogOpen(true);
  }

  return (
    <section
      id="treatments"
      data-treatments
      data-treatment-menu
      data-band="light"
      data-band-tone="champagne"
      className="w-full bg-champagne-wash px-gutter py-section"
      aria-labelledby="treatments-heading"
    >
      <div className="mx-auto flex w-full max-w-landing flex-col gap-stack">
        <div className="grid w-full grid-cols-1 items-end gap-stack lg:grid-cols-[5fr_7fr] lg:gap-grid">
          <header data-section-heading className="flex flex-col items-start gap-6">
            <p className="font-body text-xs font-semibold uppercase tracking-widest text-gold-deep">
              01 / הטיפולים
            </p>
            <h2
              id="treatments-heading"
              className="measure-heading font-heading text-h2 font-medium text-charcoal"
            >
              הטיפולים <em className="italic">שלנו</em>
            </h2>
            <span aria-hidden="true" className="rule-gilded" />
            <p className="measure-prose text-body text-taupe">
              בחרו תחום כדי לגלות את הטיפולים והמכשירים שלנו, ולחצו על כרטיס לפרטים נוספים.
              לקביעת תור או להתאמה אישית, נשמח שתפנו אלינו.
            </p>
          </header>

          <div
            data-landing-image="treatments"
            className="frame-zoom frame-hairline-light relative aspect-landscape w-full overflow-hidden rounded-frame bg-sand"
          >
            <div data-landing-parallax className="absolute inset-0">
              <Image
                src={SECTION_IMAGES.treatments.src}
                alt={SECTION_IMAGES.treatments.alt}
                fill
                sizes="(min-width: 1280px) 640px, (min-width: 1024px) 55vw, 100vw"
                className="object-cover"
              />
            </div>
          </div>
        </div>

        <TreatmentCategoryTabs
          categories={TREATMENT_MENU}
          value={activeCategoryId}
          onValueChange={setActiveCategoryId}
        >
          {/* כל הפאנלים באותו תא גריד: הגובה נקבע לפי הגבוה ביותר, ללא קפיצה במעבר. */}
          <div className="grid w-full pt-8">
            {TREATMENT_MENU.map((category) => {
              const isActive = category.id === activeCategoryId;
              return (
                <Tabs.Content
                  key={category.id}
                  value={category.id}
                  forceMount
                  aria-hidden={!isActive}
                  inert={!isActive}
                  className={cn(
                    "col-start-1 row-start-1 transition-[opacity,translate,visibility] duration-(--duration-quick) ease-luxe motion-reduce:transition-none",
                    isActive
                      ? "opacity-100 translate-y-0"
                      : "pointer-events-none invisible translate-y-2 opacity-0",
                  )}
                >
                  <ul
                    data-treatment-cards
                    className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
                  >
                    {category.items.map((item) => (
                      <TreatmentCard
                        key={item.name}
                        item={item}
                        category={category}
                        onSelect={handleSelect}
                        ref={(el) => {
                          const key = cardKey(category.id, item.name);
                          if (el) cardRefs.current.set(key, el);
                          else cardRefs.current.delete(key);
                        }}
                      />
                    ))}
                  </ul>
                </Tabs.Content>
              );
            })}
          </div>
        </TreatmentCategoryTabs>
      </div>

      <TreatmentDetailDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        item={selected?.item ?? null}
        category={selected?.category ?? null}
        returnFocusRef={returnFocusRef}
      />
    </section>
  );
}

function cardKey(categoryId: string, itemName: string): string {
  return `${categoryId}/${itemName}`;
}

export default TreatmentMenuSection;
