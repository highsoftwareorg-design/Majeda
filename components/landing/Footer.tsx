"use client";

/**
 * Footer של דף הנחיתה (משימה 2.8).
 * קישורים משפטיים: /privacy (מדיניות פרטיות), /accessibility (הצהרת נגישות, 2.18) ו-/terms (תקנון ותנאי שימוש) — כולם קיימים.
 *
 * משימה 25.6 — Client: כל הטקסטים (תוויות הקישורים, `aria-label` של ה-nav, זכויות היוצרים) מגיעים
 * מ-`common` (`lib/i18n/{ar,he}/common.ts`) לפי השפה הפעילה. כתובות ה-href ללא שינוי.
 */

import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { commonAr } from "@/lib/i18n/ar/common";
import { commonHe } from "@/lib/i18n/he/common";
import { useDictionary } from "@/lib/i18n/use-language";

const COMMON = { ar: commonAr, he: commonHe };

const LEGAL_LINKS = [
  { href: "/privacy", labelKey: "privacy" },
  { href: "/accessibility", labelKey: "accessibility" },
  { href: "/terms", labelKey: "terms" },
] as const;

/**
 * שנה קבועה (לא `new Date()`) כדי לשמור על יכולת Prerendering סטטי של העמוד
 * (Next.js Cache Components חוסם ערכים לא-יציבים כמו הזמן הנוכחי בזמן build).
 * יש לעדכן ידנית מדי שנה, או להחליף בעתיד ל-`"use cache"`/רינדור בצד לקוח.
 */
const CURRENT_YEAR = 2026;

/**
 * משימה 2.14 — יישום כיוון העיצוב "אטלייה נואר ושמפניה" (2.11):
 * - סגירת הדף כתמונת-מראה של ה-Hero: רקע bg-ink-glow-close (אור זהוב עולה מהתחתית),
 *   כך שהדף נפתח ונסגר באותו אור. זה ה"רגע" היחיד של ה-Footer — שאר הרכיב שקט.
 * - קומפוזיציה ממורכזת בכוונה (חותם/סיגנט), בניגוד לסקשנים המיושרים ל-start:
 *   סמל הלוגו → קו מוזהב → קישורים משפטיים → זכויות יוצרים.
 * - קישורים: יעד מגע ≥44px (min-h-11), champagne-muted → gold-pale ב-hover.
 * - "© שנה MAJIDA Beauté Center" עטוף ב-<bdi> כדי שהרצף הלטיני לא יתערבב עם הנקודה והעברית.
 * - ניגודיות בשיא ההילה (המקרה הגרוע): champagne-muted 7.69, gold-pale 13.89, gold-light 11.41.
 * - data-footer הוא עוגן יציב ל-2.16 (אין אנימציה כאן).
 * - ריפוד block-end מוגדל מתחת ל-sm (6rem + safe-area): כפתור ה-WhatsApp הצף (56px + היסט 20px)
 *   לא יסתיר את שורת זכויות היוצרים בגלילה מלאה (ui-ux-pro-max: fixed-element-offset, safe-area-awareness).
 *   מ-sm ומעלה — pbe-section-tight כמו קודם.
 */
export function Footer() {
  const footer = useDictionary(COMMON).footer;
  return (
    <footer
      data-footer
      data-band="dark"
      data-band-tone="ink"
      className="w-full border-t border-hairline-dark bg-ink-glow-close px-gutter pt-section-tight pbe-[calc(6rem+env(safe-area-inset-bottom,0px))] sm:pbe-section-tight"
    >
      <div className="mx-auto flex w-full max-w-landing flex-col items-center gap-8 text-center">
        <div className="flex flex-col items-center gap-4">
          <Logo variant="transparent" asIcon size={128} />
          <span aria-hidden="true" className="rule-gilded" />
        </div>

        <nav aria-label={footer.legalNavLabel}>
          <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-body text-champagne-muted">
            {LEGAL_LINKS.map((link, index) => (
              <li key={link.href} className="flex items-center gap-x-4">
                <Link
                  href={link.href}
                  className="inline-flex min-h-11 items-center px-1 transition-colors duration-(--duration-quick) ease-luxe hover:text-gold-pale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
                >
                  {footer[link.labelKey]}
                </Link>
                {index < LEGAL_LINKS.length - 1 && (
                  <span aria-hidden="true" className="text-gold">
                    ✳
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>

        {/* משימה 25.5: מתג שפה ליד הקישורים המשפטיים */}
        <LanguageSwitch />

        <p className="text-caption text-champagne-muted">
          <bdi>© {CURRENT_YEAR} MAJIDA Beauté Center</bdi>. {footer.allRightsReserved}.
        </p>
      </div>
    </footer>
  );
}

export default Footer;
