import type { Metadata } from "next";

import { TermsContent } from "@/components/legal/TermsContent";
import { getPageMeta } from "@/lib/i18n/metadata";

/**
 * תקנון ותנאי שימוש — עמוד דו-לשוני (משימה 25.15).
 *
 * משימה 22.16 — קיצור לעיקר: נוסח כללי בלבד; פרטי העסק, כתובת, ערכי הביטול, עיר השיפוט,
 * תאריך התוקף ופרטי הקשר מגיעים מ-`lib/legal/facts.ts` בלבד (ללא `ToFill` ובלי ערכים
 * שלא נמסרו). לא מופיעים: מחירון, מע״מ, אמצעי תשלום ודוא״ל. הנוסח אינו ייעוץ משפטי —
 * לפני פרסום בפרודקשן נדרשת סקירה ואישור של עו״ד והבעלים (ניסוח דמי הביטול לאישור הבעלים).
 *
 * העמוד סטטי: אין `cookies()`/`headers()`. הגוף מתורגם ב-`TermsContent` (Client, `useDictionary`);
 * הנוסח העברי ב-`lib/i18n/he/legal-terms.ts` והערבי ב-`lib/i18n/ar/legal-terms.ts`.
 * המטא-דאטה סטטית בערבית; `title.absolute` מונע כפילות שם המותג עם תבנית ה-layout.
 */

const meta = getPageMeta("terms", "ar");

export const metadata: Metadata = {
  title: { absolute: meta.title },
  description: meta.description,
  openGraph: {
    title: meta.openGraph.title,
    description: meta.openGraph.description,
    locale: meta.openGraph.locale,
  },
};

export default function TermsOfUsePage() {
  return <TermsContent />;
}
