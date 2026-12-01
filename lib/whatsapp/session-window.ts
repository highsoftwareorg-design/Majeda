/**
 * lib/whatsapp/session-window.ts
 * Task 14.5 — מעקב חלון שירות של 24 שעות (customer service window) של WhatsApp.
 *
 * מעבר לחלון של 24 שעות מההודעה הנכנסת האחרונה של הלקוח/ה מותר לשלוח רק תבניות מאושרות;
 * טקסט חופשי נדחה ע"י Meta/Twilio (שגיאה 63016). העזר הזה מחזיר האם הלקוח/ה נמצא/ת בתוך החלון.
 *
 * הערה פרטיות (§11): מחזיר בוליאני בלבד — אין חשיפה של תוכן ההודעות.
 */

import { prisma } from "@/lib/db/prisma";

const WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * האם יש הודעה נכנסת (direction="inbound") מהלקוח/ה ב-24 השעות שלפני `now`.
 * @param clientId מזהה הלקוח/ה (Client.id)
 * @param now נקודת הזמן לחישוב החלון (ברירת מחדל: עכשיו)
 */
export async function isInCustomerServiceWindow(
  clientId: string,
  now: Date = new Date()
): Promise<boolean> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const inbound = await prisma.message.findFirst({
    where: {
      clientId,
      direction: "inbound",
      createdAt: { gte: since },
    },
    select: { id: true },
  });
  return inbound !== null;
}
