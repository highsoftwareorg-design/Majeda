/**
 * POST /api/sign/[token]/submit — שמירת חתימה, Audit trail ומניעת שימוש כפול בטוקן
 * משימה 7.7 (FR-CF-07).
 *
 * אינו דורש authentication — הטוקן הוא עצמו אמצעי הזיהוי החד-פעמי.
 * לאחר חתימה מוצלחת, הרשומה מסומנת כחתומה (signedAt !== null) ואין אפשרות לחתום שוב.
 */

import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { saveConsentPdf } from '@/lib/consent/storage';
import { validateSubmission } from '@/lib/consent/validate-submission';
import { computeAuditHash } from '@/lib/consent/audit-hash';
import { getAuditDevice, getClientIp } from '@/lib/consent/audit-ip';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  try {
    // גוף לא תקין (JSON שבור) — בקשה לא תקינה, ללא נתונים שנשמרים
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'בקשה לא תקינה' }, { status: 400 });
    }

    // שלב 1: מציאת רשומת החתימה לפי הטוקן (+ תבנית ותאריך לידה לולידציה)
    const consent = await prisma.signedConsent.findFirst({
      where: { signingToken: token },
      include: {
        template: true,
        client: { select: { birthDate: true } },
      },
    });

    if (!consent) {
      return NextResponse.json(
        { error: 'קישור החתימה לא נמצא' },
        { status: 410 }
      );
    }

    // שלב 2: בדיקה שלא נחתם כבר
    if (consent.signedAt) {
      return NextResponse.json(
        { error: 'הטופס כבר נחתם' },
        { status: 410 }
      );
    }

    // שלב 3: בדיקת תוקף הטוקן
    if (
      consent.signingTokenExpiresAt &&
      consent.signingTokenExpiresAt < new Date()
    ) {
      return NextResponse.json(
        { error: 'הקישור פג תוקף' },
        { status: 410 }
      );
    }

    // שלב 4: ולידציה בצד שרת (משימה 18.1) — נשמרים רק הערכים המנוקים מ-`validated.data`
    const validated = validateSubmission({
      body,
      templateFields: consent.template.fields,
      birthDate: consent.client.birthDate,
      now: new Date(),
    });
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }
    const { fieldValues, signatureClientData, guardianName, guardianIdNumber } =
      validated.data;

    // שלב 5: חישוב Audit Trail
    const signedAt = new Date();
    const auditIp = getClientIp(req.headers);
    const auditDevice = getAuditDevice(req.headers);

    // hash גרסה 2 של תוכן הטופס בעת החתימה — לצורכי אימות שלמות (ראו audit-hash.ts)
    // חתימת מטפלת אינה נאספת במסלול הציבורי — נשמרת תמיד null (ראו §18 Notes, החלטה 2)
    const { hash: auditHash } = computeAuditHash({
      signedConsentId: consent.id,
      templateId: consent.templateId,
      templateVersion: consent.templateVersion,
      templateFields: consent.template.fields,
      fieldValues,
      signatureClientData,
      signatureTherapistData: null,
      guardianName,
      guardianIdNumber,
      signedAt,
    });

    // שלב 6: חתימה אטומית — רק בקשה אחת מצליחה לעבור מ-"לא נחתם" ל-"נחתם" (משימה 18.2, א').
    // בקשות מקבילות עם אותו טוקן: אחת מקבלת count=1, השאר count=0 → 409.
    // `OR` על תפוגה: טוקן ללא תאריך תפוגה נחשב תקף (כמו בשלב 3 ובהתנהגות הקיימת).
    const claim = await prisma.signedConsent.updateMany({
      where: {
        id: consent.id,
        signingToken: token,
        signedAt: null,
        OR: [
          { signingTokenExpiresAt: null },
          { signingTokenExpiresAt: { gt: signedAt } },
        ],
      },
      data: {
        fieldValues,
        signatureClientData,
        signatureTherapistData: null,
        guardianName,
        guardianIdNumber,
        auditIp,
        auditDevice,
        auditHash,
        signedAt,
      },
    });

    if (claim.count === 0) {
      return NextResponse.json(
        { error: 'הטופס כבר נחתם' },
        { status: 409 }
      );
    }

    // שלב 7: יצירת PDF ושמירה באחסון — משימה 7.8 (FR-CF-08)
    // רץ אחרי שליחת התגובה (לא מעכב את החתימה) אך בתוך `after()` של Next — ב-Vercel
    // פונקציה serverless מוקפאת מיד אחרי התגובה, ו-fire-and-forget רגיל נקטע/מתעורר
    // בבקשה אחרת עם חיבור DB מת (P1001) ⇒ pdfStorageKey נשאר null. `after()` משאיר
    // את הפונקציה חיה עד שהעבודה מסתיימת. רץ רק אחרי שהחתימה נתפסה בהצלחה (18.2).
    const signedConsentId = consent.id;
    after(async () => {
      try {
        await saveConsentPdf(signedConsentId);
      } catch (err) {
        console.error('[Consent PDF] PDF generation/storage failed:', err);
      }
    });

    return NextResponse.json({ ok: true, signedConsentId });
  } catch (error) {
    console.error('Error submitting consent:', error);
    return NextResponse.json({ error: 'שגיאה פנימית' }, { status: 500 });
  }
}
