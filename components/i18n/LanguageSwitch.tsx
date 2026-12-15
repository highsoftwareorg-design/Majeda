"use client";

/**
 * משימה 25.5 — מתג שפה נגיש לדפי הציבור (ערבית / עברית).
 *
 * - קבוצת כפתורים `role="group"` עם `aria-label` מהמילון (`common.languageSwitch.groupLabel`),
 *   בשפה הפעילה.
 * - שני כפתורים עם שם השפה בשפה עצמה (`lang` משלהם). הכפתור של השפה הפעילה מסומן
 *   `aria-pressed="true"`, והשני `aria-pressed="false"`.
 * - ללא ניווט: הכפתור קורא ל-`setLanguage` (כותב עוגייה ומעדכן `<html>`), כך שמיקום הגלילה נשמר.
 * - יעד מגע ≥44px (min-h-11 / min-w-11), פוקוס נראה בטוקני הזהב כמו שאר הדף.
 */

import { ar } from "@/lib/i18n/ar";
import { he } from "@/lib/i18n/he";
import { setLanguage } from "@/lib/i18n/language-store";
import { useDictionary, useLanguage } from "@/lib/i18n/use-language";
import type { Lang } from "@/lib/i18n/types";

const DICTIONARIES: Record<Lang, typeof he> = { ar, he };

const OPTIONS: { lang: Lang; key: "arabic" | "hebrew" }[] = [
  { lang: "ar", key: "arabic" },
  { lang: "he", key: "hebrew" },
];

const BUTTON_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3 text-caption font-medium transition-colors duration-(--duration-quick) ease-luxe focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light";

export function LanguageSwitch({ className }: { className?: string }) {
  const current = useLanguage();
  const dict = useDictionary(DICTIONARIES).common.languageSwitch;

  return (
    <div
      role="group"
      aria-label={dict.groupLabel}
      data-language-switch
      className={`inline-flex items-center gap-1 ${className ?? ""}`.trim()}
    >
      {OPTIONS.map(({ lang, key }) => {
        const active = current === lang;
        return (
          <button
            key={lang}
            type="button"
            lang={lang}
            aria-pressed={active}
            onClick={() => setLanguage(lang)}
            data-lang-option={lang}
            className={`${BUTTON_BASE} ${
              active
                ? "border-gold bg-gold text-ink"
                : "border-hairline-dark text-champagne-muted hover:text-gold-pale"
            }`}
          >
            {dict[key]}
          </button>
        );
      })}
    </div>
  );
}

export default LanguageSwitch;
