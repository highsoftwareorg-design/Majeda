/**
 * lib/messages/labels.ts
 * Task 24.4 — תוויות הודעה בעברית לטיימליין הלקוח (במקום templateId גולמי).
 *
 * עזר טהור: ללא גישה ל-DB ול-Prisma. לא מחזיר את מזהה התבנית הגולמי לעולם —
 * תבנית לא מוכרת מקבלת תווית כללית "הודעה".
 */

export interface MessageKindInput {
  templateId: string | null | undefined;
  sourceType: string | null | undefined;
}

/** תוויות לפי מזהה תבנית (WhatsApp). */
const TEMPLATE_LABELS: Record<string, string> = {
  appointment_confirmation: 'אישור תור',
  appointment_reminder_24h: 'תזכורת 24 שעות',
  appointment_reminder_3h: 'תזכורת 3 שעות',
  post_treatment_followup: 'מעקב אחרי טיפול',
  consent_signing_link: 'קישור לחתימה על טופס',
  promo_general: 'קמפיין',
};

/** תוויות חלופיות לפי sourceType, כשאין templateId מוכר. */
const SOURCE_TYPE_LABELS: Record<string, string> = {
  follow_up: 'מעקב אחרי טיפול',
  campaign: 'קמפיין',
};

export const GENERIC_MESSAGE_LABEL = 'הודעה';

/**
 * תווית סוג ההודעה לתצוגה. סדר: templateId מוכר → sourceType מוכר → "הודעה".
 */
export function getMessageKindLabel({ templateId, sourceType }: MessageKindInput): string {
  if (templateId && Object.prototype.hasOwnProperty.call(TEMPLATE_LABELS, templateId)) {
    return TEMPLATE_LABELS[templateId];
  }
  if (sourceType && Object.prototype.hasOwnProperty.call(SOURCE_TYPE_LABELS, sourceType)) {
    return SOURCE_TYPE_LABELS[sourceType];
  }
  return GENERIC_MESSAGE_LABEL;
}
