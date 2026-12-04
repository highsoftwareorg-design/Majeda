/**
 * lib/whatsapp/content-api.ts
 * Task 14.3 — יצירת Content Templates ב-Twilio, הגשה ל-Meta (מוגבלת), וסנכרון סטטוס.
 *
 * משתמש בחבילת `twilio` הקיימת (client.content.v1) — ללא תלות חדשה.
 * משתני סביבה: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN (קיימים).
 *
 * מדיניות הגשה (חובה):
 *  - `submitForApproval` דורשת `{ ownerConfirmed: true }` בזמן קומפילציה ובזמן ריצה.
 *  - היא מיובאת רק מ-scripts/whatsapp-templates.ts (CLI, דגל --confirm-submit).
 *    אסור לייבא אותה מ-route, cron, build או בדיקות שאינן בדיקות יחידה ממוקות.
 *  - `syncApprovalStatus` היא קריאת GET בלבד: לא יוצרת ולא מגישה דבר.
 *
 * פרטיות: לוגים מכילים contentSid / name / קוד שגיאה בלבד. אין ערכי משתנים, אין מספרי טלפון,
 * ואין err.message גולמי מ-Twilio (עלול להכיל מזהים).
 */

import twilio from "twilio";
import type { ContentListInstance } from "twilio/lib/rest/content/v1/content";
import type { WhatsAppTemplate } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getTemplateByName } from "./template-lookup";
import {
  validateTemplateDefinition,
  type TemplateDefinition,
} from "./template-definitions";

export type ApprovalStatus =
  | "NOT_SUBMITTED"
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "PAUSED"
  | "DISABLED";

/** גוף הבקשה כפי ש-Content API מצפה ל-JSON (מפתחות "twilio/text" וכו'). */
export interface ContentCreatePayload {
  /** שם התבנית בקונסולת Twilio. שם השדה ב-JSON של Content API הוא snake_case (`friendly_name`). */
  friendly_name: string;
  language: string;
  variables: Record<string, string>;
  types: Record<string, unknown>;
}

function getTwilioClient() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    throw new Error(
      "[whatsapp/content-api] חסרים משתני סביבה: TWILIO_ACCOUNT_SID ו/או TWILIO_AUTH_TOKEN",
    );
  }
  return twilio(accountSid, authToken);
}

/** קוד שגיאה בלבד (ללא הודעה גולמית, שעלולה להכיל מזהים). */
export function twilioErrorCode(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const { code, status } = err as { code?: unknown; status?: unknown };
    if (code !== undefined) return String(code);
    if (status !== undefined) return `HTTP_${String(status)}`;
  }
  return "UNKNOWN";
}

/** בניית payload של Content API מהגדרה (טהור). */
export function buildContentPayload(def: TemplateDefinition): ContentCreatePayload {
  const types: Record<string, unknown> =
    def.twilioType === "twilio/text"
      ? { "twilio/text": { body: def.body } }
      : {
          "twilio/quick-reply": {
            body: def.body,
            actions: def.buttons.map((b) => ({ title: b.title, id: b.id })),
          },
        };
  return {
    friendly_name: def.name,
    language: def.language,
    variables: { ...def.examples },
    types,
  };
}

/**
 * יוצר Content Template ב-Twilio מהגדרה. מחזיר את ה-contentSid (HX...).
 * מאמת את ההגדרה מקומית לפני כל קריאת רשת. לא מגיש לאישור.
 */
export async function createContentTemplate(
  def: TemplateDefinition,
): Promise<{ contentSid: string }> {
  const problems = validateTemplateDefinition(def);
  if (problems.length > 0) {
    throw new Error(
      `[whatsapp/content-api] הגדרת תבנית "${def.name}" אינה תקינה: ${problems.join("; ")}`,
    );
  }

  const client = getTwilioClient();
  const payload = buildContentPayload(def);
  try {
    const content = await client.content.v1.contents.create(
      payload as unknown as Parameters<ContentListInstance["create"]>[0],
    );
    console.info(`[whatsapp/content-api] content created name=${def.name} contentSid=${content.sid}`);
    return { contentSid: content.sid };
  } catch (err) {
    console.error(
      `[whatsapp/content-api] content create failed name=${def.name} code=${twilioErrorCode(err)}`,
    );
    throw new Error(`יצירת Content Template נכשלה (קוד ${twilioErrorCode(err)})`);
  }
}

/**
 * הגשת Content Template לאישור Meta. פונקציה רגישה: נקראת רק מה-CLI עם --confirm-submit.
 * הדגל `ownerConfirmed: true` נאכף גם בזמן ריצה.
 */
export async function submitForApproval(
  contentSid: string,
  name: string,
  category: "UTILITY" | "MARKETING",
  opts: { ownerConfirmed: true },
): Promise<{ status: string | undefined }> {
  if (!opts || opts.ownerConfirmed !== true) {
    throw new Error("הגשה ל-Meta מחייבת אישור בעלים");
  }
  const client = getTwilioClient();
  try {
    const approval = await client.content.v1
      .contents(contentSid)
      .approvalCreate.create({ name, category });
    console.info(`[whatsapp/content-api] submitted name=${name} contentSid=${contentSid}`);
    return { status: approval.status };
  } catch (err) {
    console.error(
      `[whatsapp/content-api] submit failed name=${name} code=${twilioErrorCode(err)}`,
    );
    throw new Error(`הגשה ל-Meta נכשלה (קוד ${twilioErrorCode(err)})`);
  }
}

/**
 * ממפה סטטוס Twilio/Meta (lowercase) ל-approvalStatus של המערכת. טהור.
 * מחזיר null לסטטוס לא מוכר — הקורא לא מעדכן את ה-DB במקרה כזה.
 */
export function mapMetaApprovalStatus(
  status: string | undefined,
  rejectionReason?: string | null,
): { approvalStatus: ApprovalStatus; rejectionReason: string | null } | null {
  switch ((status ?? "").toLowerCase()) {
    case "approved":
      return { approvalStatus: "APPROVED", rejectionReason: null };
    case "rejected":
      return { approvalStatus: "REJECTED", rejectionReason: rejectionReason ?? null };
    case "pending":
    case "received":
      return { approvalStatus: "PENDING", rejectionReason: null };
    case "paused":
      return { approvalStatus: "PAUSED", rejectionReason: null };
    case "disabled":
      return { approvalStatus: "DISABLED", rejectionReason: null };
    case "unsubmitted":
      return { approvalStatus: "NOT_SUBMITTED", rejectionReason: null };
    default:
      return null;
  }
}

/**
 * סנכרון סטטוס אישור (GET בלבד) ועדכון כל התבניות עם ה-contentSid.
 * מעדכן approvalStatus, rejectionReason, approvedByMeta (לתאימות), approvalSyncedAt.
 */
export async function syncApprovalStatus(contentSid: string): Promise<{
  approvalStatus: ApprovalStatus | null;
  rejectionReason: string | null;
  updatedCount: number;
}> {
  const client = getTwilioClient();
  let whatsapp: { status?: unknown; rejection_reason?: unknown };
  try {
    const fetched = await client.content.v1.contents(contentSid).approvalFetch().fetch();
    whatsapp = (fetched.whatsapp ?? {}) as typeof whatsapp;
  } catch (err) {
    console.error(
      `[whatsapp/content-api] sync fetch failed contentSid=${contentSid} code=${twilioErrorCode(err)}`,
    );
    throw new Error(`סנכרון סטטוס נכשל (קוד ${twilioErrorCode(err)})`);
  }

  const mapped = mapMetaApprovalStatus(
    typeof whatsapp.status === "string" ? whatsapp.status : undefined,
    typeof whatsapp.rejection_reason === "string" ? whatsapp.rejection_reason : null,
  );
  if (!mapped) {
    console.warn(`[whatsapp/content-api] sync: unknown approval status contentSid=${contentSid}`);
    return { approvalStatus: null, rejectionReason: null, updatedCount: 0 };
  }

  const result = await prisma.whatsAppTemplate.updateMany({
    where: { contentSid },
    data: {
      approvalStatus: mapped.approvalStatus,
      rejectionReason: mapped.rejectionReason,
      approvedByMeta: mapped.approvalStatus === "APPROVED",
      approvalSyncedAt: new Date(),
    },
  });
  console.info(
    `[whatsapp/content-api] sync contentSid=${contentSid} status=${mapped.approvalStatus} updated=${result.count}`,
  );
  return { ...mapped, updatedCount: result.count };
}

/**
 * CLI create: יוצר Content ב-Twilio ושומר את הרשומה (NOT_SUBMITTED) ב-DB.
 * מסרב אם קיימת תבנית באותו שם עם contentSid, עם סטטוס שאינו NOT_SUBMITTED, או שאושרה ידנית.
 */
export async function createAndStoreContentTemplate(
  def: TemplateDefinition,
): Promise<{ contentSid: string }> {
  const existing = await getTemplateByName(def.name);
  if (existing) {
    if (existing.contentSid || existing.approvalStatus !== "NOT_SUBMITTED" || existing.approvedByMeta) {
      throw new Error(
        `תבנית "${def.name}" כבר קיימת במערכת במצב שאינו מאפשר יצירה מחדש. תבנית מאושרת/מוגשת אינה ניתנת לעריכה — יש ליצור שם חדש (_v2).`,
      );
    }
  }

  const { contentSid } = await createContentTemplate(def);

  const buttons = def.buttons.length > 0 ? def.buttons.map((b) => b.title) : undefined;
  await prisma.whatsAppTemplate.upsert({
    where: { name: def.name },
    create: {
      name: def.name,
      category: def.category,
      body: def.body,
      variables: [...def.variableMap],
      language: def.language,
      contentSid,
      approvalStatus: "NOT_SUBMITTED",
      variableMap: [...def.variableMap],
      buttons,
      approvedByMeta: false,
    },
    update: {
      category: def.category,
      body: def.body,
      variables: [...def.variableMap],
      language: def.language,
      contentSid,
      approvalStatus: "NOT_SUBMITTED",
      variableMap: [...def.variableMap],
      buttons,
      approvedByMeta: false,
    },
  });
  return { contentSid };
}

/**
 * CLI submit: מגיש תבנית שנשמרה (NOT_SUBMITTED) לאישור Meta ומעדכן ל-PENDING.
 * נקראת רק אחרי בדיקת הדגל ב-CLI; `ownerConfirmed` נאכף גם כאן.
 */
export async function submitStoredTemplateForApproval(
  name: string,
  opts: { ownerConfirmed: true },
): Promise<{ approvalStatus: "PENDING" }> {
  const tpl: WhatsAppTemplate | null = await getTemplateByName(name);
  if (!tpl) throw new Error(`תבנית "${name}" לא נמצאה`);
  if (!tpl.contentSid) throw new Error(`לתבנית "${name}" אין contentSid — יש להריץ create תחילה`);
  if (tpl.approvalStatus !== "NOT_SUBMITTED" || tpl.approvedByMeta) {
    throw new Error(`תבנית "${name}" אינה במצב NOT_SUBMITTED ולכן לא ניתנת להגשה`);
  }

  const category = tpl.category === "MARKETING" ? "MARKETING" : "UTILITY";
  await submitForApproval(tpl.contentSid, name, category, opts);

  await prisma.whatsAppTemplate.update({
    where: { name },
    data: { approvalStatus: "PENDING", approvalSyncedAt: null },
  });
  return { approvalStatus: "PENDING" };
}
