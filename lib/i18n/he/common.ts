/**
 * משימה 25.2 — מילון משותף בעברית (namespace `common`).
 * הטקסטים לקוחים מהנוסח הקיים בדפי הציבור (Footer, WhatsApp צף, עמודים משפטיים),
 * כך שהגרסה העברית נשארת זהה למה שמוצג היום.
 *
 * הטיפוס `CommonDict` מבטיח ב-tsc שאין מפתח חסר או עודף מול `ar/common.ts`.
 */

import type { CommonDict } from "../types";

export const commonHe: CommonDict = {
  languageSwitch: {
    groupLabel: "בחירת שפה",
    arabic: "العربية",
    hebrew: "עברית",
  },
  backToHome: "חזרה לעמוד הבית",
  draft: "טיוטה",
  // משימה 25.12 — הנוסח הקיים של הערות הטיוטה בעמודים המשפטיים (מילה במילה).
  legalDraft: {
    privacy: {
      ariaLabel: "סטטוס המדיניות",
      text: "מדיניות זו אינה מהווה ייעוץ משפטי. לפני פרסום רשמי נדרשת סקירה ואישור של עורך/ת דין.",
    },
    accessibility: {
      ariaLabel: "סטטוס ההצהרה",
      text: "הצהרה זו היא תבנית ראשונית. היא טעונה סקירה ואישור של יועץ/ת נגישות מורשה/ית לפני פרסום רשמי.",
    },
    terms: {
      ariaLabel: "סטטוס התקנון",
      text: "תקנון זה אינו מהווה ייעוץ משפטי. הוא טעון סקירה ואישור של עורך/ת דין ושל הבעלים לפני פרסום רשמי ולפני שניתן להסתמך עליו.",
    },
  },
  footer: {
    legalNavLabel: "קישורים משפטיים",
    privacy: "מדיניות פרטיות",
    accessibility: "הצהרת נגישות",
    terms: "תקנון",
    allRightsReserved: "כל הזכויות שמורות",
  },
  whatsappFloatLabel: "צור קשר בוואטסאפ",
  logoAlt: "לוגו MAJIDA Beauté Center",
  // משימה 25.3 — הטקסטים זהים למטא-דאטה הקיים של העמודים (layout/page.tsx/privacy/accessibility/terms).
  meta: {
    home: {
      title: "MAJIDA Beauté Center | יופי נצחי, בנגיעה אישית",
      description:
        "MAJIDA Beauté Center — מרפאת יופי וטיפולים אסתטיים. יופי נצחי, בנגיעה אישית. גלו את הטיפולים שלנו וקבעו תור עוד היום.",
      ogLocale: "he_IL",
    },
    privacy: {
      title: "מדיניות פרטיות | MAJIDA Beauté Center",
      description:
        "מדיניות הפרטיות של MAJIDA Beauté Center: איזה מידע נאסף, למה הוא משמש, עם מי הוא משותף וכיצד לממש את זכויותיכם.",
      ogLocale: "he_IL",
    },
    accessibility: {
      title: "הצהרת נגישות | MAJIDA Beauté Center",
      description:
        "הצהרת הנגישות של אתר MAJIDA Beauté Center: התאמות שבוצעו, מגבלות ידועות ודרכי פנייה.",
      ogLocale: "he_IL",
    },
    terms: {
      title: "תקנון ותנאי שימוש | MAJIDA Beauté Center",
      description:
        "תקנון ותנאי השימוש באתר MAJIDA Beauté Center: השירותים, תורים וביטולים, פרטיות, אחריות ודין.",
      ogLocale: "he_IL",
    },
  },
};
