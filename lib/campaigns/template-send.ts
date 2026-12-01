/**
 * lib/campaigns/template-send.ts
 * Task 14.7 — עזר יחיד לשליחת תבנית שיווק (MARKETING) של קמפיין דרך Content API.
 *
 * משמש את: lib/campaigns/sender.ts (שליחה מתוזמנת), app/api/campaigns/[id]/send (בדיקת תקינות לפני הפעלה)
 * ו-app/api/campaigns/[id]/test (הודעת בדיקה לאדמין).
 *
 * כללים:
 *  - רק תבנית `APPROVED` עם `contentSid` והגדרה ב-template-definitions מותרת לשליחה.
 *    אין שליחת טקסט חופשי לקמפיין שיווקי (Meta חוסמת אותה — שגיאה 63016).
 *  - ערכי המשתנים: firstName (clientNameOrFallback), offerText (נוסח לכל קמפיין), offerLink
 *    (ברירת מחדל: קישור הקליניקה CLINIC_WHATSAPP_URL כשהשדה ריק). ממופים ל-{{n}} לפי variableMap.
 *  - עלות: תבנית MARKETING מחויבת **לכל הודעה** (לא כמו UTILITY). התעריף משתנה — לאמת בלוח המחירים
 *    הנוכחי של Twilio/Meta לפני קמפיין ראשון (החלטת בעלים: לא חוסם בנייה).
 *  - הפונקציות כאן אינן בודקות הסכמה ושעות שקט — אלה נבדקות ב-sender.ts ברגע השליחה.
 *
 * פרטיות (§11): אין לוגים של ערכים, מספרי טלפון או שמות.
 */

import { whatsappService } from "@/lib/whatsapp/index";
import { CLINIC_WHATSAPP_URL, getTemplateDefinition } from "@/lib/whatsapp/template-definitions";
import { clientNameOrFallback } from "@/lib/whatsapp/template-values";
import { buildContentVariables } from "@/lib/whatsapp/twilio";
import { OFFER_TEXT_REQUIRED_ERROR } from "@/lib/campaigns/validation";

export const TEMPLATE_NOT_APPROVED_MESSAGE = 'התבנית טרם אושרה ע"י Meta';
export const TEMPLATE_NOT_DEFINED_MESSAGE = "התבנית אינה מוגדרת במערכת";

/** שדות התבנית הרלוונטיים לבדיקת אישור (מ-WhatsAppTemplate) */
export interface TemplateApprovalRow {
  name: string;
  approvalStatus: string;
  contentSid: string | null;
}

/** שדות הקמפיין הרלוונטיים לנוסח ההצעה */
export interface CampaignOffer {
  offerText?: string | null;
  offerLink?: string | null;
}

/** תבנית מאושרת ומוכנה לשליחה */
export interface ResolvedMarketingTemplate {
  templateName: string;
  contentSid: string;
  variableMap: readonly string[];
}

export type MarketingTemplateResolution =
  | { ok: true; template: ResolvedMarketingTemplate }
  | { ok: false; error: string };

/**
 * בודק שהתבנית מאושרת ושהנוסח של הקמפיין מלא. מחזיר הודעת שגיאה בעברית או את התבנית המוכנה.
 * `template = null` (לא נמצאה / עמודות חסרות — P2022) נחשב כ"לא מאושרת".
 */
export function resolveApprovedMarketingTemplate(
  template: TemplateApprovalRow | null,
  offer: CampaignOffer
): MarketingTemplateResolution {
  if (!template || template.approvalStatus !== "APPROVED" || !template.contentSid) {
    return { ok: false, error: TEMPLATE_NOT_APPROVED_MESSAGE };
  }
  const definition = getTemplateDefinition(template.name);
  if (!definition) {
    return { ok: false, error: TEMPLATE_NOT_DEFINED_MESSAGE };
  }
  if (definition.variableMap.includes("offerText") && !offer.offerText?.trim()) {
    return { ok: false, error: OFFER_TEXT_REQUIRED_ERROR };
  }
  return {
    ok: true,
    template: {
      templateName: definition.name,
      contentSid: template.contentSid,
      variableMap: definition.variableMap,
    },
  };
}

/** ערכים סמנטיים לתבנית שיווק עבור נמען נתון (לפי מפתחות ה-variableMap). */
export function buildCampaignValues(
  firstName: string | null | undefined,
  offer: CampaignOffer
): Record<string, string> {
  return {
    firstName: clientNameOrFallback(firstName),
    offerText: offer.offerText?.trim() ?? "",
    offerLink: offer.offerLink?.trim() || CLINIC_WHATSAPP_URL,
  };
}

/**
 * שולח את תבנית השיווק (Content API) לנמען אחד. זורק שגיאה אם הערכים אינם תקינים או אם Twilio נכשל —
 * הקורא אחראי לסמן את ה-Message כ-FAILED.
 */
export async function sendMarketingTemplate(params: {
  to: string;
  messageId: string;
  template: ResolvedMarketingTemplate;
  values: Record<string, string>;
}): Promise<{ externalId: string }> {
  const { to, messageId, template, values } = params;
  const contentVariables = buildContentVariables(template.variableMap, values);
  return whatsappService.sendTemplate({
    to,
    templateName: template.templateName,
    variables: contentVariables,
    messageId,
    contentSid: template.contentSid,
    contentVariables,
  });
}
