"use client";

/**
 * דיאלוג פרטי טיפול של דף הנחיתה (משימה 20.13).
 *
 * הדיאלוג נשלט ואחד לכל הדף: ההורה (20.14) שומר את `open`, את הפריט והקטגוריה שנבחרו, ואת
 * ה-ref של הכרטיס שפתח אותו. הרכיב לא מחזיק state משלו מלבד דגל פנימי ל-CTA.
 *
 * עיצוב: `Dialog` מ-`components/ui/dialog.tsx` בלי שינוי ברירות המחדל שלו (האדמין לא מושפע).
 * עקיפות מחלקות דרך `className` (tailwind-merge):
 * - נייד (< sm): bottom sheet מחובר לתחתית, רוחב מלא, `max-h-[85dvh]` עם גלילה פנימית,
 *   פינות עליונות מעוגלות, ריפוד תחתון עם `env(safe-area-inset-bottom)`, ידית דקורטיבית.
 * - sm ומעלה: ממורכז, `max-w-lg` (ברירת המחדל של הרכיב).
 * - משטח porcelain, טקסט charcoal/taupe/gold-deep בלבד (רצועה בהירה), overlay `ink` שקוף חלקית
 *   דרך `overlayClassName` (תוספת ל-`DialogContent`).
 * - אנימציות כניסה/יציאה של tw-animate-css (transform/opacity); `motion-reduce` = ללא אנימציה.
 *
 * RTL: התוכן מוצג בפורטל מחוץ ל-`<main dir="rtl">`, ולכן `dir="rtl"` ו-`lang` (לפי השפה הפעילה,
 * משימה 25.8) מוגדרים מפורשות על `DialogContent`. שתי השפות RTL. כל המיקום והריפוד בעזרת מאפיינים לוגיים (`ps-/pe-/start/end`).
 *
 * החזרת פוקוס: Radix מחזיר פוקוס רק ל-`triggerRef` של `DialogTrigger`, ואין כאן `DialogTrigger`.
 * לכן `onCloseAutoFocus` מבטל את ברירת המחדל ומחזיר את הפוקוס ל-`returnFocusRef` (הכרטיס שפתח).
 * במסלול ה-CTA הפוקוס עובר ל-`#booking` במקום (ראו `handleCtaClick`).
 *
 * CTA: `<a href="#booking">`. הלחיצה מבטלת את הניווט הנייטיבי, סוגרת את הדיאלוג, ולאחר שהפוקוס
 * של Radix שוחרר (ב-`onCloseAutoFocus`, אחרי rAF + setTimeout 0) גוללת ל-`#booking` (fallback
 * ל-`#contact-form`), מעדכנת את ה-hash ומעבירה פוקוס לשדה הראשון בטופס (אחרת ליעד עצמו).
 * גלילה חלקה רק כשאין הפחתת תנועה.
 *
 * נגישות: `role="dialog"` ו-`aria-labelledby`/`aria-describedby` של Radix מתוך Title/Description;
 * `aria-modal="true"` מפורש; Esc וללחיצה על ה-overlay סוגרים; מלכודת פוקוס של Radix; כפתור סגירה
 * ברירת מחדל של הרכיב (44px, `aria-label="סגירה"`). eyebrow המכשיר מופיע רק אם קיים `device`.
 */

import { useRef, type MouseEvent, type RefObject } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { useDictionary, useLanguage } from "@/lib/i18n/use-language";
import type { TreatmentMenuCategory, TreatmentMenuItem } from "@/lib/landing/treatment-menu";
import { cn } from "@/lib/utils";

const LANDING = { ar: landingAr, he: landingHe };

const BOOKING_TARGET_ID = "booking";
const BOOKING_FALLBACK_ID = "contact-form";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** מעביר פוקוס ליעד ההזמנה: שדה הטופס הראשון אם קיים, אחרת היעד עצמו. */
function focusBookingTarget(): void {
  const target =
    document.getElementById(BOOKING_TARGET_ID) ?? document.getElementById(BOOKING_FALLBACK_ID);
  if (!target) return;

  target.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  });

  // עדכון ה-hash בלי ניווט נייטיבי (שהיה קופץ מיד ומבטל את הגלילה החלקה).
  if (target.id) {
    window.history.replaceState(null, "", `#${target.id}`);
  }

  const firstField = target.querySelector<HTMLElement>(
    "input:not([type='hidden']):not([disabled]), select:not([disabled]), textarea:not([disabled])",
  );
  if (firstField) {
    firstField.focus({ preventScroll: true });
    return;
  }
  // יעד שאינו ניתן למיקוד מקבל tabindex=-1 כדי שהפוקוס יוכל לעבור אליו.
  if (!target.hasAttribute("tabindex")) {
    target.setAttribute("tabindex", "-1");
  }
  target.focus({ preventScroll: true });
}

export interface TreatmentDetailDialogProps {
  /** מצב הפתיחה (נשלט ע"י ההורה). */
  open: boolean;
  /** נקרא בסגירה (Esc, overlay, כפתור סגירה, או CTA). */
  onOpenChange: (open: boolean) => void;
  /** הטיפול שמוצג. `null` = אין מה להציג (הדיאלוג לא מרונדר). */
  item: TreatmentMenuItem | null;
  /** הקטגוריה של הטיפול (eyebrow). `null` = לא מרונדר. */
  category: Pick<TreatmentMenuCategory, "id" | "title"> | null;
  /**
   * ה-ref של הכרטיס שפתח את הדיאלוג (`TreatmentCardProps.ref`). בסגירה (שלא דרך CTA) הפוקוס
   * חוזר אליו. אם לא מוגדר, מתנהג כמו ברירת המחדל של Radix (ללא יעד).
   */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export function TreatmentDetailDialog({
  open,
  onOpenChange,
  item,
  category,
  returnFocusRef,
}: TreatmentDetailDialogProps) {
  // משימה 25.8: השפה הפעילה והטקסטים (סגירה, CTA) מהמילון. נקראים לפני ה-early return.
  const lang = useLanguage();
  const copy = useDictionary(LANDING).treatments;
  // מסלול ה-CTA: נשמר בין לחיצת הקישור לבין onCloseAutoFocus (שנקרא אחרי שהתוכן הוסר).
  // נשמר ב-ref של הרכיב כדי שלא יגרום לרינדור מחדש.
  const ctaPathRef = useRef(false);

  if (!item || !category) return null;

  function handleCtaClick(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    ctaPathRef.current = true;
    onOpenChange(false);
  }

  function handleCloseAutoFocus(event: Event) {
    if (ctaPathRef.current) {
      ctaPathRef.current = false;
      event.preventDefault();
      // אחרי שהנעילה והפוקוס של Radix שוחררו: rAF ואז setTimeout 0 (ראו תיעוד בראש הקובץ).
      window.requestAnimationFrame(() => {
        window.setTimeout(focusBookingTarget, 0);
      });
      return;
    }

    const returnTarget = returnFocusRef?.current;
    if (returnTarget && returnTarget.isConnected) {
      event.preventDefault();
      returnTarget.focus({ preventScroll: true });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir="rtl"
        lang={lang}
        aria-modal="true"
        closeLabel={copy.dialogCloseLabel}
        onCloseAutoFocus={handleCloseAutoFocus}
        overlayClassName={cn(
          "bg-ink/50",
          "motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
        )}
        className={cn(
          // מובייל: bottom sheet
          "inset-x-0 top-auto bottom-0 max-h-[85dvh] translate-y-0 rounded-t-frame rounded-b-none",
          "border-gold-antique/40 bg-porcelain text-charcoal",
          "pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]",
          "data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
          // ביטול ה-zoom של ברירת המחדל (`zoom-in-95`/`zoom-out-95`) בנייד: ה-sheet נכנס/יוצא
          // רק בהזזה אנכית. `!` מבטיח עדיפות על הכלל של ברירת המחדל (שאינו מתבטל ע"י tailwind-merge).
          "max-sm:data-[state=open]:![--tw-enter-scale:1] max-sm:data-[state=closed]:![--tw-exit-scale:1]",
          // sm ומעלה: ממורכז (האנימציה המקורית של הרכיב: fade + zoom קל; ללא הזזה אנכית)
          "sm:inset-x-4 sm:top-1/2 sm:bottom-auto sm:max-h-[90dvh] sm:-translate-y-1/2 sm:rounded-frame sm:pb-6",
          "sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=closed]:slide-out-to-bottom-0",
          "motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
        )}
      >
        <span
          aria-hidden="true"
          className="mx-auto block h-1.5 w-12 shrink-0 rounded-full bg-taupe/40 sm:hidden"
        />

        <DialogHeader>
          <p className="text-caption font-bold tracking-(--type-label-tracking) text-gold-deep">{category.title}</p>
          {item.device ? (
            <p className="text-caption font-bold tracking-(--type-label-tracking-sm) text-taupe">
              <bdi>{item.device}</bdi>
            </p>
          ) : null}
          <DialogTitle className="text-2xl leading-tight font-bold">{item.name}</DialogTitle>
        </DialogHeader>

        <DialogDescription className="text-base leading-7 text-taupe">
          {item.description}
        </DialogDescription>

        <DialogFooter>
          <a
            href={`#${BOOKING_TARGET_ID}`}
            onClick={handleCtaClick}
            className={cn(
              "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-gold px-6 py-2.5 font-semibold text-ink",
              "transition-colors hover:bg-gold-light",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark",
              "sm:w-auto",
            )}
          >
            {copy.dialogCta}
          </a>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
