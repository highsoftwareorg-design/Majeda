/**
 * lib/campaigns/sender.ts
 * Task 9.5 — שליחת קמפיין WhatsApp עם throttling (FR-MK-04, FR-MK-05).
 * Task 14.7 — שליחה דרך תבנית שיווק מאושרת (Content API) בלבד, בדיקת הסכמה ברגע השליחה, שעות שקט.
 *
 * נקרא מה-handler המאוחד היחיד: app/api/cron/run/route.ts (Vercel Hobby = cron אחד בלבד).
 *
 * לוגיקה:
 *   0. שעות שקט / שבת (quiet-hours.ts, החלטת בעלים — חלות גם על שיווק): המחזור נדחה כולו.
 *      לא תופסים קמפיינים ולא משנים סטטוס; הקמפיינים נשארים SCHEDULED/SENDING ונשלחים במחזור הראשון בשעה המותרת.
 *   1. קמפיינים SCHEDULED שמועד התזמון שלהם עבר → נתפסים (claim) ל-SENDING.
 *   2. לכל קמפיין ב-SENDING:
 *      - תבנית לא מאושרת (או נוסח הצעה חסר) → לא נשלח דבר; הקמפיין חוזר ל-DRAFT (בלי שליחה חופשית).
 *      - טוענים את הנמענים (getSegmentRecipients) ומדלגים על מי שכבר קיבל הודעה מהקמפיין הזה.
 *   3. שליחה ב-batch של 10 הודעות, והמתנה של 1 שנייה בין batches. לפני כל batch: בדיקת הסכמה חוזרת
 *      ברגע השליחה (marketingConsentChannel !== "none" ולא ארכוב) — מי שהסיר הסכמה בין חישוב הנמענים לשליחה לא מקבל.
 *   4. כשאין נמענים שנותרו → status=SENT, sentCount/recipientCount מעודכנים.
 *
 * הערה: תקציב זמן לכל הרצה (MAX_RUN_MS) מונע חריגה ממגבלת הזמן של פונקציית ה-cron;
 * קמפיין גדול ימשיך במחזור הבא.
 *
 * הערה (עלות — 14.7): תבנית MARKETING מחויבת לכל הודעה (בניגוד ל-UTILITY). estimatedCostIls
 * מחושב כ-recipientCount × WHATSAPP_COST_PER_MESSAGE_ILS — ללא שינוי לוגיקה כאן.
 *
 * הערה (פרטיות — §11): אין להדפיס ללוג שמות, טלפונים או תוכן הודעות.
 */

import { prisma } from "@/lib/db/prisma";
import {
  getSegmentRecipients,
  type CampaignRecipient,
} from "@/lib/campaigns/recipients";
import { getTemplateByName } from "@/lib/whatsapp/template-lookup";
import { isQuietHour, isShabbat } from "@/lib/whatsapp/quiet-hours";
import {
  buildCampaignValues,
  resolveApprovedMarketingTemplate,
  sendMarketingTemplate,
  type CampaignOffer,
  type ResolvedMarketingTemplate,
} from "@/lib/campaigns/template-send";

export const BATCH_SIZE = 10;
export const BATCH_DELAY_MS = 1000;
/** תקציב זמן מקסימלי להרצה אחת (מילישניות) */
export const MAX_RUN_MS = 50_000;
/**
 * נעילת קמפיין ב-SENDING (16.7c). ללא שינוי סכמה: הנעילה נשמרת ב-`Campaign.updatedAt`
 * (שדה @updatedAt קיים) כ-compare-and-swap. ריצה שרואה עדכון טרי (פחות מ-LEASE_TTL_MS)
 * לא מעבדת את הקמפיין. TTL = כפול מתקציב ההרצה (MAX_RUN_MS) — ריצה שנפלה לא חוסמת לנצח.
 */
export const LEASE_TTL_MS = 120_000;

export interface ProcessCampaignsResult {
  /** קמפיינים שנתפסו מ-SCHEDULED ל-SENDING במחזור הזה */
  claimed: number;
  /** הודעות שנשלחו בהצלחה במחזור הזה */
  sent: number;
  /** הודעות שנכשלו במחזור הזה */
  failed: number;
  /** קמפיינים שהסתיימו (status=SENT) במחזור הזה */
  completed: number;
  /** true כשהמחזור נדחה כולו בשל שעות שקט/שבת (לא נתפס ולא נשלח דבר) */
  deferredQuietHours: boolean;
  /** קמפיינים שהוחזרו ל-DRAFT כי התבנית אינה מאושרת או שנוסח ההצעה חסר */
  returnedToDraft: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** נקודת הכניסה — נקראת מה-cron המאוחד */
export async function processCampaigns(): Promise<ProcessCampaignsResult> {
  const deadline = Date.now() + MAX_RUN_MS;
  const now = new Date();
  const result: ProcessCampaignsResult = {
    claimed: 0,
    sent: 0,
    failed: 0,
    completed: 0,
    deferredQuietHours: false,
    returnedToDraft: 0,
  };

  // 0. שעות שקט / שבת — גם לקמפיינים שיווקיים (החלטת בעלים). לא נוגעים בסטטוסים: המחזור פשוט נדחה.
  if (isQuietHour(now) || isShabbat(now)) {
    console.info("[campaigns] שעות שקט — מחזור שליחת הקמפיינים נדחה");
    result.deferredQuietHours = true;
    return result;
  }

  // 1. תפיסת קמפיינים מתוזמנים שהגיע מועדם (claim אטומי מול הרצות מקבילות)
  const due = await prisma.campaign.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: now } },
    select: { id: true },
  });
  // קמפיינים שנתפסו בהרצה הזו: הנעילה שלהם אצלנו (ה-updatedAt הטרי שנכתב בתפיסה לא חוסם אותם)
  const claimedHere = new Set<string>();
  for (const { id } of due) {
    const claim = await prisma.campaign.updateMany({
      where: { id, status: "SCHEDULED" },
      data: { status: "SENDING", sentAt: now },
    });
    result.claimed += claim.count;
    if (claim.count === 1) claimedHere.add(id);
  }

  // 2. עיבוד כל הקמפיינים בשליחה
  const sending = await prisma.campaign.findMany({
    where: { status: "SENDING" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      segmentId: true,
      offerText: true,
      offerLink: true,
      updatedAt: true,
      template: { select: { name: true } },
    },
  });

  for (const campaign of sending) {
    if (Date.now() >= deadline) break;
    // נעילה: רק ריצה אחת מעבדת קמפיין בכל רגע (מונע שליחה כפולה לנמענים בריצות מקבילות)
    if (!claimedHere.has(campaign.id) && !(await acquireCampaignLease(campaign))) continue;
    const outcome = await sendCampaign(campaign, deadline);
    result.sent += outcome.sent;
    result.failed += outcome.failed;
    if (outcome.completed) result.completed += 1;
    if (outcome.returnedToDraft) result.returnedToDraft += 1;
  }

  return result;
}

interface SendableCampaign extends CampaignOffer {
  id: string;
  segmentId: string | null;
  updatedAt: Date;
  template: { name: string } | null;
}

/**
 * מנסה לתפוס נעילה על קמפיין ב-SENDING (16.7c). מחזיר true רק לריצה שזכתה בנעילה.
 * 1. אם `updatedAt` טרי (פחות מ-LEASE_TTL_MS) — ריצה אחרת מעבדת כעת → מדלגים.
 * 2. אחרת: updateMany מותנה ב-(id, status=SENDING, updatedAt=הערך שנקרא) שמעדכן את updatedAt לעכשיו.
 *    count=1 → הנעילה שלנו. ריצה מקבילה שקראה את אותו ערך תקבל count=0 (התנגשות CAS).
 * ללא שינוי סכמה ואין מיגרציה.
 */
async function acquireCampaignLease(campaign: SendableCampaign): Promise<boolean> {
  const observed = campaign.updatedAt;
  const nowMs = Date.now();
  if (nowMs - observed.getTime() < LEASE_TTL_MS) return false;

  const lease = await prisma.campaign.updateMany({
    where: { id: campaign.id, status: "SENDING", updatedAt: observed },
    data: { updatedAt: new Date(nowMs) },
  });
  return lease.count === 1;
}

interface CampaignRunOutcome {
  sent: number;
  failed: number;
  completed: boolean;
  returnedToDraft: boolean;
}

/** שולח את מה שנותר לקמפיין אחד, עד סיום או עד תום תקציב הזמן */
async function sendCampaign(
  campaign: SendableCampaign,
  deadline: number
): Promise<CampaignRunOutcome> {
  // קמפיין ללא סגמנט/תבנית לא ניתן לשליחה — מסמנים כבוטל כדי שלא ייתפס שוב בכל מחזור
  if (!campaign.segmentId || !campaign.template) {
    console.warn(`[campaigns] קמפיין ${campaign.id} חסר סגמנט או תבנית — בוטל`);
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: "CANCELLED" },
    });
    return { sent: 0, failed: 0, completed: false, returnedToDraft: false };
  }

  // תבנית חייבת להיות מאושרת (Meta) ברגע השליחה — אחרת הקמפיין חוזר לטיוטה (בלי שליחה חופשית)
  const dbTemplate = await getTemplateByName(campaign.template.name);
  const resolution = resolveApprovedMarketingTemplate(dbTemplate, campaign);
  if (!resolution.ok) {
    console.warn(`[campaigns] קמפיין ${campaign.id}: ${resolution.error} — הקמפיין הוחזר לטיוטה`);
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: "DRAFT", scheduledAt: null, sentAt: null },
    });
    return { sent: 0, failed: 0, completed: false, returnedToDraft: true };
  }
  const template = resolution.template;

  const { eligible } = await getSegmentRecipients(campaign.segmentId);

  // דילוג על נמענים שכבר קיבלו הודעה מהקמפיין הזה (המשכיות בין מחזורים)
  const alreadyMessaged = await prisma.message.findMany({
    where: {
      sourceType: "campaign",
      sourceId: campaign.id,
      clientId: { not: null },
    },
    select: { clientId: true },
  });
  const doneIds = new Set(alreadyMessaged.map((m) => m.clientId));
  const pending = eligible.filter((c) => !doneIds.has(c.id));

  let sent = 0;
  let failed = 0;
  let stoppedEarly = false;

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    if (Date.now() >= deadline) {
      stoppedEarly = true;
      break;
    }
    const batch = pending.slice(i, i + BATCH_SIZE);
    // הסכמה חוזרת ברגע השליחה: מי שהסיר הסכמה / אורכב מאז חישוב הנמענים — לא מקבל
    const consented = await loadConsentedClientIds(batch.map((r) => r.id));
    const sendable = batch.filter((r) => consented.has(r.id));
    const outcomes = await Promise.all(
      sendable.map((recipient) => sendToRecipient(campaign.id, template, campaign, recipient))
    );
    for (const outcome of outcomes) {
      if (outcome) sent += 1;
      else failed += 1;
    }
    if (i + BATCH_SIZE < pending.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  // ספירה מצטברת של הודעות שנשלחו (לא FAILED) — מעודכנת בכל הרצה
  const sentCount = await prisma.message.count({
    where: {
      sourceType: "campaign",
      sourceId: campaign.id,
      clientId: { not: null },
      status: { not: "FAILED" },
    },
  });
  const failedCount = await prisma.message.count({
    where: {
      sourceType: "campaign",
      sourceId: campaign.id,
      clientId: { not: null },
      status: "FAILED",
    },
  });

  const completed = !stoppedEarly;
  await prisma.campaign.update({
    where: { id: campaign.id },
    data: {
      recipientCount: eligible.length,
      sentCount,
      failedCount,
      ...(completed ? { status: "SENT" } : {}),
    },
  });

  return { sent, failed, completed, returnedToDraft: false };
}

/**
 * מחזיר את מזהי הלקוחות שעדיין מסכימים לדיוור שיווקי ברגע הקריאה
 * (לא מאורכבים, marketingConsentChannel !== none). מזהה שנמחק מהמסד מוחרג גם הוא.
 */
async function loadConsentedClientIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await prisma.client.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true, marketingConsentChannel: true },
  });
  return new Set(
    rows
      .filter((row) => row.status !== "archived" && row.marketingConsentChannel !== "none")
      .map((row) => row.id)
  );
}

/** יוצר Message לנמען ושולח את תבנית השיווק המאושרת. מחזיר true בהצלחה, false בכישלון. */
async function sendToRecipient(
  campaignId: string,
  template: ResolvedMarketingTemplate,
  offer: CampaignOffer,
  recipient: CampaignRecipient
): Promise<boolean> {
  // ערכים אמיתיים בלבד: firstName (או "לקוחה יקרה" כשחסר), offerText, offerLink
  const values = buildCampaignValues(recipient.firstName, offer);

  const message = await prisma.message.create({
    data: {
      clientId: recipient.id,
      channel: "whatsapp",
      templateId: template.contentSid,
      content: { ...values },
      direction: "outbound",
      status: "PENDING",
      sourceType: "campaign",
      sourceId: campaignId,
    },
  });

  try {
    await sendMarketingTemplate({
      to: recipient.phone,
      messageId: message.id,
      template,
      values,
    });
    return true;
  } catch {
    await prisma.message.update({
      where: { id: message.id },
      data: { status: "FAILED", errorCode: "send_failed", errorMessage: "שליחת ההודעה נכשלה" },
    });
    return false;
  }
}
