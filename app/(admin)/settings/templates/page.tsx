/**
 * מסך ניהול תבניות WhatsApp (משימה 6.8, FR-WA-05).
 *
 * Server Component: שולף רשימת תבניות מה-DB ומעביר ל-TemplatesList (Client Component).
 * הרשאות: מוגן ב-middleware.ts (דרשה כניסה).
 *
 * נתיב: /settings/templates
 */

import { connection } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { TemplatesList } from "@/components/whatsapp/TemplatesList";
import type { WhatsAppTemplateData } from "@/components/whatsapp/TemplateEditor";

export const metadata = {
  title: "תבניות WhatsApp | MAJIDA Beauté",
};

export default async function WhatsAppTemplatesPage() {
  await connection();

  const rawTemplates = await prisma.whatsAppTemplate.findMany({
    orderBy: { createdAt: "desc" },
  });

  // המרה לסוג שהרכיב מצפה לו (DateTime → string)
  const templates: WhatsAppTemplateData[] = rawTemplates.map((t) => ({
    id: t.id,
    name: t.name,
    category: t.category,
    body: t.body,
    variables: Array.isArray(t.variables) ? (t.variables as string[]) : [],
    approvedByMeta: t.approvedByMeta,
    language: t.language,
    isActive: t.isActive,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    // שדות 14.2 — סטטוס אישור מול Meta (דרך Twilio), סיבת דחייה, מזהה Content ומועד סנכרון
    contentSid: t.contentSid,
    approvalStatus: t.approvalStatus,
    rejectionReason: t.rejectionReason,
    approvalSyncedAt: t.approvalSyncedAt ? t.approvalSyncedAt.toISOString() : null,
  }));

  return (
    <div className="mx-auto max-w-4xl">
      <TemplatesList initialTemplates={templates} />
    </div>
  );
}
