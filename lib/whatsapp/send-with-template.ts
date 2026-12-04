/**
 * lib/whatsapp/send-with-template.ts
 * Task 14.6 — עזר שליחה אחיד לשולחי UTILITY (תזכורות 24h/3h, מעקב אחרי טיפול, אישור תור).
 *
 * סדר ההחלטה (הפונקציה לעולם לא זורקת — תמיד מחזירה תוצאה, כדי שה-cron ימשיך):
 *  1. תבנית מאושרת (`approvalStatus === "APPROVED"`) עם `contentSid` והגדרה ב-template-definitions
 *     → שליחה דרך Content API עם `contentVariables` (מיפוי לפי `variableMap`).
 *  2. אחרת, הלקוח/ה בתוך חלון שירות של 24 שעות (`isInCustomerServiceWindow`)
 *     → טקסט חופשי: גוף התבנית מ-template-definitions עם הערכים, או `fallbackBody` כשאין הגדרה.
 *  3. אחרת → **לא קוראים ל-Twilio**. ה-Message מסומן FAILED עם `errorCode: "no_approved_template"`.
 *
 * מצב Mock (WHATSAPP_MODE !== "real"): שכבת הכללים (אישור/חלון) לא נאכפת — ההודעה עוברת ל-Mock כמו היום
 * (status=MOCK), כדי שסביבת הפיתוח לא תיכשל לפני שהתבניות מאושרות על ידי Meta.
 *
 * פרטיות: אין לוגים של ערכים, מספרי טלפון או שמות. errorMessage הוא טקסט קבוע בעברית (ללא ערכים).
 */

import { prisma } from "@/lib/db/prisma";
import { whatsappService } from "@/lib/whatsapp/index";
import { isRealMode } from "./mode";
import { getTemplateByName } from "./template-lookup";
import { getTemplateDefinition } from "./template-definitions";
import { isInCustomerServiceWindow } from "./session-window";
import {
  ContentVariablesError,
  buildContentVariables,
  sanitizeContentValue,
} from "./twilio";
import { safeErrorLabel } from "./safe-error-label";

/** ערכים סמנטיים (מפתחות כמו firstName, treatment, date, time, address). רק המפתחות ב-variableMap נשלחים. */
export type TemplateValues = Record<string, string | null | undefined>;

export interface SendTemplatedParams {
  /** מספר היעד בפורמט E.164 */
  to: string;
  /** שם התבנית (מזהה ב-WhatsAppTemplate.name וב-TEMPLATE_DEFINITIONS) */
  templateName: string;
  /** ערכי המשתנים לפי מפתחות סמנטיים */
  values: TemplateValues;
  /** מזהה רשומת Message (נוצרת לפני הקריאה ע"י הקורא) */
  messageId: string;
  /**
   * מזהה הלקוח/ה — לבדיקת חלון השירות. אופציונלי (15.3): לנמען ללא לקוח/ה (למשל הבעלים)
   * אין חלון מזוהה ולכן נחשב מחוץ לחלון 24 שעות — במצב real ללא תבנית מאושרת → FAILED בלי קריאה ל-Twilio.
   */
  clientId?: string | null;
  /** גוף טקסט חופשי לשימוש בתוך חלון 24 שעות כשאין הגדרת תבנית (למשל appointment_confirmation) */
  fallbackBody?: string;
}

export type SendTemplatedResult =
  | { ok: true; path: "content" | "free_text"; externalId: string }
  | { ok: false; errorCode: string; errorMessage: string };

/** קודי שגיאה ומסרים קבועים (נשמרים ב-Message; ללא PII). */
export const NO_APPROVED_TEMPLATE_CODE = "no_approved_template";
export const NO_APPROVED_TEMPLATE_MESSAGE = "אין תבנית מאושרת והלקוח/ה מחוץ לחלון 24 שעות";
export const INVALID_TEMPLATE_VALUES_CODE = "invalid_template_values";
export const INVALID_TEMPLATE_VALUES_MESSAGE = "ערך משתנה חסר או ריק בתבנית";
export const MISSING_CLINIC_ADDRESS_CODE = "missing_clinic_address";
export const MISSING_CLINIC_ADDRESS_MESSAGE = "כתובת המרפאה (CLINIC_ADDRESS) חסרה — ההודעה לא נשלחה";
const SEND_ERROR_CODE = "send_error";
const SEND_ERROR_MESSAGE = "שגיאה בלתי צפויה בשליחת ההודעה";

/**
 * כתובת המרפאה מ-`CLINIC_ADDRESS` (נקראת בזמן ריצה). מחזירה null אם חסרה/ריקה —
 * הקורא אחראי לא לשלוח ערך ריק.
 */
export function getClinicAddress(): string | null {
  const value = process.env.CLINIC_ADDRESS?.trim();
  return value ? value : null;
}

/** ערכים מנוקים לתצוגה/משתני טקסט חופשי (ערכים ריקים מושמטים). */
function sanitizedVariables(values: TemplateValues): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(values)) {
    if (typeof raw === "string" && raw.trim() !== "") {
      result[key] = sanitizeContentValue(raw);
    }
  }
  return result;
}

/**
 * מסמן את ה-Message כ-FAILED — רק אם עוד לא נשלח/בשליחה (כדי לא לדרוס סטטוס שטופל ב-TwilioWhatsAppService).
 * כשל בעדכון עצמו לא זורק: נרשמת אזהרה כללית בלי PII.
 */
async function markFailed(messageId: string, errorCode: string, errorMessage: string): Promise<void> {
  try {
    await prisma.message.updateMany({
      where: { id: messageId, status: { in: ["PENDING", "SENDING"] } },
      data: { status: "FAILED", errorCode, errorMessage },
    });
  } catch {
    console.warn("[whatsapp/send-with-template] לא ניתן לסמן Message כ-FAILED (ללא PII)");
  }
}

async function fail(
  messageId: string,
  errorCode: string,
  errorMessage: string
): Promise<SendTemplatedResult> {
  await markFailed(messageId, errorCode, errorMessage);
  return { ok: false, errorCode, errorMessage };
}

/**
 * שולח הודעת UTILITY לפי הכללים שבכותרת הקובץ. לא זורק שגיאות.
 * `ok: true` = הודעה נשלחה (או נרשמה ב-Mock) — הקורא רשאי לסמן את התזכורת כנשלחה.
 * `ok: false` = לא נשלח; ה-Message כבר מסומן FAILED.
 */
export async function sendTemplatedMessage(
  params: SendTemplatedParams
): Promise<SendTemplatedResult> {
  const { to, templateName, values, messageId, clientId, fallbackBody } = params;

  try {
    const definition = getTemplateDefinition(templateName);
    const template = await getTemplateByName(templateName);
    const approvedContentSid =
      template?.approvalStatus === "APPROVED" && template.contentSid ? template.contentSid : null;

    // 1. תבנית מאושרת — שליחה דרך Content API
    if (definition && approvedContentSid) {
      const contentVariables = buildContentVariables(definition.variableMap, values);
      const { externalId } = await whatsappService.sendTemplate({
        to,
        templateName,
        variables: contentVariables,
        messageId,
        contentSid: approvedContentSid,
        contentVariables,
      });
      return { ok: true, path: "content", externalId };
    }

    // 2. מחוץ לחלון 24 שעות בזמן אמת — אין שליחה חופשית; בפרודקשן ללא תבנית מאושרת → FAILED
    if (isRealMode()) {
      // ללא clientId אין חלון מזוהה — נחשב מחוץ לחלון (לא קוראים ל-isInCustomerServiceWindow)
      const inWindow = clientId ? await isInCustomerServiceWindow(clientId) : false;
      if (!inWindow) {
        return fail(messageId, NO_APPROVED_TEMPLATE_CODE, NO_APPROVED_TEMPLATE_MESSAGE);
      }
    }

    // 3. טקסט חופשי: גוף התבנית (עם ערכים) או הגוף שסופק על ידי הקורא
    const freeTextBody = definition
      ? renderBody(definition.body, buildContentVariables(definition.variableMap, values))
      : fallbackBody;

    if (isRealMode() && !freeTextBody) {
      return fail(messageId, NO_APPROVED_TEMPLATE_CODE, NO_APPROVED_TEMPLATE_MESSAGE);
    }

    const { externalId } = await whatsappService.sendTemplate({
      to,
      templateName,
      variables: sanitizedVariables(values),
      messageId,
      freeTextBody,
    });
    return { ok: true, path: "free_text", externalId };
  } catch (err) {
    if (err instanceof ContentVariablesError) {
      return fail(messageId, INVALID_TEMPLATE_VALUES_CODE, INVALID_TEMPLATE_VALUES_MESSAGE);
    }
    // שגיאת Twilio (כבר מסומנת FAILED ב-TwilioWhatsAppService — markFailed לא דורס) או שגיאה אחרת.
    // לוג אבחוני בלי PII (שם/קוד/סטטוס בלבד) — כדי שאפשר יהיה להבין "send_error" בפרודקשן.
    console.warn("[whatsapp/send] השליחה נכשלה:", safeErrorLabel(err));
    return fail(messageId, SEND_ERROR_CODE, SEND_ERROR_MESSAGE);
  }
}

/** מחליף {{n}} בערכים שכבר נבנו ("1".."n"). ערכים חסרים לא מגיעים לכאן (buildContentVariables זורקת קודם). */
function renderBody(body: string, contentVariables: Record<string, string>): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_match, n: string) => contentVariables[n] ?? "");
}
