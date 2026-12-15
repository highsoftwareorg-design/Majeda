import type { Metadata } from "next";

import { PrivacyPolicyContent } from "@/components/legal/PrivacyPolicyContent";
import { getPageMeta } from "@/lib/i18n/metadata";

/**
 * מדיניות פרטיות — עמוד דו-לשוני (משימה 25.13).
 *
 * כל הערכים המשפטיים מגיעים מ-`lib/legal/facts.ts` בלבד (דרך מצייני מקום במילון); הנוסח העברי
 * ב-`lib/i18n/he/legal-privacy.ts` והערבי ב-`lib/i18n/ar/legal-privacy.ts`.
 * העמוד סטטי: אין `cookies()`/`headers()`. הגוף מתורגם ב-`PrivacyPolicyContent` (Client, `useDictionary`).
 * המטא-דאטה סטטית בערבית; `title.absolute` מונע כפילות שם המותג עם תבנית ה-layout.
 */

const meta = getPageMeta("privacy", "ar");

export const metadata: Metadata = {
  title: { absolute: meta.title },
  description: meta.description,
  openGraph: {
    title: meta.openGraph.title,
    description: meta.openGraph.description,
    locale: meta.openGraph.locale,
  },
};

export default function PrivacyPolicyPage() {
  return <PrivacyPolicyContent />;
}
