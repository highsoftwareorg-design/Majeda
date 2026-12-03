"use server";

/**
 * Server Action: שליחת טופס "השארת פרטים" מדף הנחיתה (משימה 2.7, הקשחה 18.4).
 *
 * יוצר רשומת `Client` חדשה לפי מספר טלפון, או מטפל בלקוח/ה קיימ/ת **בלי לדרוס**
 * את פרטיה (שם, הערה, מקור, טיפול מבוקש). ללא שליחת WhatsApp/אימייל בפועל
 * (תחום נפרד). ולידציה מתבצעת שוב כאן בצד השרת באמצעות אותה לוגיקה המשותפת
 * ב-`lib/validations/contact.ts`.
 *
 * כללים (18.4):
 * - honeypot: שדה `website` שמולא → הצלחה מדומה (`{ ok:true }`) בלי שום פעולת DB.
 * - אורך/טיפוסים נבדקים אחרי trim ונדחים (ללא חיתוך שקט).
 * - לקוח/ה קיימ/ת לא מתעדכנים בשום שדה פרטי. הסכמה לשיווק מעודכנת רק כשאין
 *   הסכמה קודמת (`none`) וה-checkbox מסומן; הסכמה קיימת לעולם לא מורדת/מאופסת.
 * - תשובת ההצלחה זהה לקיים ולחדש (ללא הבחנה, כדי שלא ניתן יהיה לבדוק קיום טלפון).
 * - הגבלת קצב לפי IP (best-effort, בזיכרון התהליך; ראו `lib/security/rate-limit.ts`).
 *
 * הערה (פרטיות — §11, הנחיות הארגון): אין להדפיס ללוג (console.log)
 * שם/טלפון/הערה של לקוחה אמיתית או מדומה. שגיאות מדווחות ללא פרטי PII.
 */

import { headers } from "next/headers";
import { prisma } from "@/lib/db/prisma";
import { getClientIp } from "@/lib/consent/audit-ip";
import { createRateLimiter } from "@/lib/security/rate-limit";
import {
  validateContactForm,
  isContactFormValid,
  isHoneypotFilled,
  normalizeContactFormValues,
  normalizeIsraeliPhone,
  type ContactFormValues,
} from "@/lib/validations/contact";

export type SubmitContactFormResult =
  | { ok: true }
  | { ok: false; message: string };

const VALIDATION_MESSAGE = "נא לתקן את השדות המסומנים ולנסות שוב.";
const SAVE_ERROR_MESSAGE = "אירעה שגיאה בשליחת הפרטים. נא לנסות שוב מאוחר יותר.";
const RATE_LIMIT_MESSAGE = "נשלחו יותר מדי בקשות. נא לנסות שוב מאוחר יותר.";

/** 5 בקשות תקינות ל-10 דקות לכל IP (best-effort; מונה נפרד לכל מופע). */
const contactRateLimiter = createRateLimiter({
  limit: 5,
  windowMs: 10 * 60 * 1000,
});

/**
 * הטופס בדף הנחיתה אוסף שם מלא בשדה אחד, אך מודל ה-`Client` (משימה 3.1)
 * דורש שם פרטי ושם משפחה בנפרד (SRS §3/§12.1). מפצלים לפי הרווח הראשון —
 * אם לא הוזן שם משפחה, הוא נשמר כמחרוזת ריקה.
 */
function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const trimmed = fullName.trim();
  const spaceIndex = trimmed.indexOf(" ");

  if (spaceIndex === -1) {
    return { firstName: trimmed, lastName: "" };
  }

  return {
    firstName: trimmed.slice(0, spaceIndex).trim(),
    lastName: trimmed.slice(spaceIndex + 1).trim(),
  };
}

/** IP הלקוח לצורך הגבלת קצב; `null` אם לא ניתן לקבוע (למשל פיתוח מקומי). */
async function readClientIp(): Promise<string | null> {
  try {
    return getClientIp(await headers());
  } catch {
    return null;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * לקוח/ה קיימ/ת: מעדכנים **רק** את הסכמה לשיווק, ורק מ-`none` להסכמה חדשה.
 * בכל מקרה אחר אין כתיבה כלל (לא דורסים פרטים, ערוץ קיים או חותמת).
 */
async function applyConsentUpgrade(
  existing: { id: string; marketingConsentChannel: string },
  marketingConsent: boolean
): Promise<void> {
  if (!marketingConsent || existing.marketingConsentChannel !== "none") return;

  await prisma.client.update({
    where: { id: existing.id },
    data: {
      marketingConsentChannel: "landing_page",
      marketingConsentAt: new Date(),
    },
  });
}

async function saveLead(values: ContactFormValues): Promise<void> {
  const phone = normalizeIsraeliPhone(values.phone);

  const existing = await prisma.client.findUnique({
    where: { phone },
    select: { id: true, marketingConsentChannel: true },
  });
  if (existing) {
    await applyConsentUpgrade(existing, values.marketingConsent);
    return;
  }

  // "טיפול מבוקש" מגיע כעת כשם טיפול מתפריט השירותים הסטטי (TREATMENT_MENU), ולא כמזהה
  // Treatment ב-DB. לכן איננו שומרים אותו בשדה ה-FK requestedTreatmentId (נשאר null עבור
  // לידים מהנחיתה), אלא מוסיפים אותו לראש ההערה כך שהקליניקה רואה מה הלקוחה ביקשה.
  const { firstName, lastName } = splitFullName(values.name);
  const selectedTreatment =
    values.treatmentId && values.treatmentId !== "other" ? values.treatmentId : null;
  const note =
    [selectedTreatment ? `טיפול מבוקש: ${selectedTreatment}` : null, values.note || null]
      .filter(Boolean)
      .join("\n") || null;

  try {
    await prisma.client.create({
      data: {
        phone,
        firstName,
        lastName,
        note,
        requestedTreatmentId: null,
        marketingConsentChannel: values.marketingConsent ? "landing_page" : "none",
        marketingConsentAt: values.marketingConsent ? new Date() : null,
        source: "landing_page",
      },
    });
  } catch (error) {
    // מירוץ: לקוח/ה באותו טלפון נוצר/ה בין הבדיקה ליצירה — מטפלים כקיימ/ת
    if (!isUniqueViolation(error)) throw error;

    const raced = await prisma.client.findUnique({
      where: { phone },
      select: { id: true, marketingConsentChannel: true },
    });
    if (raced) {
      await applyConsentUpgrade(raced, values.marketingConsent);
    }
  }
}

export async function submitContactForm(
  input: ContactFormValues
): Promise<SubmitContactFormResult> {
  // honeypot: נבדק לפני הכול, והתשובה זהה להצלחה אמיתית (ללא פעולת DB)
  if (isHoneypotFilled(input)) {
    return { ok: true };
  }

  const values = normalizeContactFormValues(input);
  if (!values) {
    return { ok: false, message: VALIDATION_MESSAGE };
  }

  const errors = validateContactForm(values);
  if (!isContactFormValid(errors)) {
    return { ok: false, message: VALIDATION_MESSAGE };
  }

  const ip = await readClientIp();
  if (ip !== null && !contactRateLimiter.hit(ip)) {
    return { ok: false, message: RATE_LIMIT_MESSAGE };
  }

  try {
    await saveLead(values);
    return { ok: true };
  } catch {
    return { ok: false, message: SAVE_ERROR_MESSAGE };
  }
}
