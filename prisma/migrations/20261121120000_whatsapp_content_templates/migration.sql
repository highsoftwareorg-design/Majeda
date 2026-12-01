-- ============================================================================
-- ⚠ מיגרציה ידנית נדרשת (manual migration required) — task 14.2
-- ============================================================================
-- קובץ זה אינו מורץ אוטומטית על ידי ה-build (next build לא מריץ מיגרציות).
-- יש להריץ אותו מול מסד הנתונים הפעיל לפני פריסה/שימוש במסכים החדשים:
--   npx prisma migrate deploy        (או)
--   npx prisma db execute --file prisma/migrations/20261121120000_whatsapp_content_templates/migration.sql
-- הפעולה בשלב הפעלה ידני בלבד (בעלים / סשן ראשי), לא על ידי coder.
--
-- idempotent: ניתן להריץ שוב בבטחה (ADD COLUMN IF NOT EXISTS).
-- כל השדות nullable או עם default — אין שינוי לנתונים קיימים.
-- ============================================================================

-- AlterTable: WhatsAppTemplate — שדות Content API / אישור Meta (task 14.2)
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "contentSid" TEXT;
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "approvalStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED';
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "variableMap" JSONB;
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "buttons" JSONB;
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "approvalSyncedAt" TIMESTAMP(3);

-- AlterTable: Campaign — נוסח והצעה לקמפיין (task 14.2)
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "offerText" TEXT;
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "offerLink" TEXT;
