import type { Metadata } from "next";

import { AccessibilityPolicyContent } from "@/components/legal/AccessibilityPolicyContent";
import { getPageMeta } from "@/lib/i18n/metadata";

/**
 * הצהרת נגישות — עמוד דו-לשוני (משימה 25.14).
 *
 * משימה 2.18 — תבנית בלבד: ההצהרה מתארת רק את מה שבוצע בפועל בפרויקט, מציינת את התקן כ*יעד*
 * (לא כעמידה מאושרת), ומסמנת בבירור שההצהרה טעונה סקירה של יועץ/ת נגישות מורשה/ית לפני פרסום.
 * משימה 22.14 — ערכי הקשר, הנגישות הפיזית והתאריך מגיעים מ-`lib/legal/facts.ts` בלבד.
 *
 * העמוד סטטי: אין `cookies()`/`headers()`. הגוף מתורגם ב-`AccessibilityPolicyContent` (Client, `useDictionary`);
 * הנוסח העברי ב-`lib/i18n/he/legal-accessibility.ts` והערבי ב-`lib/i18n/ar/legal-accessibility.ts`.
 * המטא-דאטה סטטית בערבית; `title.absolute` מונע כפילות שם המותג עם תבנית ה-layout.
 */

const meta = getPageMeta("accessibility", "ar");

export const metadata: Metadata = {
  title: { absolute: meta.title },
  description: meta.description,
  openGraph: {
    title: meta.openGraph.title,
    description: meta.openGraph.description,
    locale: meta.openGraph.locale,
  },
};

export default function AccessibilityStatementPage() {
  return <AccessibilityPolicyContent />;
}
