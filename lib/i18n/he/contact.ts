/**
 * משימות 25.9 + 25.10 — namespace `contact` בעברית (טופס "השארת פרטים").
 * הנוסח זהה מילה במילה לטקסטים שהיו מקודדים ב-`ContactFormSection.tsx`,
 * `lib/validations/contact.ts` ו-`lib/actions/contact.ts` לפני המשימה.
 * הערבית: `ar/contact.ts`.
 *
 * `{max}` מוחלף במגבלת האורך (`CONTACT_*_MAX_LENGTH`) דרך `formatMessage`.
 */

import type { ContactDict } from "../types";

export const contactHe: ContactDict = {
  heading: "השאירו פרטים ונחזור אליכן",
  intro: "מלאו את הפרטים ונציגה מהצוות שלנו תיצור איתכן קשר בהקדם",
  form: {
    nameLabel: "שם מלא",
    phoneLabel: "טלפון",
    treatmentLabel: "טיפול מבוקש",
    noteLabel: "הערה",
    namePlaceholder: "לדוגמה: דנה כהן",
    phonePlaceholder: "050-1234567",
    treatmentPlaceholder: "בחרו טיפול (אופציונלי)",
    treatmentOther: "אחר (נא פרטו בהערה)",
    notePlaceholder: "יש לנו משהו שחשוב שנדע? נשמח לשמוע",
    submit: "שליחת פרטים",
    submitting: "שולח...",
    success: "הפרטים נשלחו בהצלחה! ניצור איתך קשר בהקדם.",
    whatsappFallback: "לפנייה ישירה ב-WhatsApp",
  },
  errors: {
    nameRequired: "נא להזין שם מלא",
    nameTooLong: "השם ארוך מדי (עד {max} תווים)",
    phoneRequired: "נא להזין מספר טלפון",
    phoneInvalid: "מספר טלפון לא תקין — נא להזין מספר ישראלי תקין (לדוגמה: 050-1234567)",
    treatmentTooLong: "שם הטיפול ארוך מדי (עד {max} תווים)",
    noteTooLong: "ההערה ארוכה מדי (עד {max} תווים)",
    formValidation: "נא לתקן את השדות המסומנים ולנסות שוב.",
    rateLimited: "נשלחו יותר מדי בקשות. נא לנסות שוב מאוחר יותר.",
    sendFailed: "אירעה שגיאה בשליחת הפרטים. נא לפנות אלינו ישירות דרך WhatsApp.",
    genericError: "אירעה שגיאה בשליחת הפרטים. נא לנסות שוב מאוחר יותר.",
  },
};
