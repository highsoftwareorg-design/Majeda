/**
 * lib/whatsapp/twilio.ts
 * Task 6.1 — מימוש Twilio של שירות WhatsApp.
 * Task 14.4 — שליחה דרך Content API (contentSid + contentVariables) ומיפוי שגיאות.
 *
 * משתמש בחבילת `twilio` לשליחת הודעות ואימות webhook.
 * משתני סביבה נדרשים:
 *   TWILIO_ACCOUNT_SID   — Account SID מ-Twilio Console
 *   TWILIO_AUTH_TOKEN    — Auth Token מ-Twilio Console
 *   TWILIO_WHATSAPP_FROM — מספר השולח (לדוגמה: whatsapp:+14155238886)
 *
 * פרטיות: אין לוגים של `to`, ערכי משתנים או err.message גולמי של Twilio (עלול להכיל מספר טלפון).
 * שגיאות Twilio נשמרות ב-Message כקוד בלבד (או הודעה קצרה מוגדרת מראש).
 */

import twilio from "twilio";
import { prisma } from "@/lib/db/prisma";
import type {
  SendTemplateParams,
  WebhookEvent,
  WhatsAppService,
} from "./types";

/** שגיאת ערכי משתנים לתבנית (לפני הקריאה ל-Twilio). ההודעה לא מכילה ערכים. */
export class ContentVariablesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentVariablesError";
  }
}

/** הודעות קצרות בעברית לשגיאות Twilio מוכרות (נשמרות ב-Message.errorMessage). */
const TWILIO_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  "63016": "מחוץ לחלון 24 שעות — נדרשת תבנית מאושרת",
  "21656": "משתני תבנית לא תקינים",
};

/**
 * מנקה ערך משתנה לתבנית: מחליף `\n` ו-`\t` ברווח, מכווץ 4+ רווחים לרווח אחד ומסיר רווחי קצה.
 * (Twilio דוחה ערכי תבנית עם ירידות שורה/טאב או 4+ רווחים — שגיאה 21656.)
 */
export function sanitizeContentValue(value: string): string {
  return value
    .replace(/[\r\n\t]/g, " ")
    .replace(/ {4,}/g, " ")
    .trim();
}

function cleanContentValue(key: string, raw: unknown): string {
  if (raw === undefined || raw === null || typeof raw !== "string") {
    throw new ContentVariablesError(`[TwilioWhatsApp] ערך חסר למשתנה התבנית: ${key}`);
  }
  const cleaned = sanitizeContentValue(raw);
  if (cleaned === "") {
    throw new ContentVariablesError(`[TwilioWhatsApp] ערך ריק למשתנה התבנית: ${key}`);
  }
  return cleaned;
}

/**
 * פונקציה טהורה: ממפה ערכים סמנטיים למשתני Content API במפתחות "1".."n".
 * `variableMap[i]` הוא המפתח הסמנטי של `{{i+1}}` (ראו template-definitions.ts).
 * זורקת שגיאה לפני כל קריאה ל-Twilio אם ערך חסר, `null`, `undefined` או ריק (לאחר ניקוי).
 */
export function buildContentVariables(
  variableMap: readonly string[],
  values: Record<string, string | null | undefined>
): Record<string, string> {
  const result: Record<string, string> = {};
  variableMap.forEach((key, index) => {
    result[String(index + 1)] = cleanContentValue(key, values[key]);
  });
  return result;
}

/** מנקה ומאמת מפתחות "1".."n" שכבר נבנו (לפני JSON.stringify). */
function sanitizeContentVariables(vars: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(vars)) {
    result[key] = cleanContentValue(key, raw);
  }
  return result;
}

/**
 * מחזיר הודעה קצרה בעברית לקוד שגיאה של Twilio (נשמרת ב-Message.errorMessage).
 * לקוד לא מוכר — "שגיאת Twilio (קוד N)". אין בה PII.
 */
export function describeTwilioError(code: string): string {
  return TWILIO_ERROR_MESSAGES[code] ?? `שגיאת Twilio (קוד ${code})`;
}

/** ממפה שגיאה לשדות Message (errorCode/errorMessage) בלי לחשוף PII. */
function mapSendError(err: unknown): { errorCode?: string; errorMessage: string } {
  if (err instanceof ContentVariablesError) {
    return { errorMessage: err.message };
  }
  const code = (err as { code?: unknown } | null)?.code;
  if (code === undefined || code === null || code === "") {
    return { errorMessage: "שגיאה בלתי צפויה בשליחת ההודעה" };
  }
  const codeStr = String(code);
  return {
    errorCode: codeStr,
    errorMessage: describeTwilioError(codeStr),
  };
}

/**
 * ממיר מספר יעד לפורמט E.164 (+972…) לפני השליחה ל-Twilio. מקבל פורמט מקומי ישראלי
 * (0501234567), 972…, 00972… או כבר +972…, עם/בלי קידומת `whatsapp:` ומפרידים.
 * פורמט לא מוכר מוחזר כמות שהוא (Twilio ידחה אותו בקוד ברור).
 */
export function toWhatsAppE164(raw: string): string {
  const stripped = raw.trim().replace(/^whatsapp:/i, "");
  const digits = stripped.replace(/\D/g, "");
  if (stripped.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("972")) return `+${digits}`;
  if (digits.startsWith("0")) return `+972${digits.slice(1)}`;
  return stripped;
}

function getTwilioClient() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    throw new Error(
      "[TwilioWhatsApp] חסרים משתני סביבה: TWILIO_ACCOUNT_SID ו/או TWILIO_AUTH_TOKEN"
    );
  }
  return twilio(accountSid, authToken);
}

export class TwilioWhatsAppService implements WhatsAppService {
  async sendTemplate(params: SendTemplateParams): Promise<{ externalId: string }> {
    const { to, templateName, variables, messageId, contentSid, contentVariables, freeTextBody } =
      params;

    const from = process.env.TWILIO_WHATSAPP_FROM;
    if (!from) {
      throw new Error(
        "[TwilioWhatsApp] חסר משתנה סביבה: TWILIO_WHATSAPP_FROM"
      );
    }

    const fromAddress = from.startsWith("whatsapp:") ? from : `whatsapp:${from}`;
    // טלפונים נשמרים במערכת בפורמט מקומי (0501234567); Twilio דורש E.164 (+972501234567)
    // אחרת מחזיר 21211 ("Invalid 'To' Phone Number").
    const toAddress = `whatsapp:${toWhatsAppE164(to)}`;

    // מסלול ללא contentSid (התנהגות קיימת): גוף טקסט חופשי או החלפת משתנים בתוך שם התבנית
    // split/join ולא RegExp: מפתחות Content API הם "1".."n", ו-`new RegExp("{1}")` זורק
    // SyntaxError ("Nothing to repeat") — זה שבר כל שליחה דרך תבנית בפרודקשן.
    const legacyBody = Object.entries(variables).reduce(
      (acc, [key, value]) => acc.split(`{${key}}`).join(value),
      templateName
    );
    const body = freeTextBody ?? legacyBody;

    const client = getTwilioClient();

    let externalId = "";
    let status = "SENT";
    let errorCode: string | undefined;
    let errorMessage: string | undefined;

    try {
      await prisma.message.update({
        where: { id: messageId },
        data: { status: "SENDING" },
      });

      // מסלול Content API: ללא `body` — התוכן נקבע לפי ה-Content Template
      const msg = contentSid
        ? await client.messages.create({
            from: fromAddress,
            to: toAddress,
            contentSid,
            contentVariables: JSON.stringify(sanitizeContentVariables(contentVariables ?? {})),
          })
        : await client.messages.create({
            from: fromAddress,
            to: toAddress,
            body,
          });

      externalId = msg.sid;
      status = "SENT";
    } catch (err) {
      status = "FAILED";
      const mapped = mapSendError(err);
      errorCode = mapped.errorCode;
      errorMessage = mapped.errorMessage;
      throw err;
    } finally {
      await prisma.message.update({
        where: { id: messageId },
        data: {
          status,
          externalId: externalId || undefined,
          sentAt: status === "SENT" ? new Date() : undefined,
          errorCode: errorCode ?? undefined,
          errorMessage: errorMessage ?? undefined,
        },
      });
    }

    return { externalId };
  }

  parseWebhookEvent(body: unknown, signature: string): WebhookEvent | null {
    const webhookUrl = process.env.TWILIO_WEBHOOK_URL ?? "";
    const authToken = process.env.TWILIO_AUTH_TOKEN ?? "";

    // אמת חתימת Twilio
    const isValid = twilio.validateRequest(
      authToken,
      signature,
      webhookUrl,
      body as Record<string, string>
    );

    if (!isValid) {
      console.warn("[TwilioWhatsApp] אימות חתימת webhook נכשל — הבקשה נדחתה");
      return null;
    }

    const params = body as Record<string, string>;

    // עדכון סטטוס מסירה (Twilio Status Callback)
    if (params.MessageStatus && params.MessageSid) {
      // ErrorCode של Twilio: רק ערך מספרי (3–6 ספרות); אחרת מתעלמים (לא נשמר ב-DB)
      const rawErrorCode = params.ErrorCode?.trim() ?? "";
      const errorCode = /^\d{3,6}$/.test(rawErrorCode) ? rawErrorCode : undefined;
      return {
        type: "status_update",
        messageId: params.MessageSid,
        status: params.MessageStatus,
        errorCode,
        timestamp: params.Timestamp,
      };
    }

    // הודעה נכנסת (Inbound) — טקסט חופשי, או לחיצה על כפתור Quick Reply (ButtonPayload)
    if (params.From && (params.Body || params.ButtonPayload)) {
      return {
        type: "inbound_message",
        from: params.From,
        body: params.Body || params.ButtonText || undefined,
        buttonPayload: params.ButtonPayload || undefined,
        timestamp: params.DateSent,
      };
    }

    return null;
  }
}
