"use client";

import Image from "next/image";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { useDictionary } from "@/lib/i18n/use-language";
import { STOCK_IMAGES } from "@/lib/landing/stock-images";

const LANDING = { ar: landingAr, he: landingHe };

/**
 * סקשן "אודות המרפאה" בדף הנחיתה (משימה 2.5).
 * טקסט סטטי לדוגמה בלבד (אין חיבור למסד נתונים/CMS בשלב זה) —
 * תוכן שיווקי להמחשה.
 *
 * תמונה ליד הטקסט (בקשת הבעלים — מילוי חלל ויזואלי): `STOCK_IMAGES.productSerumDropper`
 * (תמונת סטוק של מוצר, בלי אנשים). בדסקטופ (md+) שני טורים: טקסט בטור ההתחלה (ימין ב-RTL),
 * תמונה בטור הסיום (שמאל). במובייל: טקסט ואז תמונה, בערימה. לא נוסף אנימציה חדשה —
 * החשיפה דרך `data-reveal="media"` של מנוע LandingMotion הקיים (מכבד reduced-motion).
 *
 * משימה 2.14 — יישום כיוון העיצוב "אטלייה נואר ושמפניה" (2.11):
 * - מאפייני data-about* הם עוגנים יציבים לאנימציה ב-2.16.
 *
 * משימה 2.21 — קצב רצועות:
 * - רצועה בהירה (porcelain). טקסט (WCAG): כותרת/גוף charcoal 16.94.
 *   קווי שיער hairline-light.
 *
 * משימה 20.8 — הסרת רשימת הצוות:
 * - הוסרה רשימת הצוות (שמות, תפקידים ודיוקני placeholder) וכותרת המשנה "והצוות".
 * - **אילוץ יושרה (חובה):** אין להציג אנשים, שמות או תפקידים בסקשן זה עד שהבעלים
 *   תספק צוות אמיתי. הפסקה הכללית ("הצוות שלנו מלווה...") היא טקסט כללי ואינה רשימת אנשים.
 *
 * משימה 22.5 — סקשן טקסט בלבד:
 * - הוסרו האייברו "02 / אודות MAJIDA" ובלוק תמונת האווירה כולו (וכן הייבוא של SECTION_IMAGES).
 * - הגריד הפך לעמודה אחת (טקסט בלבד, measure-prose, מיושר start לפי כיוון המסמך RTL).
 */
export function AboutSection() {
  // משימה 25.6: הטקסטים מהמילון (`lib/i18n/{ar,he}/landing.ts`) לפי השפה הפעילה; ה-SSR = ערבית.
  const copy = useDictionary(LANDING).about;
  return (
    <section
      id="about"
      data-about
      data-reveal-section
      data-band="light"
      data-band-tone="porcelain"
      className="w-full bg-porcelain px-gutter py-section"
      aria-labelledby="about-heading"
    >
      <div className="mx-auto grid w-full max-w-landing grid-cols-1 items-center gap-grid md:grid-cols-2">
        <div data-about-copy className="flex min-w-0 flex-col items-start gap-6">
          <header data-section-heading data-reveal="heading" className="flex flex-col items-start gap-6">
            <h2
              id="about-heading"
              className="measure-heading font-heading text-h2 font-medium text-charcoal"
            >
              {copy.headingLead} <em className="italic">{copy.headingEmphasis}</em>
            </h2>
            <span aria-hidden="true" className="rule-gilded" />
          </header>
          {/* charcoal על porcelain: 16.94:1 */}
          <p data-reveal="text" className="measure-prose text-lead text-charcoal">
            {copy.body}
          </p>
        </div>

        <div
          data-landing-image="about"
          data-reveal="media"
          className="frame-zoom frame-hairline-light relative aspect-landscape w-full min-w-0 overflow-hidden rounded-frame bg-sand"
        >
          <div data-landing-parallax className="absolute inset-0">
            <Image
              src={STOCK_IMAGES.productSerumDropper.src}
              alt={copy.imageAlt}
              fill
              loading="lazy"
              sizes="(min-width: 1152px) 560px, (min-width: 768px) 45vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export default AboutSection;
