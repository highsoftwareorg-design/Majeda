"use client";

/**
 * שלד טעינה לטופס השארת הפרטים (משימה 25.11), מוצג בזמן ש-ContactFormSectionContainer
 * שולף את רשימת הטיפולים מה-DB (נדרש כדי לאפשר Prerendering סטטי של העמוד).
 *
 * Client: הטקסט מגיע מ-`landing.contactFormLoading` לפי השפה הפעילה. ה-`dir`/`lang` נשמרים
 * ע"י `PublicI18nShell` שעוטף את העמוד, ולכן אין כאן `dir` קשיח.
 */

import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { useDictionary } from "@/lib/i18n/use-language";

const LANDING = { ar: landingAr, he: landingHe };

export function ContactFormSectionFallback() {
  const landing = useDictionary(LANDING);
  return (
    <section
      className="flex w-full flex-col items-center justify-center gap-4 bg-ink px-gutter py-section text-champagne"
      aria-busy="true"
      aria-live="polite"
    >
      <p className="text-lead text-champagne-muted">{landing.contactFormLoading}</p>
    </section>
  );
}
