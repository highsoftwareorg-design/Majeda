/**
 * lib/whatsapp/template-lookup.ts
 * Task 14.2 — עזר יחיד לקריאת WhatsAppTemplate לפי שם, עם סובלנות לעמודה חסרה.
 *
 * כל קוד חדש שניגש לשדות החדשים של WhatsAppTemplate (contentSid, approvalStatus,
 * variableMap, buttons וכו') חייב לעבור דרך פונקציה זו.
 *
 * סובלנות ל-P2022 (column does not exist): לפני הרצת המיגרציה הידנית
 * (prisma/migrations/20261121120000_whatsapp_content_templates) הקריאה נכשלת;
 * במקרה כזה מוחזר null והקורא חוזר להתנהגות הקיימת (טקסט חופשי / mock).
 *
 * פרטיות: ההודעה ביומן קבועה ואינה כוללת שם תבנית, תוכן או מזהי לקוח.
 */

import type { WhatsAppTemplate } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

const PRISMA_MISSING_COLUMN = "P2022";

function hasPrismaCode(err: unknown, code: string): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === code
  );
}

/**
 * מחזיר את התבנית לפי שמה (שדה ייחודי `name`), או null אם:
 *  - לא קיימת תבנית בשם הזה, או
 *  - העמודות החדשות טרם נוספו למסד (Prisma P2022) — נרשם console.warn ללא PII.
 * שגיאות אחרות מועברות הלאה ללא שינוי.
 */
export async function getTemplateByName(
  name: string,
): Promise<WhatsAppTemplate | null> {
  try {
    return await prisma.whatsAppTemplate.findUnique({ where: { name } });
  } catch (err) {
    if (hasPrismaCode(err, PRISMA_MISSING_COLUMN)) {
      console.warn(
        "[whatsapp/template-lookup] P2022: WhatsAppTemplate schema is behind the code — run the manual migration 20261121120000_whatsapp_content_templates. Falling back to null.",
      );
      return null;
    }
    throw err;
  }
}

/**
 * מחזיר תבנית לפי מזהה (cuid), או null אם לא קיימת / העמודות החדשות חסרות (P2022).
 * נוסף ב-14.3 לשימוש ב-route הסנכרון. שגיאות אחרות מועברות הלאה.
 */
export async function getTemplateById(
  id: string,
): Promise<WhatsAppTemplate | null> {
  try {
    return await prisma.whatsAppTemplate.findUnique({ where: { id } });
  } catch (err) {
    if (hasPrismaCode(err, PRISMA_MISSING_COLUMN)) {
      console.warn(
        "[whatsapp/template-lookup] P2022: WhatsAppTemplate schema is behind the code — run the manual migration 20261121120000_whatsapp_content_templates. Falling back to null.",
      );
      return null;
    }
    throw err;
  }
}

/**
 * מחזיר את כל התבניות שיש להן contentSid (לסנכרון סטטוס). מחזיר [] אם העמודות חסרות (P2022).
 * נוסף ב-14.3 לשימוש ב-CLI `sync`.
 */
export async function listTemplatesWithContentSid(): Promise<WhatsAppTemplate[]> {
  try {
    return await prisma.whatsAppTemplate.findMany({
      where: { contentSid: { not: null } },
      orderBy: { name: "asc" },
    });
  } catch (err) {
    if (hasPrismaCode(err, PRISMA_MISSING_COLUMN)) {
      console.warn(
        "[whatsapp/template-lookup] P2022: WhatsAppTemplate schema is behind the code — run the manual migration 20261121120000_whatsapp_content_templates. Returning [].",
      );
      return [];
    }
    throw err;
  }
}
