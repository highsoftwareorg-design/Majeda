/**
 * עמוד חתימה על טופס הסכמה (משימה 7.6, FR-CF-04, FR-CF-05).
 *
 * עמוד ציבורי (ללא צורך בהתחברות) שמציג את טופס ההסכמה לחתימה דיגיטלית.
 * הגישה מאובטחת בטוקן חד-פעמי שנשלח ללקוח/ה דרך WhatsApp (משימה 7.4).
 *
 * Server Component — SSR לאימות הטוקן ולשליפת נתונים.
 * הטיפול בחתימה עצמה (שמירה, PDF, audit) — משימה 7.7.
 *
 * הקשחה (משימה 18.3): עמוד ציבורי שאינו מיועד לאינדוקס, ללא referrer ללא מטמון.
 * לפני החתימה נחשף רק המינימום: שם פרטי (לא שם משפחה), תאריך לידה לחישוב
 * `isMinor` בשרת בלבד (לא נשלח לרכיב), וטיפול/תאריך תור. לא נשלחים טלפון או מזהה לקוח/ה.
 * כותרות HTTP (`Cache-Control`, `X-Robots-Tag`, `Referrer-Policy`) לנתיב זה מוגדרות
 * ב-`next.config.ts` (משימה 18.9).
 */

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { SignConsentForm } from "@/components/consent/SignConsentForm";
import { isMinor } from "@/lib/consent/is-minor";

interface PageProps {
  params: Promise<{ token: string }>;
}

/** כותרת ניטרלית: ללא שם לקוח/ה, כדי שלא תופיע בהיסטוריית דפדפן/תצוגות מקדימות. */
export const metadata: Metadata = {
  title: "חתימה על טופס הסכמה",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function SigningPage({ params }: PageProps) {
  const { token } = await params;

  // שליפת רשומת ה-SignedConsent לפי הטוקן (צמצום PII: שם פרטי + תאריך לידה בלבד)
  const consent = await prisma.signedConsent.findUnique({
    where: { signingToken: token },
    include: {
      client: {
        select: {
          firstName: true,
          birthDate: true,
        },
      },
      template: true,
      appointment: {
        include: {
          treatment: true,
        },
      },
    },
  });

  // טוקן לא קיים
  if (!consent) return notFound();

  // הטופס כבר נחתם
  if (consent.signedAt) {
    return (
      <div
        dir="rtl"
        className="min-h-screen flex items-center justify-center p-6 bg-gray-50"
      >
        <div className="text-center bg-white rounded-xl shadow-sm border border-gray-200 p-10 max-w-md w-full">
          <div
            className="text-green-500 text-6xl mb-4"
            aria-hidden="true"
          >
            ✓
          </div>
          <h1 className="text-2xl font-bold text-green-700 mb-2">
            הטופס כבר נחתם
          </h1>
          <p className="text-gray-600">
            תודה! חתימתך נשמרה בהצלחה.
          </p>
          <p className="text-sm text-gray-400 mt-4">
            ניתן לסגור דף זה.
          </p>
        </div>
      </div>
    );
  }

  // הטוקן פג תוקף
  if (
    consent.signingTokenExpiresAt &&
    consent.signingTokenExpiresAt < new Date()
  ) {
    return (
      <div
        dir="rtl"
        className="min-h-screen flex items-center justify-center p-6 bg-gray-50"
      >
        <div className="text-center bg-white rounded-xl shadow-sm border border-gray-200 p-10 max-w-md w-full">
          <div
            className="text-red-400 text-6xl mb-4"
            aria-hidden="true"
          >
            ⏱
          </div>
          <h1 className="text-2xl font-bold text-red-700 mb-2">
            הקישור פג תוקף
          </h1>
          <p className="text-gray-600">
            קישור החתימה תקף ל-72 שעות בלבד.
          </p>
          <p className="text-sm text-gray-500 mt-2">
            יש לפנות לקליניקה לקבלת קישור חדש.
          </p>
        </div>
      </div>
    );
  }

  // רק שם פרטי נשלח לרכיב הלקוח (ללא שם משפחה)
  const clientFirstName = consent.client.firstName.trim();

  // אותו חישוב גיל שבשרת (lib/consent/validate-submission.ts) — משותף ב-lib/consent/is-minor.ts.
  // רק הערך הבוליאני נשלח לרכיב; תאריך הלידה עצמו לא יוצא מהשרת.
  const minor = isMinor(consent.client.birthDate);

  // שדות הטופס מה-JSON (נשמרו בתבנית)
  // JSON מ-Prisma מוחזר כ-JsonValue — ה-cast בטוח כי ConsentTemplateEditor שומר בדיוק
  // את המבנה הזה (id, type, label, required) ב-7.2.
  const rawFields = Array.isArray(consent.template.fields)
    ? (consent.template.fields as unknown[])
    : [];

  const fields = rawFields
    .filter(
      (f): f is { id: string; type: "text" | "boolean" | "checkbox" | "signature"; label: string; required?: boolean } =>
        typeof f === "object" &&
        f !== null &&
        typeof (f as Record<string, unknown>).id === "string" &&
        typeof (f as Record<string, unknown>).type === "string" &&
        typeof (f as Record<string, unknown>).label === "string"
    );

  const treatmentName =
    consent.appointment?.treatment?.name ?? null;

  const appointmentTime =
    consent.appointment?.startTime?.toISOString() ?? null;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-gray-50 py-10 px-4"
    >
      <div className="max-w-2xl mx-auto flex flex-col gap-6">
        {/* כותרת */}
        <header className="text-center">
          {/* לוגו מינימלי */}
          <p className="text-sm text-gray-400 mb-1 font-medium tracking-wide uppercase">
            MAJIDA Beauté Center
          </p>
          <h1 className="text-2xl font-bold font-[var(--font-heading)] text-gray-900">
            {consent.template.name}
          </h1>
          {consent.template.isGeneral ? null : (
            <p className="text-sm text-gray-500 mt-1">
              טופס הסכמה לטיפול
            </p>
          )}
        </header>

        {/* הוראות */}
        <div
          className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 text-sm text-blue-800"
          role="note"
        >
          אנא קרא/י את תוכן הטופס בעיון, מלא/י את השדות הנדרשים
          וחתמ/י בתחתית.
        </div>

        {/* טופס החתימה */}
        <SignConsentForm
          token={token}
          signedConsentId={consent.id}
          clientFirstName={clientFirstName}
          isMinor={minor}
          fields={fields}
          treatmentName={treatmentName}
          signedAt={appointmentTime}
        />

        {/* footer */}
        <footer className="text-center text-xs text-gray-400 pb-6">
          מסמך זה נחתם דיגיטלית ומאובטח. פנייה לקליניקה לכל שאלה.
        </footer>
      </div>
    </div>
  );
}
