"use client";

/**
 * לשוניות קטגוריות הטיפולים של דף הנחיתה (משימה 20.11).
 *
 * הרכיב מציג את שורת הלשוניות בלבד; הפאנלים (`TabsContent`) מועברים מההורה כ-children,
 * וההורה שולט ב-`value` / `onValueChange` (נשלט). כך 20.14 מרכיב את הפאנלים בעצמו.
 *
 * עיצוב: לשונית = אייקון (`getTreatmentCategoryIcon`) + שם הקטגוריה + מספר הטיפולים.
 * סמן זהב יחיד נע מתחת ללשונית הפעילה (transform/opacity בלבד). במובייל השורה נגללת
 * אופקית עם מסכת קצה ובלי פס גלילה; בדסקטופ (`lg`) אין מסכה, והשורה ממורכזת.
 *
 * נגישות:
 * - Radix Tabs (roving tabindex, `aria-controls`/`aria-selected`) עם `dir="rtl"` כדי שהחצים
 *   יתנהגו בהתאם ל-RTL (ArrowLeft = הבאה, ArrowRight = הקודמת; Home/End כרגיל).
 * - **מספר הטיפולים אינו חלק מהשם הנגיש** (`aria-hidden`): השם של כל לשונית הוא שם הקטגוריה
 *   בלבד, כדי שקורא מסך לא יקריא "3" אחרי כל שם; המספר נשאר גלוי כמידע חזותי. הפאנל עצמו מפרט
 *   את הטיפולים, כך שאין אובדן מידע.
 * - האייקון `aria-hidden` (דקורטיבי).
 * - יעד מגע >= 44px (`min-h-11`); `focus-visible` עם outline זהב כהה (פנימי, כדי שלא ייחתך על ידי
 *   הגלילה האופקית).
 * - מצב פעיל אינו תלוי בצבע בלבד: גם משקל הגופן וגם הסמן.
 *
 * חריג מכלל "מאפיינים לוגיים בלבד" (מתועד): הסמן ממוקם עם `left-0` פיזי ומוזז עם
 * `translateX(offsetLeft)`. `offsetLeft` נמדד מהקצה הפיזי השמאלי של ה-offsetParent (ה-TabsList,
 * שהוא `relative`), ללא תלות בכיוון, ולכן העוגן הפיזי הוא הנכון לחישוב. `transform-origin: left`
 * מתאים לאותו עוגן.
 *
 * תנועה: מעברי transform/opacity בלבד; `motion-reduce` מבטל את המעבר של הסמן ושל הלשונית,
 * והגלילה לתצוגת הלשונית הפעילה משתמשת ב-`behavior: "auto"` כשהמשתמש ביקש הפחתת תנועה.
 *
 * גובה קבוע (`h-16`) לשורת הלשוניות: אין קפיצת layout בעת החלפת קטגוריה או בעת הופעת הסמן.
 *
 * אין CSS גלובלי: הסתרת פס הגלילה והמסכה הן Tailwind arbitrary values על הרכיב עצמו.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Tabs } from "radix-ui";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { useDictionary } from "@/lib/i18n/use-language";
import { getTreatmentCategoryIcon } from "@/lib/landing/treatment-category-icons";
import type { TreatmentMenuCategory } from "@/lib/landing/treatment-menu";
import { cn } from "@/lib/utils";

const LANDING = { ar: landingAr, he: landingHe };

/** בצד השרת אין DOM: `useLayoutEffect` מזהיר שם, ולכן נופלים ל-`useEffect`. */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface IndicatorBox {
  /** מיקום הלשונית הפעילה (px מהקצה הפיזי השמאלי של ה-TabsList). */
  x: number;
  /** רוחב הלשונית הפעילה (px). */
  w: number;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export interface TreatmentCategoryTabsProps {
  /** קטגוריות התפריט (בדרך כלל `TREATMENT_MENU`), לפי הסדר המוצג. */
  categories: readonly TreatmentMenuCategory[];
  /** `category.id` של הלשונית הפעילה (נשלט מההורה). */
  value: string;
  /** נקרא כשהמשתמש בוחר לשונית אחרת. */
  onValueChange: (value: string) => void;
  /** פאנלים (`TabsContent`) שההורה מרכיב; מוצגים מתחת לשורת הלשוניות. */
  children?: ReactNode;
  className?: string;
}

export function TreatmentCategoryTabs({
  categories,
  value,
  onValueChange,
  children,
  className,
}: TreatmentCategoryTabsProps) {
  // משימה 25.8: `aria-label` של שורת הלשוניות מהמילון (לפי השפה הפעילה).
  const copy = useDictionary(LANDING).treatments;
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<IndicatorBox | null>(null);
  const hasMountedRef = useRef(false);

  const findTab = useCallback(
    (id: string): HTMLElement | null => {
      const list = listRef.current;
      if (!list) return null;
      return (
        Array.from(list.querySelectorAll<HTMLElement>("[data-treatment-tab]")).find(
          (el) => el.dataset.treatmentTab === id,
        ) ?? null
      );
    },
    [],
  );

  const measure = useCallback(() => {
    const tab = findTab(value);
    if (!tab) {
      setIndicator(null);
      return;
    }
    const x = tab.offsetLeft;
    const w = tab.offsetWidth;
    // השוואה לפני setState: מונע רינדור מיותר כשהמדידה לא השתנתה.
    setIndicator((prev) => (prev && prev.x === x && prev.w === w ? prev : { x, w }));
  }, [findTab, value]);

  // מדידה לפני הצבע הראשון (ללא הבהוב) ובכל שינוי ערך/קטגוריות.
  useIsomorphicLayoutEffect(() => {
    measure();
  }, [measure, categories]);

  // מדידה מחדש כשהשורה או הלשוניות משנות גודל (פונטים, סיבוב מסך, שינוי רוחב).
  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(list);
    list
      .querySelectorAll<HTMLElement>("[data-treatment-tab]")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [measure, categories]);

  // גלילת הלשונית הפעילה לתצוגה במובייל. לא בטעינה הראשונה (הלשונית הראשונה כבר גלויה),
  // ו-block: "nearest" כדי לא לגלול את הדף אנכית אלא אם הלשונית אינה גלויה כלל.
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    findTab(value)?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [value, findTab]);

  return (
    <Tabs.Root
      value={value}
      onValueChange={onValueChange}
      dir="rtl"
      className={cn("flex w-full flex-col", className)}
    >
      <Tabs.List
        ref={listRef}
        aria-label={copy.tabsLabel}
        data-treatment-categories
        className={cn(
          "relative flex h-16 items-stretch gap-1 overflow-x-auto border-b border-hairline-light px-4 pt-2",
          "snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          // מסכת קצה בשני הצדדים (סימטרית, לכן זהה ב-RTL וב-LTR); רק כשהשורה נגללת (מתחת ל-lg).
          "max-lg:[mask-image:linear-gradient(to_right,transparent,var(--color-ink)_1.5rem,var(--color-ink)_calc(100%_-_1.5rem),transparent)]",
          "lg:overflow-visible lg:justify-center",
        )}
      >
        {/* סמן זהב יחיד. left-0 פיזי מתועד (ראו הערת הקובץ): המדידה היא offsetLeft. */}
        <span
          aria-hidden="true"
          data-treatment-indicator
          className={cn(
            "pointer-events-none absolute bottom-0 left-0 h-[3px] w-px origin-left rounded-full bg-gold-dark",
            "transition-transform duration-(--duration-quick) ease-luxe motion-reduce:transition-none",
            indicator ? "opacity-100" : "opacity-0",
          )}
          style={
            indicator
              ? { transform: `translateX(${indicator.x}px) scaleX(${indicator.w})` }
              : undefined
          }
        />

        {categories.map((category) => {
          const Icon = getTreatmentCategoryIcon(category.id);
          const isActive = category.id === value;
          // לפני המדידה הראשונה: קו תחתון סטטי ללשונית הפעילה (ללא הבהוב); אחריה הסמן נושא את התפקיד.
          const showStaticUnderline = isActive && indicator === null;
          return (
            <Tabs.Trigger
              key={category.id}
              value={category.id}
              data-treatment-tab={category.id}
              className={cn(
                "inline-flex h-full min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap px-4",
                "font-body text-body transition-colors duration-(--duration-quick) ease-luxe motion-reduce:transition-none",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-dark",
                isActive
                  ? "font-bold text-charcoal"
                  : "font-semibold text-taupe hover:text-gold-deep",
                showStaticUnderline && "shadow-[inset_0_-3px_0_0_var(--color-gold-dark)]",
              )}
            >
              <Icon aria-hidden="true" className="size-5 shrink-0 text-gold-deep" />
              <span>{category.title}</span>
              <span
                aria-hidden="true"
                className="text-caption font-bold tabular-nums text-gold-deep"
              >
                {category.items.length}
              </span>
            </Tabs.Trigger>
          );
        })}
      </Tabs.List>

      {children}
    </Tabs.Root>
  );
}
