/**
 * משימה 25.1 — טיפוסי ליבת ה-i18n (ללא React, ללא UI).
 *
 * שתי השפות הנתמכות בדפי הציבור: ערבית (ברירת מחדל) ועברית. ממשק הניהול נשאר
 * עברית בלבד ואינו משתמש במנגנון הזה.
 */

export const LANGS = ["ar", "he"] as const;

export type Lang = (typeof LANGS)[number];

/** ברירת המחדל לאורחים בלי עוגיית שפה (וכן ל-crawlers ול-HTML הסטטי). */
export const DEFAULT_LANG: Lang = "ar";

/** שם עוגיית העדפת השפה (עוגיה פונקציונלית; ראו החלטה 5 ב-PLAN §25). */
export const LANG_COOKIE = "majida_lang";

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

/**
 * הנתיבים הציבוריים שבהם מופעל מעבר השפה. מתאימה מדויקת בלבד (לא קידומת):
 * `/privacy/x` אינו נתיב ציבורי במשמעות הזו.
 */
export const PUBLIC_I18N_PATHS = ["/", "/privacy", "/accessibility", "/terms"] as const;

/** מפתחות העמודים הציבוריים (למטא-דאטה לפי שפה, ראו `lib/i18n/metadata.ts`). */
export const PUBLIC_PAGE_KEYS = ["home", "privacy", "accessibility", "terms"] as const;

export type PublicPageKey = (typeof PUBLIC_PAGE_KEYS)[number];

export function isPublicI18nPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  // מסירים query/hash (אם הועברו בטעות) ואת הלוכסן המסיים (חוץ מהשורש).
  const clean = pathname.split(/[?#]/)[0] || "/";
  const normalized = clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean;
  return (PUBLIC_I18N_PATHS as readonly string[]).includes(normalized);
}

/**
 * מאפייני `lang`/`dir` לשורש התוכן. שתי השפות הן RTL, לכן `dir` תמיד `rtl`;
 * ה-`dir` נשאר פרמטר מפורש כדי שהרכיבים לא יניחו זאת.
 */
export function langAttrs(lang: Lang): { lang: Lang; dir: "rtl" } {
  return { lang, dir: "rtl" };
}

/* ------------------------------------------------------------------------ */
/* מילונים (משימה 25.2)                                                      */
/*                                                                          */
/* כל namespace הוא ממשק מפורש. `lib/i18n/{ar,he}/<ns>.ts` מייצאים אובייקט    */
/* מסוג הממשק, כך ש-tsc נכשל על מפתח חסר או עודף. `lib/i18n/{ar,he}.ts`       */
/* מאגדים את ה-namespaces תחת `Dictionary` (גם כן מוגדר לשתי השפות).          */
/* בדיקת זהות המפתחות בין השפות: `lib/i18n/__tests__/dictionary-parity.test.ts`. */
/* ------------------------------------------------------------------------ */

/** מילון משותף לכל דפי הציבור: מעבר שפה, קישורי Footer, תוויות כלליות. */
export interface CommonDict {
  languageSwitch: {
    /** `aria-label` של קבוצת כפתורי השפה. */
    groupLabel: string;
    /** שם השפה הערבית בשפה עצמה ("العربية"). */
    arabic: string;
    /** שם השפה העברית בשפה עצמה ("עברית"). */
    hebrew: string;
  };
  /** קישור חזרה מעמודים משפטיים לעמוד הנחיתה. */
  backToHome: string;
  /** תווית "טיוטה" (הערת סטטוס משפטית). */
  draft: string;
  /** משימה 25.12 — הערת הטיוטה של כל עמוד משפטי (`aria-label` של ה-aside ונוסח ההערה). */
  legalDraft: Record<LegalPageKey, LegalDraftNotice>;
  footer: {
    /** `aria-label` של ה-nav של הקישורים המשפטיים ב-Footer. */
    legalNavLabel: string;
    privacy: string;
    accessibility: string;
    terms: string;
    /** הטקסט שאחרי שם העסק וההשנה ("כל הזכויות שמורות"). */
    allRightsReserved: string;
  };
  /** `aria-label` ו-`title` של כפתור ה-WhatsApp הצף. */
  whatsappFloatLabel: string;
  /** `alt` של קובץ הלוגו (משימה 25.11: מטא-דאטה/OG של דף הנחיתה). */
  logoAlt: string;
  /** מטא-דאטה לכל עמוד ציבורי (משימה 25.3): כותרת מלאה, תיאור, ו-`og:locale`. */
  meta: Record<PublicPageKey, PageMetaEntry>;
}

/** מטא-דאטה של עמוד ציבורי אחד בשפה אחת. */
export interface PageMetaEntry {
  /** כותרת מלאה של הדף (כולל שם המותג), כפי שמוצגת ב-`document.title`. */
  title: string;
  description: string;
  /** ערך `og:locale` (למשל `he_IL`). */
  ogLocale: string;
}

/**
 * מפתחות העמודים המשפטיים (משימה 25.12). זהים ל-`PUBLIC_PAGE_KEYS` בלי `home`.
 * מכסים את `LegalPageShell` ואת namespaces `privacy` / `terms` / `accessibility` (25.13-25.15).
 */
export const LEGAL_PAGE_KEYS = ["privacy", "accessibility", "terms"] as const;

export type LegalPageKey = (typeof LEGAL_PAGE_KEYS)[number];

/** הערת טיוטה של עמוד משפטי אחד בשפה אחת. הכותרת "טיוטה" היא `common.draft`. */
export interface LegalDraftNotice {
  /** `aria-label` של ה-aside (סטטוס המדיניות / התקנון / ההצהרה). */
  ariaLabel: string;
  /** נוסח ההערה שאחרי "טיוטה:". */
  text: string;
}

/**
 * מבנה משותף לשלושת העמודים המשפטיים (משימה 25.12 — scaffolding בלבד). ה-namespace עצמו
 * (`privacy` / `terms` / `accessibility`) נוסף ל-`Dictionary` במשימות 25.13-25.15 יחד עם `ar` ו-`he`.
 */
export interface LegalPageDict {
  /** כותרת ה-h1 של העמוד. */
  title: string;
  /** פתיח העמוד (מתחת לקו המוזהב). */
  intro: string;
}

/**
 * סקשן בגוף עמוד משפטי (משימה 25.13). מצייני מקום `{{slot}}` מרונדרים ע"י `renderLegalRich`.
 * `items` = רשימת נקודות; `afterItems` = פסקה שמופיעה אחרי הרשימה (או אחרי `body` אם אין רשימה).
 */
export interface LegalSectionDict {
  title: string;
  body?: string;
  items?: string[];
  afterItems?: string;
}

/**
 * namespace `privacy` (משימה 25.13). מזהי הסקשנים (`sections.*`) הם גם `id` של ה-`aria-labelledby`.
 * כל מצייני העובדות (`{{businessName}}` וכו') והמותג (`{{brand}}`), קישור התקנון (`{{termsLink}}`)
 * וקישור העוגייה (`{{langCookie}}`) מסופקים ע"י הרכיב `PrivacyPolicyContent`, לא מהמילון.
 */
export interface PrivacyDict extends LegalPageDict {
  /** טקסט הקישור לתקנון (סעיף 9). */
  termsLinkLabel: string;
  sections: {
    controller: LegalSectionDict;
    data: LegalSectionDict;
    purpose: LegalSectionDict;
    sharing: LegalSectionDict;
    security: LegalSectionDict;
    rights: LegalSectionDict;
    marketing: LegalSectionDict;
    cookies: LegalSectionDict;
    updates: LegalSectionDict;
  };
}

/**
 * namespace `accessibility` (משימה 25.14) — גוף הצהרת הנגישות (`/accessibility`).
 * מזהי הסקשנים (`sections.*`) הם גם `id` של ה-`aria-labelledby`. מצייני מקום: `{{brand}}`,
 * `{{wcag21}}` (מסופקים ע"י הרכיב), `{{physicalAccess}}`/`{{effectiveDate}}` (עובדות מ-`facts.ts`).
 * סקשן `contact`: `body` = הפתיח; פרטי הרכזת/טלפון/כתובת מוצגים ע"י הרכיב עם `contactLabels`.
 */
export interface AccessibilityDict extends LegalPageDict {
  sections: {
    standard: LegalSectionDict;
    adjustments: LegalSectionDict;
    limitations: LegalSectionDict;
    physical: LegalSectionDict;
    contact: LegalSectionDict;
    updated: LegalSectionDict;
  };
  /** תוויות רשימת פרטי הקשר בסקשן הפנייה (`dl`). */
  contactLabels: {
    coordinator: string;
    phone: string;
    address: string;
  };
}

/**
 * namespace `terms` (משימה 25.15) — גוף התקנון (`/terms`). מזהי הסקשנים (`sections.*`) הם גם `id` של ה-`aria-labelledby`.
 * מצייני מקום: `{{brand}}`, `{{privacyLink}}`, `{{accessibilityLink}}` (מסופקים ע"י הרכיב `TermsContent`),
 * ושאר העובדות (`{{businessName}}`, `{{cancellationFee}}`, `{{jurisdictionCity}}` וכו') מ-`facts.ts` דרך `legalFactSlots`.
 * סקשן `contact`: ללא גוף; פרטי הקשר מוצגים ע"י הרכיב עם `contactLabels`.
 */
export interface TermsDict extends LegalPageDict {
  /** טקסט הקישור למדיניות הפרטיות (סעיף 4). */
  privacyLinkLabel: string;
  /** טקסט הקישור להצהרת הנגישות (סעיף 7). */
  accessibilityLinkLabel: string;
  sections: {
    general: LegalSectionDict;
    services: LegalSectionDict;
    appointments: LegalSectionDict;
    privacy: LegalSectionDict;
    ip: LegalSectionDict;
    liability: LegalSectionDict;
    accessibility: LegalSectionDict;
    law: LegalSectionDict;
    changes: LegalSectionDict;
    contact: LegalSectionDict;
  };
  /** תוויות רשימת פרטי הקשר בסקשן יצירת הקשר (`dl`). */
  contactLabels: {
    contactPerson: string;
    phone: string;
    address: string;
  };
}

/**
 * namespace `landing` (משימה 25.6 — חלק Hero/About; 25.7/25.8/25.10 מוסיפים בהמשך).
 * `he` = הנוסח העברי הקיים מילה במילה; `ar` = תרגום מקצועי.
 */
export interface LandingDict {
  hero: {
    /** ה-h1 היחיד בדף. המילה האחרונה מודגשת (em) בעמוד. */
    title: string;
    /** משפט ההבטחה של המותג. */
    promise: string;
    /** טקסט כפתור ה-CTA (קישור לעוגן `#booking`). */
    ctaLabel: string;
    /** `alt` של תמונת הרקע (תמונת האווירה). */
    imageAlt: string;
  };
  about: {
    /** חלק הכותרת לפני המילה המודגשת ("אודות" / "عن"). */
    headingLead: string;
    /** המילה המודגשת בכותרת ("המרפאה" / "العيادة"). */
    headingEmphasis: string;
    /** פסקת הטקסט של הסקשן. */
    body: string;
    /** `alt` של תמונת המוצר לצד הטקסט. */
    imageAlt: string;
  };
  /**
   * משימה 25.7 — סקשן פרטי הקשר (`ContactInfoSection`). הטלפון, הכתובת (`LEGAL_ADDRESS`)
   * וקישור ה-Waze נשארים ללא שינוי בשתי השפות; כאן רק התוויות והכותרות.
   */
  contact: {
    /** חלק הכותרת לפני המילה המודגשת ("פרטי" / "معلومات"). */
    headingLead: string;
    /** המילה המודגשת בכותרת ("קשר" / "التواصل"). */
    headingEmphasis: string;
    /** כותרת משנה: טלפון. */
    phoneHeading: string;
    /** כותרת משנה: כתובת. */
    addressHeading: string;
    /** טקסט קישור הניווט ב-Waze. */
    wazeLinkLabel: string;
    /** כותרת משנה: רשתות חברתיות. */
    socialHeading: string;
    /** `aria-label` ו-`title` של קישורי הרשתות, לפי מזהה הרשת. */
    social: {
      instagram: string;
    };
  };
  /**
   * משימה 25.8 — סקשן "הטיפולים שלנו". שמות הטיפולים (`name`) והמכשירים (`device`) אינם
   * כאן ואינם מתורגמים לעולם; המילון מכיל רק את הכותרות והטקסטים הסובבים.
   */
  treatments: {
    /** חלק הכותרת לפני המילה המודגשת ("הטיפולים" / "العلاجات"). */
    headingLead: string;
    /** המילה המודגשת בכותרת ("שלנו" / "لدينا"). */
    headingEmphasis: string;
    /** פסקת הפתיח מעל הלשוניות. */
    intro: string;
    /** `aria-label` של שורת הלשוניות (קטגוריות). */
    tabsLabel: string;
    /** טקסט הקישור בתחתית כל כרטיס. */
    cardLink: string;
    /** `aria-label` וטקסט הסר-חזותית של כפתור הסגירה בדיאלוג. */
    dialogCloseLabel: string;
    /** טקסט כפתור ה-CTA בדיאלוג (קישור לעוגן `#booking`). */
    dialogCta: string;
    /** `alt` של תמונת האווירה של הסקשן. */
    imageAlt: string;
  };
  /** משימה 25.11 — שלד הטעינה של טופס יצירת הקשר (`ContactFormSectionFallback`) בזמן שליפת הנתונים. */
  contactFormLoading: string;
}

/** מזהי הקטגוריות של תפריט הטיפולים (`TREATMENT_MENU[i].id`), זהים בכל השפות. */
export type TreatmentCategoryId =
  | "laser-hair"
  | "body-contouring"
  | "advanced-skin"
  | "peeling-care";

/**
 * שכבת התרגום של תפריט הטיפולים (משימה 25.8). מכילה רק `title` של קטגוריה (לפי מזהה)
 * ו-`description` של פריט (לפי שם הטיפול בעברית המדויק). שמות הטיפולים והמכשירים לא כאן.
 */
export interface TreatmentMenuOverlay {
  categories: Record<TreatmentCategoryId, string>;
  /** מפתח = `name` העברי המדויק של הטיפול (ב-`lib/landing/treatment-menu.ts`). */
  descriptions: Record<string, string>;
}

/**
 * namespace `contact` (משימה 25.9 — טיפוס + עברית בלבד; הערבית ו-`Dictionary` במשימה 25.10).
 * מפתחות השגיאות לפי קוד ולידציה/שרת. מצייני מקום: `{max}` = מגבלת האורך.
 */
export interface ContactDict {
  /** כותרת הסקשן (h2) — משימה 25.10. */
  heading: string;
  /** פסקת הפתיח מתחת לכותרת. */
  intro: string;
  form: {
    nameLabel: string;
    phoneLabel: string;
    treatmentLabel: string;
    noteLabel: string;
    namePlaceholder: string;
    phonePlaceholder: string;
    /** האפשרות הריקה ב"טיפול מבוקש" (value=""). */
    treatmentPlaceholder: string;
    /** האפשרות "אחר" (value="other") — הערך אינו מתורגם. */
    treatmentOther: string;
    notePlaceholder: string;
    submit: string;
    /** טקסט הכפתור בזמן שליחה. */
    submitting: string;
    /** הודעת ההצלחה (role=status). */
    success: string;
    /** טקסט הקישור לפנייה ישירה ב-WhatsApp (מוצג בכשל שליחה). */
    whatsappFallback: string;
  };
  errors: {
    nameRequired: string;
    nameTooLong: string;
    phoneRequired: string;
    phoneInvalid: string;
    treatmentTooLong: string;
    noteTooLong: string;
    /** הודעת כשל כללית כשהשרת דוחה את הטופס בוולידציה. */
    formValidation: string;
    /** הודעת הגבלת קצב (יותר מדי בקשות). */
    rateLimited: string;
    /** כשל שליחה; מופיע עם קישור לפנייה ישירה ב-WhatsApp. */
    sendFailed: string;
    /** שגיאת רשת/חריג לא צפוי בשליחה (ללא קוד מהשרת). */
    genericError: string;
  };
}

/**
 * משימה 25.17: תוסף הנגישות (`AccessibilityWidget`) — כותרות, תוויות, `aria-label` והודעות.
 * הנוסח העברי זהה למה שהיה מוטמע בקומפוננטה. השפה נבחרת לפי נתיב (ראו `widget` ב-PLAN §25).
 */
export interface WidgetDict {
  trigger: {
    /** `aria-label` של כפתור ההפעלה הצף. */
    label: string;
    /** `title` של כפתור ההפעלה (טולטיפ). */
    title: string;
  };
  /** `aria-label` של כפתור הסגירה (X) בכותרת הפאנל. */
  closeLabel: string;
  /** כותרת הדיאלוג (`aria-labelledby`). */
  panelTitle: string;
  /** תיאור הדיאלוג (`aria-describedby`). */
  panelDescription: string;
  /** תווית קבוצת גודל הטקסט. */
  textSize: string;
  /** `aria-label` של כפתור הקטנת הטקסט. */
  decreaseText: string;
  /** `aria-label` של כפתור הגדלת הטקסט. */
  increaseText: string;
  /** הערך המוצג כשגודל הטקסט רגיל (100%). */
  normalText: string;
  /** `aria-label` של רשימת האפשרויות. */
  optionsGroupLabel: string;
  /** תוויות האפשרויות (Toggle), לפי מפתח ההעדפה. */
  options: {
    highContrast: string;
    grayscale: string;
    highlightLinks: string;
    readableFont: string;
    stopMotion: string;
    largeCursor: string;
  };
  /** הודעה לאחר כיבוי "עצירת אנימציות" (נדרש רענון). */
  motionReloadNote: string;
  /** הודעה כשהדפדפן חוסם שמירה ב-localStorage. */
  storageFailed: string;
  /** כפתור איפוס ההגדרות. */
  reset: string;
  /** קישור להצהרת הנגישות (`/accessibility`). */
  statementLink: string;
}

/**
 * אוסף ה-namespaces של שפה אחת. כל namespace שנוסף במשימות הבאות (contact,
 * widget, privacy, terms, accessibility, treatment-menu) מוסף לכאן גם ב-ar וגם ב-he.
 */
export interface Dictionary {
  common: CommonDict;
  landing: LandingDict;
  /** משימה 25.8: שכבת התרגום של תפריט הטיפולים (ראו `lib/i18n/treatment-menu.ts`). */
  treatmentMenu: TreatmentMenuOverlay;
  /** משימה 25.10: טופס "השארת פרטים" (תוויות, placeholders, הודעות לפי קוד). */
  contact: ContactDict;
  /** משימה 25.13: גוף מדיניות הפרטיות (`/privacy`). */
  privacy: PrivacyDict;
  /** משימה 25.14: גוף הצהרת הנגישות (`/accessibility`). */
  accessibility: AccessibilityDict;
  /** משימה 25.15: גוף התקנון (`/terms`). */
  terms: TermsDict;
  /** משימה 25.17: תוסף הנגישות (`AccessibilityWidget`). */
  widget: WidgetDict;
}
