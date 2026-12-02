/**
 * lib/whatsapp/types.ts
 * Task 6.1 — ממשקי WhatsApp משותפים לכל המימושים (Mock ו-Twilio).
 * Task 14.4 — תמיכה ב-Content API (contentSid + contentVariables) ובגוף טקסט חופשי.
 */

export interface SendTemplateParams {
  /** מספר טלפון היעד בפורמט E.164 (לדוגמה: +972501234567) */
  to: string;
  /** שם/מזהה התבנית (Twilio Content Template SID or friendly name) */
  templateName: string;
  /** ערכי המשתנים שימולאו בגוף התבנית */
  variables: Record<string, string>;
  /** מזהה רשומת Message ב-DB — לעדכון סטטוס לאחר השליחה */
  messageId: string;
  /**
   * מזהה Content Template ב-Twilio (HX...). כשקיים — השליחה נעשית דרך Content API
   * (ללא `body`), ו-`contentVariables` הוא המקור למשתני התבנית.
   */
  contentSid?: string;
  /**
   * משתני Content Template במפתחות "1".."n" (תואם ל-{{n}}).
   * ערכים חייבים להיות מחרוזות לא-ריקות (ראו buildContentVariables ב-twilio.ts).
   */
  contentVariables?: Record<string, string>;
  /**
   * גוף טקסט חופשי קריא (לתצוגה ולתיעוד). במצב Mock נשמר כ-composedBody.
   * במסלול ללא contentSid משמש כ-body של ההודעה במקום הרכבת שם התבנית.
   */
  freeTextBody?: string;
}

export interface WebhookEvent {
  type: "status_update" | "inbound_message";
  /** מזהה ה-Message שעוּדכן (מתוך externalId) */
  messageId?: string;
  /** סטטוס חדש: delivered | read | failed וכו' */
  status?: string;
  /**
   * קוד שגיאה מ-Twilio (`ErrorCode`, מספרי 3–6 ספרות) בעדכון סטטוס failed/undelivered.
   * undefined אם לא נשלח או אם הערך אינו מספרי.
   */
  errorCode?: string;
  /** מספר הטלפון ששלח הודעה נכנסת */
  from?: string;
  /** גוף הודעה נכנסת */
  body?: string;
  /**
   * מזהה הכפתור שנלחץ (Quick Reply) — ה-`ButtonPayload` של Twilio, למשל `appt_confirm` / `appt_change` / `promo_optout`.
   * קיים רק כשהלקוח/ה לחץ/ה על כפתור של תבנית; אחרת undefined.
   */
  buttonPayload?: string;
  timestamp?: string;
}

export interface WhatsAppService {
  /**
   * שולח תבנית WhatsApp ומחזיר את ה-externalId (Twilio SID).
   * חייב לעדכן את Message.status ב-DB בתוך הפונקציה.
   */
  sendTemplate(params: SendTemplateParams): Promise<{ externalId: string }>;

  /**
   * מנתח אירוע webhook (עדכון סטטוס / הודעה נכנסת).
   * מחזיר null אם החתימה אינה תקינה או הפורמט אינו מוכר.
   */
  parseWebhookEvent(body: unknown, signature: string): WebhookEvent | null;
}
