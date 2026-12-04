/**
 * lib/whatsapp/template-definitions.ts
 * Task 14.3 — מקור אמת יחיד לנוסחי תבניות WhatsApp (Content API).
 *
 * הנוסחים זהים במילולם ל-docs/whatsapp-templates.md (סעיף 2). כל שינוי נוסח = תבנית חדשה
 * בשם חדש (`_v2`), לא עריכה של תבנית קיימת (סעיף 6 במסמך).
 *
 * הקובץ טהור: אין imports, אין גישה לרשת או ל-DB — בטוח לשימוש בבדיקות ובסקריפט.
 *
 * כללים:
 *  - `{{n}}` מספור רציף מ-1; `variableMap[n-1]` הוא המפתח הסמנטי של `{{n}}`.
 *  - `examples` הם ערכים פיקטיביים בלבד (ללא PII, ללא מידע רפואי).
 *  - כפתורים קיימים רק בתבנית 24 שעות ובתבנית השיווק (החלטת בעלים).
 */

export type TemplateCategory = "UTILITY" | "MARKETING";
export type TwilioContentType = "twilio/text" | "twilio/quick-reply";

/**
 * קישור WhatsApp של המרפאה (מספר הקליניקה, החלטת בעלים).
 * משמש כקישור סטטי בגוף תבניות ה-UTILITY (לא משתנה), וכברירת המחדל לקישור השיווק.
 */
export const CLINIC_WHATSAPP_URL = "https://wa.me/972507880006";

/**
 * קישור לרשימת משימות המעקב של המערכת (לבעלים בלבד).
 * קבוע סטטי בגוף התבנית `admin_daily_followups` — תבנית מאושרת אינה ניתנת לשינוי,
 * ולכן לא משתנה לפי סביבה (לא NEXT_PUBLIC_APP_URL).
 */
export const ADMIN_TASKS_URL = "https://www.majida-beauty.online/tasks";

export interface TemplateButton {
  /** כותרת שמוצגת ללקוחה (עד 25 תווים) */
  title: string;
  /** מזהה שחוזר ב-ButtonPayload של ה-webhook */
  id: string;
}

export interface TemplateDefinition {
  /** friendly_name וגם שם התבנית ב-Meta (אותיות קטנות וקו תחתון) */
  name: string;
  category: TemplateCategory;
  language: "he";
  twilioType: TwilioContentType;
  /** גוף עם משתנים ממוספרים {{1}}..{{n}} */
  body: string;
  /** מפתחות סמנטיים; האינדקס+1 = מספר {{n}} */
  variableMap: readonly string[];
  /** ערכי דוגמה פיקטיביים לכל {{n}} (מפתחות "1".."n") */
  examples: Readonly<Record<string, string>>;
  /** כפתורי quick-reply; ריק אם אין כפתורים */
  buttons: readonly TemplateButton[];
}

export const TEMPLATE_DEFINITIONS: readonly TemplateDefinition[] = [
  {
    name: "appointment_reminder_24h",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/quick-reply",
    body: `שלום {{1}}, זו תזכורת לתור שלך ב-MAJIDA Beauté Center לטיפול {{2}} ביום {{3}} בשעה {{4}}. כתובת: {{5}}. לשינוי התור או לשאלות: ${CLINIC_WHATSAPP_URL} . לאישור הגעתך לחצי על הכפתור.`,
    variableMap: ["firstName", "treatment", "date", "time", "address"],
    examples: {
      "1": "דנה",
      "2": "פילינג כימי",
      "3": "רביעי 25/11",
      "4": "10:30",
      "5": "רחוב הדוגמה 1, כרמיאל",
    },
    buttons: [
      { title: "מאשרת", id: "appt_confirm" },
      { title: "צריכה לשנות", id: "appt_change" },
    ],
  },
  {
    name: "appointment_reminder_3h",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: `שלום {{1}}, תזכורת: התור שלך ב-MAJIDA Beauté Center לטיפול {{2}} מתחיל היום בשעה {{3}}. כתובת: {{4}}. לשאלות: ${CLINIC_WHATSAPP_URL} . נשמח לראותך.`,
    variableMap: ["firstName", "treatment", "time", "address"],
    examples: {
      "1": "דנה",
      "2": "פילינג כימי",
      "3": "10:30",
      "4": "רחוב הדוגמה 1, כרמיאל",
    },
    buttons: [],
  },
  {
    name: "post_treatment_followup",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: `שלום {{1}}, תזכורת ממרכז MAJIDA Beauté Center: הגיע הזמן לתור המעקב שלך אחרי הטיפול {{2}}. לקביעת התור: ${CLINIC_WHATSAPP_URL} או השיבי להודעה זו.`,
    variableMap: ["firstName", "treatment"],
    examples: {
      "1": "דנה",
      "2": "פילינג כימי",
    },
    buttons: [],
  },
  {
    name: "promo_general",
    category: "MARKETING",
    language: "he",
    twilioType: "twilio/quick-reply",
    body: `שלום {{1}}, יש לנו הצעה מיוחדת ב-MAJIDA Beauté Center: {{2}}. לפרטים נוספים: {{3}}. להסרה מרשימת התפוצה לחצי על "הסרה".`,
    variableMap: ["firstName", "offerText", "offerLink"],
    examples: {
      "1": "דנה",
      "2": "10% הנחה על טיפולי פנים עד סוף החודש",
      "3": CLINIC_WHATSAPP_URL,
    },
    buttons: [{ title: "הסרה", id: "promo_optout" }],
  },
  {
    name: "admin_daily_followups",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: `שלום, תזכורת יומית ממערכת MAJIDA Beauté Center: מספר משימות המעקב הפתוחות שממתינות לטיפולך הוא {{1}}. לצפייה במשימות: ${ADMIN_TASKS_URL} . המשך יום נעים.`,
    variableMap: ["openTaskCount"],
    examples: {
      "1": "3",
    },
    buttons: [],
  },
  {
    name: "consent_signing_link",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: `שלום {{1}}, לפני הטיפול ב-MAJIDA Beauté Center נדרשת חתימה על טופס הסכמה. לחתימה לחצי על הקישור: {{2}} . הקישור אישי ותקף לזמן מוגבל. תודה.`,
    variableMap: ["firstName", "signingUrl"],
    examples: {
      "1": "דנה",
      "2": "https://www.majida-beauty.online/sign/abc123",
    },
    buttons: [],
  },
  {
    name: "appointment_confirmation",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: `שלום {{1}}, התור שלך ב-MAJIDA Beauté Center נקבע: טיפול {{2}} ביום {{3}} בשעה {{4}}. כתובת: {{5}}. לשינוי או לשאלות: ${CLINIC_WHATSAPP_URL} . נשמח לראותך.`,
    variableMap: ["firstName", "treatment", "date", "time", "address"],
    examples: {
      "1": "דנה",
      "2": "פילינג כימי",
      "3": "רביעי 25/11",
      "4": "10:30",
      "5": "רחוב הדוגמה 1, כרמיאל",
    },
    buttons: [],
  },
  {
    name: "admin_new_lead",
    category: "UTILITY",
    language: "he",
    twilioType: "twilio/text",
    body: `שלום, התקבלה פנייה חדשה דרך האתר של MAJIDA Beauté Center. שם: {{1}}. טלפון: {{2}}. טיפול מבוקש: {{3}}. הערה: {{4}}. נא ליצור קשר עם הפונה בהקדם. המשך יום נעים.`,
    variableMap: ["leadName", "leadPhone", "leadTreatment", "leadNote"],
    examples: {
      "1": "דנה לוי",
      "2": "050-0000000",
      "3": "טיפול פנים",
      "4": "מעוניינת בתור בשבוע הבא",
    },
    buttons: [],
  },
];

/** מחזיר הגדרה לפי שם תבנית, או undefined אם לא מוגדרת. */
export function getTemplateDefinition(name: string): TemplateDefinition | undefined {
  return TEMPLATE_DEFINITIONS.find((def) => def.name === name);
}

/** מחלץ את מספרי ה-placeholders מהגוף (מחזיר מספרים ייחודיים, בסדר הופעה). */
export function extractPlaceholderIndexes(body: string): number[] {
  const found: number[] = [];
  for (const match of body.matchAll(/\{\{(\d+)\}\}/g)) {
    const n = Number(match[1]);
    if (!found.includes(n)) found.push(n);
  }
  return found;
}

/**
 * בדיקה סטטית של הגדרה (ללא רשת). מחזירה רשימת בעיות בעברית; רשימה ריקה = תקין.
 * נבדק: מספור רציף, התאמת variableMap/examples, כללי Meta בסיסיים (סעיף 4 במסמך).
 */
export function validateTemplateDefinition(def: TemplateDefinition): string[] {
  const problems: string[] = [];
  const count = def.variableMap.length;
  const indexes = extractPlaceholderIndexes(def.body);

  if (indexes.length !== count) {
    problems.push(`מספר המשתנים בגוף (${indexes.length}) אינו תואם ל-variableMap (${count})`);
  }
  for (let i = 1; i <= count; i++) {
    if (!indexes.includes(i)) problems.push(`חסר {{${i}}} בגוף (מספור חייב להיות רציף מ-1)`);
    const example = def.examples[String(i)];
    if (typeof example !== "string" || example.trim() === "") {
      problems.push(`חסר ערך דוגמה ל-{{${i}}}`);
    } else if (/[\n\r\t]|\s{4,}/.test(example)) {
      problems.push(`ערך הדוגמה ל-{{${i}}} מכיל תו שורה/טאב או 4 רווחים ומעלה`);
    }
  }
  if (Object.keys(def.examples).length !== count) {
    problems.push("מספר ערכי הדוגמה אינו תואם למספר המשתנים");
  }

  const bodyText = def.body.replace(/\{\{\d+\}\}/g, "").trim();
  if (def.body.length > 1024) problems.push("אורך הגוף עולה על 1024 תווים");
  if (/^\{\{\d+\}\}/.test(def.body.trim()) || /\{\{\d+\}\}$/.test(def.body.trim())) {
    problems.push("משתנה בתחילת הגוף או בסופו (אסור לפי כללי Meta)");
  }
  if (bodyText.length === 0) problems.push("הגוף ריק מטקסט");

  if (def.buttons.length > 0 && def.twilioType !== "twilio/quick-reply") {
    problems.push("כפתורים מותרים רק עם twilio/quick-reply");
  }
  if (def.twilioType === "twilio/quick-reply" && def.buttons.length === 0) {
    problems.push("twilio/quick-reply ללא כפתורים");
  }
  for (const btn of def.buttons) {
    if (btn.title.length > 25) problems.push(`כותרת כפתור "${btn.title}" עולה על 25 תווים`);
  }

  return problems;
}
