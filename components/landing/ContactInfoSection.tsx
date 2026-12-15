"use client";

/**
 * סקשן "פרטי קשר" בדף הנחיתה (משימה 2.8).
 * הכתובת וקישור הניווט ב-Waze הם הפרטים האמיתיים של המרפאה.
 * שעות הפעילות הוסרו מהתצוגה לבקשת הבעלים (עד לאישור מחודש); הסקשן מציג טלפון, כתובת וקישור
 * לאינסטגרם בלבד. מספר הטלפון וכתובת האינסטגרם — לאשר מול הבעלים לפני פרודקשן.
 */

import type { SVGProps } from "react";
import { MapPin, Phone } from "lucide-react";
import { LEGAL_ADDRESS } from "@/lib/legal/facts";
import { landingAr } from "@/lib/i18n/ar/landing";
import { landingHe } from "@/lib/i18n/he/landing";
import { useDictionary } from "@/lib/i18n/use-language";

const LANDING = { ar: landingAr, he: landingHe };

/**
 * אייקון רשת חברתית (Instagram) כ-SVG מוטבע,
 * מכיוון שגרסת lucide-react בפרויקט אינה כוללת אייקוני מותג.
 */
function InstagramIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

const SOCIAL_LINKS = [
  {
    id: "instagram" as const,
    href: "https://instagram.com/majidabcenter",
    Icon: InstagramIcon,
  },
];

/**
 * משימה 2.14 — יישום כיוון העיצוב "אטלייה נואר ושמפניה" (2.11):
 * - פתיחת רצועת הסגירה הכהה (ink), המתמזגת ב-Footer (bg-ink-glow-close). קו שיער עליון
 *   מפריד מסקשן הטופס שמעליו (גם הוא ink).
 * - במקום שלושה כרטיסים זהים ("SaaS-card kit"): "כרטיס ביקור" של אטלייה — שלוש עמודות
 *   המופרדות בקווי שיער בלבד (border-t, כמו תפריט הטיפולים), כותרת h3 בסריף gold-pale
 *   עם אייקון זהב קטן בצד ההתחלה, תוכן ב-champagne-muted. מיושר ל-start כמו שאר הסקשנים.
 * - (הוסר) טבלת שעות הפעילות — ראו הערת הקובץ למעלה. הרשת היא עמודה אחת במובייל ושלוש בדסקטופ.
 * - קישורי הרשתות: 44×44px (יעד מגע), hover/focus ב-180ms ease-luxe; ink על gold 9.00:1.
 * - מאפייני data-contact* הם עוגנים יציבים לאנימציה ב-2.16 (אין אנימציה כאן).
 *
 * משימה 2.21 — קצב רצועות: הטופס שמעל הוא ink, ולכן פרטי הקשר עוברים ל-ink-raised (אין שתי
 * רצועות סמוכות באותו גוון), וה-Footer שמתחת חוזר ל-ink עם הילת הסגירה. ניגודיות על ink-raised:
 * gold-pale 15.46, champagne-muted 8.56, gold (אייקונים) 8.50, טבעת פוקוס gold-light 12.69;
 * ink על gold (hover רשתות) 9.00 — ללא שינוי.
 */
export function ContactInfoSection() {
  // משימה 25.7: התוויות מהמילון (`lib/i18n/{ar,he}/landing.ts`, namespace `contact`) לפי השפה הפעילה;
  // ה-SSR = ערבית. הטלפון, הכתובת (`LEGAL_ADDRESS`) וה-hrefs נשארים זהים בשתי השפות.
  const copy = useDictionary(LANDING).contact;
  return (
    <section
      id="contact-info"
      data-contact
      data-reveal-section
      data-band="dark"
      data-band-tone="ink-raised"
      className="w-full border-t border-hairline-dark bg-ink-raised px-gutter py-section"
      aria-labelledby="contact-info-heading"
    >
      <div className="mx-auto flex w-full max-w-landing flex-col gap-stack">
        <header data-section-heading data-reveal="heading" className="flex flex-col items-start gap-6">
          <h2
            id="contact-info-heading"
            className="measure-heading font-heading text-h2 font-medium text-gold-pale"
          >
            {copy.headingLead} <em className="italic">{copy.headingEmphasis}</em>
          </h2>
          <span aria-hidden="true" className="rule-gilded" />
        </header>

        {/* ניגודיות על ink-raised: gold-pale 15.46, champagne-muted 8.56, gold (אייקונים) 8.50 */}
        <div className="grid w-full grid-cols-1 gap-x-grid lg:grid-cols-3">
          <div
            data-contact-item
            className="flex min-w-0 flex-col gap-4 border-t border-hairline-dark py-8"
          >
            <h3 className="flex items-center gap-3 font-heading text-h3 font-bold text-gold-pale">
              <Phone aria-hidden="true" className="size-5 shrink-0 text-gold" />
              {copy.phoneHeading}
            </h3>
            <a
              href="tel:+972507880006"
              className="self-start text-body text-champagne-muted tabular-nums transition-colors duration-(--duration-quick) ease-luxe hover:text-gold-pale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
            >
              <bdi>050-788-0006</bdi>
            </a>
          </div>

          <div
            data-contact-item
            className="flex min-w-0 flex-col gap-4 border-t border-hairline-dark py-8"
          >
            <h3 className="flex items-center gap-3 font-heading text-h3 font-bold text-gold-pale">
              <MapPin aria-hidden="true" className="size-5 shrink-0 text-gold" />
              {copy.addressHeading}
            </h3>
            <p data-reveal="text" className="break-words text-body text-champagne-muted">{LEGAL_ADDRESS}</p>
            <a
              href="https://waze.com/ul/hsvbcpfw2h"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center self-start text-body text-champagne-muted underline underline-offset-4 transition-colors duration-(--duration-quick) ease-luxe hover:text-gold-pale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
            >
              {copy.wazeLinkLabel}
            </a>
          </div>

          <div
            data-contact-item
            className="flex min-w-0 flex-col gap-4 border-t border-hairline-dark py-8"
          >
            <h3 className="font-heading text-h3 font-bold text-gold-pale">
              {copy.socialHeading}
            </h3>
            <div data-social-links className="flex items-center gap-3">
              {SOCIAL_LINKS.map(({ id, href, Icon }) => (
                <a
                  key={id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={copy.social[id]}
                  title={copy.social[id]}
                  className="flex size-11 items-center justify-center rounded-full border border-hairline-dark text-gold transition-colors duration-(--duration-quick) ease-luxe hover:border-gold hover:bg-gold hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
                >
                  <Icon aria-hidden="true" className="size-5" />
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ContactInfoSection;
