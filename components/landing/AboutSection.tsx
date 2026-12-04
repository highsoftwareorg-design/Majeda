import Image from "next/image";
import { SECTION_IMAGES } from "@/lib/landing/section-images";

/**
 * סקשן "אודות המרפאה" בדף הנחיתה (משימה 2.5).
 * טקסט סטטי לדוגמה בלבד (אין חיבור למסד נתונים/CMS בשלב זה) —
 * תוכן שיווקי להמחשה.
 *
 * משימה 2.14 — יישום כיוון העיצוב "אטלייה נואר ושמפניה" (2.11):
 * - מאפייני data-about* הם עוגנים יציבים לאנימציה ב-2.16.
 *
 * משימה 2.21 — קצב רצועות + תמונת אווירה:
 * - רצועה בהירה (porcelain). טקסט (WCAG): כותרת/גוף charcoal 16.94.
 *   קווי שיער hairline-light.
 * - תמונת אווירה של חדר הטיפולים (SECTION_IMAGES.about, ללא פנים) במסגרת **מלבנית**
 *   (rounded-frame, 4:5) — תמונה יחידה בסקשן.
 * - [data-landing-image] הוא מכל overflow:hidden — עוגן ל-parallax/clip של 2.22.
 *
 * משימה 20.8 — הסרת רשימת הצוות:
 * - הוסרה רשימת הצוות (שמות, תפקידים ודיוקני placeholder) וכותרת המשנה "והצוות".
 * - **אילוץ יושרה (חובה):** אין להציג אנשים, שמות או תפקידים בסקשן זה עד שהבעלים
 *   תספק צוות אמיתי. הפסקה הכללית ("הצוות שלנו מלווה...") היא טקסט כללי ואינה רשימת אנשים.
 * - הגריד הוא שורה אחת: העתק בעמודה 1 ותמונה בעמודה 2 (ללא שורה שנייה), כך שאין רווח ריק.
 */
export function AboutSection() {
  return (
    <section
      id="about"
      data-about
      data-band="light"
      data-band-tone="porcelain"
      className="w-full bg-porcelain px-gutter py-section"
      aria-labelledby="about-heading"
    >
      <div className="mx-auto grid w-full max-w-landing grid-cols-1 gap-stack lg:grid-cols-[7fr_5fr] lg:items-center lg:gap-x-grid">
        <div data-about-copy className="flex min-w-0 flex-col items-start gap-6 lg:col-start-1 lg:row-start-1">
          <header data-section-heading className="flex flex-col items-start gap-6">
            <p className="font-body text-xs font-semibold uppercase tracking-widest text-gold-deep">
              02 / אודות MAJIDA
            </p>
            <h2
              id="about-heading"
              className="measure-heading font-heading text-h2 font-medium text-charcoal"
            >
              אודות <em className="italic">המרפאה</em>
            </h2>
            <span aria-hidden="true" className="rule-gilded" />
          </header>
          {/* charcoal על porcelain: 16.94:1 */}
          <p className="measure-prose text-lead text-charcoal">
            מג&apos;ידה Beauté Center היא מרפאת יופי וטיפוח בוטיקית, המשלבת מקצועיות,
            טכנולוגיה מתקדמת ויחס אישי חם. הצוות שלנו מלווה כל לקוחה לאורך המסע שלה —
            מהייעוץ הראשוני ועד לתוצאות הרצויות — תוך שמירה על סטנדרטים גבוהים של
            בטיחות, היגיינה ושירות.
          </p>
        </div>

        {/* תמונת האווירה — בעמודה 2 (שמאל ב-RTL) באותה שורה כמו הטקסט; lazy */}
        <div
          data-landing-image="about"
          className="frame-zoom frame-hairline-light relative aspect-portrait w-full overflow-hidden rounded-frame bg-sand sm:max-w-md lg:col-start-2 lg:row-start-1 lg:max-w-none"
        >
          {/* 2.22: שכבת parallax פנימית — frame-zoom ממשיך לפעול על ה-img עצמו (אין התנגשות transform) */}
          <div data-landing-parallax className="absolute inset-0">
            <Image
              src={SECTION_IMAGES.about.src}
              alt={SECTION_IMAGES.about.alt}
              fill
              sizes="(min-width: 1280px) 460px, (min-width: 1024px) 40vw, (min-width: 640px) 448px, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export default AboutSection;
