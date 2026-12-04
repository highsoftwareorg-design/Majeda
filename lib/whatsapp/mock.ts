/**
 * lib/whatsapp/mock.ts
 * Task 6.1 — מימוש Mock של שירות WhatsApp.
 * Task 14.4 — שומר גם contentSid / contentVariables / composedBody.
 *
 * שומר רשומת Message ב-DB עם status=MOCK ומדפיס לקונסול את ההודעה שהייתה נשלחת.
 * משמש לפיתוח ובדיקות ללא אישורי Twilio/Meta אמיתיים.
 */

import { prisma } from "@/lib/db/prisma";
import type {
  SendTemplateParams,
  WebhookEvent,
  WhatsAppService,
} from "./types";

export class MockWhatsAppService implements WhatsAppService {
  async sendTemplate(params: SendTemplateParams): Promise<{ externalId: string }> {
    const { to, templateName, variables, messageId, contentSid, contentVariables, freeTextBody } =
      params;

    // בנה גוף הודעה מדומה: טקסט חופשי אם סופק, אחרת החלפת משתנים
    const composedBody =
      freeTextBody ??
      Object.entries(variables).reduce(
        // split/join ולא RegExp: מפתחות "1".."n" גורמים ל-SyntaxError ב-`new RegExp("{1}")`
        (body, [key, value]) => body.split(`{${key}}`).join(value),
        `[תבנית: ${templateName}]`
      );

    const mockSid = `MOCK_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // שמור/עדכן רשומת Message ב-DB
    await prisma.message.update({
      where: { id: messageId },
      data: {
        status: "MOCK",
        externalId: mockSid,
        sentAt: new Date(),
        content: { to, templateName, variables, contentSid, contentVariables, composedBody } as Parameters<typeof prisma.message.update>[0]["data"]["content"],
      },
    });

    // 17.8 (פרטיות): לא מדפיסים גוף הודעה, מספר טלפון או משתנים — רק שם תבנית, MockSID ומזהה Message
    console.info(
      "[WhatsApp Mock] הודעה מדומה (לא נשלחה בפועל):\n" +
        `  Template: ${templateName}\n` +
        `  MockSID:  ${mockSid}\n` +
        `  DB MsgId: ${messageId}`
    );

    return { externalId: mockSid };
  }

  parseWebhookEvent(_body: unknown, _signature: string): WebhookEvent | null {
    // במצב Mock אין webhook אמיתי — תמיד מחזיר null
    return null;
  }
}
