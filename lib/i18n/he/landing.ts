/**
 * משימה 25.6 — namespace `landing` בעברית (חלק Hero/About).
 * הטקסטים זהים מילה במילה למה שהיה מקודד בקומפוננטות ובקבצי התוכן לפני ה-i18n
 * (`lib/landing/hero-content.ts`, `lib/landing/stock-images.ts`, `AboutSection.tsx`).
 *
 * הטיפוס `LandingDict` מבטיח ב-tsc שאין מפתח חסר או עודף מול `ar/landing.ts`.
 */

import type { LandingDict } from "../types";

export const landingHe: LandingDict = {
  hero: {
    title: "הרגע השקט שלך מתחיל כאן",
    promise: "יופי נצחי, בנגיעה אישית",
    ctaLabel: "לקביעת תור",
    imageAlt:
      "קוסמטיקאית בחלוק לבן מעבירה טיפול פנים במכשיר ללקוחה השרועה על מיטת טיפול בקליניקת יופי — תמונת אווירה",
  },
  about: {
    headingLead: "אודות",
    headingEmphasis: "המרפאה",
    body: "מג'ידה Beauté Center היא מרפאת יופי וטיפוח בוטיקית, המשלבת מקצועיות, טכנולוגיה מתקדמת ויחס אישי חם. הצוות שלנו מלווה כל לקוחה לאורך המסע שלה — מהייעוץ הראשוני ועד לתוצאות הרצויות — תוך שמירה על סטנדרטים גבוהים של בטיחות, היגיינה ושירות.",
    imageAlt: "בקבוקון סרום מזכוכית חלבית עם פקק טפטפת ותווית בגוון זהב, על משטח בהיר",
  },
  contact: {
    headingLead: "פרטי",
    headingEmphasis: "קשר",
    phoneHeading: "טלפון",
    addressHeading: "כתובת",
    wazeLinkLabel: "ניווט ב-Waze",
    socialHeading: "עקבו אחרינו",
    social: {
      instagram: "אינסטגרם",
    },
  },
  treatments: {
    headingLead: "הטיפולים",
    headingEmphasis: "שלנו",
    intro:
      "בחרו תחום כדי לגלות את הטיפולים והמכשירים שלנו, ולחצו על כרטיס לפרטים נוספים. לקביעת תור או להתאמה אישית, נשמח שתפנו אלינו.",
    tabsLabel: "קטגוריות טיפולים",
    cardLink: "לפרטים",
    dialogCloseLabel: "סגירה",
    dialogCta: "לקביעת תור",
    imageAlt: "שלושה מרקמי טיפוח — ג'ל זהוב, קרם לבן ושמן שקוף — מונחים זה לצד זה על רקע בז' בהיר בתצלום-על",
  },
  contactFormLoading: "טוען טופס יצירת קשר...",
};
