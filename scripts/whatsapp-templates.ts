/**
 * scripts/whatsapp-templates.ts
 * Task 14.3 — CLI לתבניות WhatsApp (Twilio Content API).
 *
 * פקודות:
 *   create [name]                  — יוצר Content ב-Twilio ושומר contentSid (NOT_SUBMITTED). ללא הגשה.
 *   submit <name> --confirm-submit — מגיש לאישור Meta. פעולה חיצונית ומחייבת: ללא הדגל לא מתבצעת קריאה.
 *   sync [name]                    — קורא סטטוס אישור מ-Twilio (GET בלבד) ומעדכן ב-DB.
 *
 * הרצה (משתני סביבה מ-.env.local, כמו שאר סקריפטי הפרויקט):
 *   npx dotenv -e .env.local -- npx tsx scripts/whatsapp-templates.ts create
 *
 * הערה: `tsx` אינו תלות של הפרויקט ולא נוסף במשימה זו (אין תלויות חדשות). יש להחליט על
 * מריץ TypeScript לסקריפטים לפני השימוש (ראו Notes/Risks ב-PLAN.md).
 *
 * פרטיות: הפלט מכיל שם תבנית, contentSid וקוד שגיאה בלבד. אין מספרי טלפון ואין ערכי משתנים.
 */

import { prisma } from "@/lib/db/prisma";
import { TEMPLATE_DEFINITIONS, getTemplateDefinition } from "@/lib/whatsapp/template-definitions";
import {
  createAndStoreContentTemplate,
  submitStoredTemplateForApproval,
  syncApprovalStatus,
} from "@/lib/whatsapp/content-api";
import { getTemplateByName, listTemplatesWithContentSid } from "@/lib/whatsapp/template-lookup";

const USAGE = [
  "שימוש:",
  "  whatsapp-templates create [name]",
  "  whatsapp-templates submit <name> --confirm-submit",
  "  whatsapp-templates sync [name]",
].join("\n");

const CONFIRM_FLAG = "--confirm-submit";

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "שגיאה לא ידועה";
}

async function cmdCreate(name: string | undefined): Promise<number> {
  const defs = name
    ? [getTemplateDefinition(name)].filter((d): d is NonNullable<typeof d> => d !== undefined)
    : [...TEMPLATE_DEFINITIONS];
  if (defs.length === 0) {
    console.error(`תבנית "${name}" אינה מוגדרת ב-template-definitions`);
    return 1;
  }

  let failures = 0;
  for (const def of defs) {
    try {
      const { contentSid } = await createAndStoreContentTemplate(def);
      console.log(`נוצרה: ${def.name} (contentSid=${contentSid}) — סטטוס NOT_SUBMITTED, לא הוגשה`);
    } catch (err) {
      failures++;
      console.error(`נכשל: ${def.name} — ${errorText(err)}`);
    }
  }
  return failures === 0 ? 0 : 1;
}

async function cmdSubmit(name: string | undefined, confirmed: boolean): Promise<number> {
  if (!confirmed) {
    // חשוב: בלי הדגל לא מתבצעת שום קריאה (לא ל-DB ולא ל-Twilio).
    console.log("הגשה ל-Meta מחייבת אישור בעלים");
    console.log(`להגשה מפורשת הריצו שוב עם ${CONFIRM_FLAG}. לא בוצעה הגשה.`);
    return 1;
  }
  if (!name) {
    console.error(`חסר שם תבנית.\n${USAGE}`);
    return 1;
  }
  try {
    const result = await submitStoredTemplateForApproval(name, { ownerConfirmed: true });
    console.log(`הוגשה לאישור: ${name} — סטטוס ${result.approvalStatus}`);
    return 0;
  } catch (err) {
    console.error(`הגשה נכשלה: ${name} — ${errorText(err)}`);
    return 1;
  }
}

async function cmdSync(name: string | undefined): Promise<number> {
  let targets: { name: string; contentSid: string | null }[];
  if (name) {
    const tpl = await getTemplateByName(name);
    if (!tpl) {
      console.error(`תבנית "${name}" לא נמצאה`);
      return 1;
    }
    targets = [{ name: tpl.name, contentSid: tpl.contentSid }];
  } else {
    targets = (await listTemplatesWithContentSid()).map((t) => ({
      name: t.name,
      contentSid: t.contentSid,
    }));
  }

  let failures = 0;
  for (const t of targets) {
    if (!t.contentSid) continue;
    try {
      const result = await syncApprovalStatus(t.contentSid);
      const status = result.approvalStatus ?? "לא זוהה סטטוס (ללא שינוי)";
      console.log(`סונכרן: ${t.name} — ${status}`);
    } catch (err) {
      failures++;
      console.error(`סנכרון נכשל: ${t.name} — ${errorText(err)}`);
    }
  }
  if (targets.length === 0) console.log("אין תבניות עם contentSid לסנכרון");
  return failures === 0 ? 0 : 1;
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  const confirmed = rest.includes(CONFIRM_FLAG);
  const positional = rest.filter((arg) => !arg.startsWith("--"));
  const name = positional[0];

  switch (command) {
    case "create":
      return cmdCreate(name);
    case "submit":
      return cmdSubmit(name, confirmed);
    case "sync":
      return cmdSync(name);
    default:
      console.error(USAGE);
      return 1;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    console.error(`שגיאה: ${errorText(err)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
