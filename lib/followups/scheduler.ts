/**
 * lib/followups/scheduler.ts
 * Tasks 8.5 / 8.6 — עיבוד מעקבים (FR-FU-03, FR-FU-04).
 * Task 16.7 — חסינות כפילות (ללא שינוי סכמה/מיגרציה).
 *
 * נקרא מה-handler המאוחד היחיד: app/api/cron/run/route.ts (Vercel Hobby = cron אחד בלבד).
 *
 * לכל FollowUp בסטטוס PENDING שהגיע מועדו:
 *   1. recipientType = client | both → שליחת WhatsApp ללקוח/ה (פעם אחת בלבד — לפי messageId).
 *      - מחוץ לשעות (quiet hours / שבת) → נדחה למחזור הבא.
 *      - תבנית שיווקית (MARKETING) ללקוח/ה ללא הסכמה לדיוור → לא נשלחת.
 *      - שליחה דרך sendTemplatedMessage (14.6): ללא תבנית מאושרת ומחוץ לחלון → FAILED, והמעקב נשאר PENDING
 *        לניסיון במחזור הבא (לא מסומן SENT).
 *      - 17.7: אחרי 3 כשלונות (retry-cap.ts) לא נוצרת Message חדשה והמעקב נשאר PENDING (דילוג בלבד).
 *      - 16.7 (בדיקה מוקדמת): קיימת הודעה "חיה" (לא FAILED) למעקב → לא שולחים שוב; מקשרים את messageId
 *        להודעה הקיימת ומסמנים את חלק הלקוח/ה כהושלם.
 *      - 16.7 (אימות לאחר היצירה): נוצרת Message PENDING ואז נטענת ההודעה החיה הראשונה לפי (createdAt, id).
 *        רק הזוכה ממשיך לשליחה; מפסיד מסמן את ההודעה שלו FAILED (`duplicate_run`) ולא שולח.
 *   2. recipientType = admin | both → יצירת AdminTask (רק אם אין כבר משימה OPEN למעקב).
 *      - 16.7: אחרי היצירה נטענת המשימה OPEN הראשונה לפי (createdAt, id); אם זו לא החדשה — המשימה
 *        החדשה נמחקת (רק השורה של הריצה הנוכחית) ולא נספרת ב-adminTasksCreated.
 *   3. עדכון סטטוס: admin → SENT; both → SENT לאחר שהחלק של הלקוח הושלם.
 *
 * ── הגנה ללא מיגרציה (16.7) ───────────────────────────────────────────────────────────
 * אין unique חלקי על Message(sourceType, sourceId) ואין unique על AdminTask(followUpId) במסד, ולכן:
 *   - ריצות עוקבות (כולל ריצה חוזרת של cron-job.org): מוגנות לחלוטין על ידי הבדיקה המוקדמת
 *     (הודעה חיה / משימה OPEN קיימת) ועל ידי messageId שנשמר במעקב.
 *   - ריצות מקבילות: הכרעה דטרמיניסטית לפי (createdAt, id) אחרי היצירה — כל הריצות רואות את אותה קבוצת
 *     שורות ולכן מסכימות על זוכה אחד. **שארית סיכון (מתועדת ב-Notes/Risks §16.7):** אם ריצה A בדקה את
 *     הקבוצה לפני שריצה B יצרה שורה שחותמה זמן קודם לשורה של A (חלון של מילישניות), שתי הריצות יכולות
 *     לשלוח. מיגרציה של unique חלקי היא הפתרון המלא (החלטת בעלים).
 *   - שליחה שנכשלה (FAILED) אינה חוסמת ניסיון חוזר — כמו קודם (14.6).
 *   - 17.8 (mock, WHATSAPP_MODE !== "real"): הודעת MOCK נרשמת ביומן בלבד — לא נקבע messageId, לא מסומן SENT
 *     (clientDone=false), ולא נבדקת תקרת FAILED. הבדיקה המוקדמת סופרת MOCK (שורה אחת לכל מעקב, בלי הצפה).
 *     ב-real מתעלמים מ-MOCK (מעבר mock→real לא נחסם).
 *
 * פרטיות: אין לוגים של טלפון, שמות או תוכן הודעות.
 */

import { prisma } from '@/lib/db/prisma';
import { isQuietHour, isShabbat } from '@/lib/whatsapp/quiet-hours';
import { sendTemplatedMessage } from '@/lib/whatsapp/send-with-template';
import { clientNameOrFallback, stripLeadingTreatmentWord } from '@/lib/whatsapp/template-values';
import { hasReachedFailedCap, logCapSkips } from '@/lib/whatsapp/retry-cap';
import { isRealMode } from '@/lib/whatsapp/mode';
import { CANCELED_STATUS, RESTORED_STATUS } from '@/lib/pending-messages/constants';

/** תבנית ברירת המחדל לתזכורת מעקב אחרי טיפול (UTILITY). */
const DEFAULT_FOLLOWUP_TEMPLATE = 'post_treatment_followup';
/** קוד ומסר קבועים להודעה שהפסידה במירוץ מול ריצה מקבילה (נשמרים ב-Message; ללא PII). */
export const DUPLICATE_RUN_CODE = 'duplicate_run';
export const DUPLICATE_RUN_MESSAGE = 'ריצה מקבילה כבר יצרה הודעה למעקב זה';

export interface ProcessFollowUpsResult {
  sentToClient: number;
  adminTasksCreated: number;
  skipped: number;
  /** 17.8: מספר הודעות שנרשמו ביומן MOCK (במצב mock בלבד; sentToClient=0). */
  mocked: number;
}

/**
 * ההודעה החיה (לא FAILED) הראשונה שנוצרה עבור מעקב — לפי (createdAt, id).
 * משמשת גם לבדיקה המוקדמת (קיימת הודעה?) וגם להכרעת המירוץ אחרי היצירה.
 * 21.5: שורות ביטול (CANCELED) ושחזור (RESTORED) אינן "הודעה חיה" — לא חוסמות ולא מקושרות כ-messageId.
 */
async function findLiveFollowUpMessage(followUpId: string): Promise<{ id: string } | null> {
  // 17.8: ב-real מתעלמים גם מ-MOCK (הודעת יומן ישנה לא תחסום שליחה אמיתית)
  // 21.5: ב-real ובמצב mock מתעלמים מ-CANCELED ו-RESTORED
  const excluded = isRealMode()
    ? ['FAILED', 'MOCK', CANCELED_STATUS, RESTORED_STATUS]
    : ['FAILED', CANCELED_STATUS, RESTORED_STATUS];
  return prisma.message.findFirst({
    where: {
      sourceType: 'follow_up',
      sourceId: followUpId,
      direction: 'outbound',
      status: { notIn: excluded },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
}

/** המשימה הפתוחה הראשונה למעקב — לפי (createdAt, id). */
async function findOpenAdminTask(followUpId: string): Promise<{ id: string } | null> {
  return prisma.adminTask.findFirst({
    where: { followUpId, status: 'OPEN' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
}

export async function processFollowUps(): Promise<ProcessFollowUpsResult> {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + 60 * 60 * 1000); // עד שעה קדימה

  // מעקבים ממתינים שהגיע מועדם (כולל מעקבים שפספסו מחזור קודם בגלל שעות שקט)
  const pendingFollowUps = await prisma.followUp.findMany({
    where: {
      status: 'PENDING',
      scheduledDate: { lte: windowEnd },
    },
    include: {
      client: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          marketingConsentChannel: true,
        },
      },
      rule: {
        select: {
          recipientType: true,
          clientTemplateId: true,
          adminNote: true,
          treatment: { select: { name: true } },
        },
      },
    },
  });

  let sentToClient = 0;
  let adminTasksCreated = 0;
  let skipped = 0;
  let capSkipped = 0;
  let mocked = 0;
  const mock = !isRealMode();

  for (const followUp of pendingFollowUps) {
    const { client, rule } = followUp;

    // מעקב ידני (ללא כלל) — אין פעולה אוטומטית
    if (!rule) {
      skipped++;
      continue;
    }

    const wantsClient = rule.recipientType === 'client' || rule.recipientType === 'both';
    const wantsAdmin = rule.recipientType === 'admin' || rule.recipientType === 'both';

    // ── חלק הלקוח/ה ─────────────────────────────────────────────────────────
    // clientDone = אין עוד מה לעשות בצד הלקוח (נשלח כבר, או לא רלוונטי)
    let clientDone = true;

    if (wantsClient && !followUp.messageId) {
      if (!client.phone) {
        // אין טלפון — לא ניתן לשלוח; מדלגים בלי לשנות סטטוס
        skipped++;
        clientDone = rule.recipientType === 'both';
      } else {
        // 16.7 — בדיקה מוקדמת: כבר קיימת הודעה חיה למעקב (ריצה קודמת או מקבילה) → לא שולחים שוב
        const existing = await findLiveFollowUpMessage(followUp.id);
        if (existing) {
          // 17.8 (mock): לא מקשרים messageId ולא מסמנים הושלם — המעקב נשאר PENDING ביומן בלבד
          if (!mock) {
            await prisma.followUp.update({
              where: { id: followUp.id },
              data: { messageId: existing.id },
            });
          }
          skipped++;
          clientDone = !mock;
        } else {
          const templateName = rule.clientTemplateId ?? DEFAULT_FOLLOWUP_TEMPLATE;
          const template = await prisma.whatsAppTemplate.findUnique({
            where: { name: templateName },
            select: { category: true },
          });
          const isMarketing = template?.category === 'MARKETING';

          if (isMarketing && client.marketingConsentChannel === 'none') {
            // הודעה שיווקית ללא הסכמה לדיוור — לא נשלחת
            skipped++;
            clientDone = rule.recipientType === 'both';
          } else if (isQuietHour(now) || isShabbat(now)) {
            skipped++;
            clientDone = false;
          } else if (!mock && (await hasReachedFailedCap({ sourceType: 'follow_up', sourceId: followUp.id }))) {
            // 17.7: תקרת 3 כשלונות — בלי Message חדש; המעקב נשאר PENDING (ללא שורות נוספות)
            capSkipped++;
            skipped++;
            clientDone = false;
          } else {
            try {
              const message = await prisma.message.create({
                data: {
                  clientId: client.id,
                  channel: 'whatsapp',
                  templateId: templateName,
                  content: { followUpId: followUp.id },
                  direction: 'outbound',
                  status: 'PENDING',
                  sourceType: 'follow_up',
                  sourceId: followUp.id,
                },
              });

              // 16.7 — אימות לאחר היצירה: רק ההודעה החיה הראשונה ממשיכה לשליחה
              // (ללא שורה זוכה מהמסד — נחשבת ההודעה שלנו; בפועל ההודעה שלנו תמיד חיה כאן).
              const winner = await findLiveFollowUpMessage(followUp.id);
              const winnerId = winner?.id ?? message.id;

              if (winnerId !== message.id) {
                // מפסידים: הודעה שלנו מסומנת FAILED ולא נשלחת; הזוכה ישלים ויקשר את המעקב
                await prisma.message.updateMany({
                  where: { id: message.id, status: 'PENDING' },
                  data: { status: 'FAILED', errorCode: DUPLICATE_RUN_CODE, errorMessage: DUPLICATE_RUN_MESSAGE },
                });
                skipped++;
                clientDone = false;
              } else {
                const result = await sendTemplatedMessage({
                  to: client.phone,
                  templateName,
                  values: {
                    firstName: clientNameOrFallback(client.firstName),
                    treatment: stripLeadingTreatmentWord(rule.treatment?.name ?? ''),
                  },
                  messageId: message.id,
                  clientId: client.id,
                });

                if (mock) {
                  // 17.8 (mock): שורת יומן MOCK בלבד — בלי messageId ובלי SENT (המעקב נשאר PENDING)
                  if (result.ok) mocked++;
                  else skipped++;
                  clientDone = false;
                } else if (result.ok) {
                  await prisma.followUp.update({
                    where: { id: followUp.id },
                    data: { messageId: message.id },
                  });
                  sentToClient++;
                } else {
                  // לא נשלח (למשל אין תבנית מאושרת עדיין) — נשאר PENDING ונבדק שוב במחזור הבא
                  skipped++;
                  clientDone = false;
                }
              }
            } catch (err) {
              console.error('Follow-up send error:', err);
              skipped++;
              clientDone = false;
            }
          }
        }
      }
    }

    // ── חלק האדמין ──────────────────────────────────────────────────────────
    if (wantsAdmin) {
      // מניעת כפילות: לא יוצרים משימה חדשה אם כבר יש משימה פתוחה למעקב
      const openTask = await findOpenAdminTask(followUp.id);
      if (!openTask) {
        const task = await prisma.adminTask.create({
          data: {
            followUpId: followUp.id,
            clientId: client.id,
            status: 'OPEN',
          },
        });

        // 16.7 — אימות לאחר היצירה: נשמרת רק המשימה OPEN הראשונה; כפילות מקבילה נמחקת
        const winner = await findOpenAdminTask(followUp.id);
        const winnerId = winner?.id ?? task.id;
        if (winnerId === task.id) {
          adminTasksCreated++;
        } else {
          try {
            await prisma.adminTask.delete({ where: { id: task.id } });
          } catch {
            // נשארת כפילות (נדיר) — לא מפילים את המחזור; לא נספרת כמשימה חדשה
            console.warn('[followups/scheduler] לא ניתן למחוק משימה כפולה שנוצרה במקביל');
          }
        }
      }
    }

    // ── עדכון סטטוס ─────────────────────────────────────────────────────────
    // admin-only: המשימה נוצרה/קיימת → המעקב טופל מצד המערכת.
    // client / both: רק לאחר שחלק הלקוח/ה הושלם (נשלח, או לא רלוונטי).
    const shouldMarkSent = rule.recipientType === 'admin' ? wantsAdmin : clientDone;

    if (shouldMarkSent) {
      await prisma.followUp.update({
        where: { id: followUp.id },
        data: { status: 'SENT' },
      });
    }
  }

  logCapSkips(capSkipped);
  return { sentToClient, adminTasksCreated, skipped, mocked };
}
