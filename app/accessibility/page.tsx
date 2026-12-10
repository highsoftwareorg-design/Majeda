import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Footer } from "@/components/landing/Footer";
import {
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_ADDRESS,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
} from "@/lib/legal/facts";

/**
 * משימה 2.18 — הצהרת נגישות (מחליפה את הקישור שהוביל לעמוד שלא היה קיים מאז 2.8).
 *
 * תבנית בלבד: ההצהרה מתארת רק את מה שבוצע בפועל בפרויקט, מציינת את התקן כ*יעד* (לא כעמידה
 * מאושרת), ומסמנת בבירור את כל הפרטים שהקליניקה צריכה למלא. לפני פרסום בפרודקשן — סקירה
 * ואישור של יועץ/ת נגישות מורשה/ית (PLAN.md, Notes/Risks 2.18).
 *
 * משימה 22.14 — קיצור: רשימת ההתאמות מצומצמת לפריטים שנכונים בקוד; ערכי הקשר, הנגישות הפיזית
 * והתאריך מגיעים מ-`lib/legal/facts.ts` בלבד (ללא ערכים שלא נמסרו והללו אינם `ToFill`).
 *
 * עיצוב: רצועת כותרת כהה (bg-ink-glow, כמו ה-Hero) כ"רגע" היחיד; גוף ההצהרה על רקע בהיר
 * לקריאה רציפה (charcoal על champagne/porcelain 15+:1, charcoal על blush 13.05:1), measure-prose,
 * Server Component סטטי — ללא JS נוסף.
 */

export const metadata: Metadata = {
  title: "הצהרת נגישות",
  description: "הצהרת הנגישות של אתר MAJIDA Beauté Center: התאמות שבוצעו, מגבלות ידועות ודרכי פנייה.",
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="font-heading text-h3 text-charcoal">
        {title}
      </h2>
      {children}
    </section>
  );
}

function ContactPhoneLink() {
  return (
    <a
      href={`tel:${LEGAL_CONTACT_PHONE_TEL}`}
      className="inline-flex min-h-11 items-center underline decoration-gold-dark underline-offset-4 hover:text-gold-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark"
    >
      <bdi dir="ltr">{LEGAL_CONTACT_PHONE_DISPLAY}</bdi>
    </a>
  );
}

const ADJUSTMENTS = [
  "האתר כתוב בעברית ומוגדר כמסמך מימין לשמאל (lang=\"he\", dir=\"rtl\"); מבנה סמנטי עם כותרות בהיררכיה, ניווט מלא במקלדת עם סימון פוקוס נראה לעין, וקישורים וכפתורים עם שמות נגישים בעברית.",
  "ניגודיות צבעים: צירופי טקסט ורקע נבדקו בחישוב לפי נוסחת WCAG ועומדים על יחס של 4.5:1 לפחות לטקסט רגיל.",
  "טופס יצירת הקשר: לכל שדה תווית טקסט קבועה, ושדה הטלפון מציג מקלדת מספרים בנייד; הודעות שגיאה מקושרות לשדה הרלוונטי ומוצגות כטקסט.",
  "תצוגה מותאמת לנייד ולטאבלט, ואזורי לחיצה בגודל 44 פיקסלים לפחות.",
  "אנימציות: כיבוד הגדרת \"הפחתת תנועה\" של מערכת ההפעלה, ואפשרות לעצור את כל האנימציות דרך תפריט הנגישות.",
  "תפריט נגישות פנימי (ללא תוסף חיצוני) הזמין בכל עמוד: הגדלה והקטנה של הטקסט, ניגודיות גבוהה, גווני אפור, הדגשת קישורים, גופן קריא, עצירת אנימציות, סמן עכבר מוגדל ואיפוס. ההגדרות נשמרות בדפדפן בלבד.",
];

const LIMITATIONS = [
  "האתר טרם עבר בדיקת נגישות מלאה על ידי מורשה/ית נגישות, וטרם נבדק באופן ידני מלא עם קוראי מסך שונים.",
  "הפסקת האנימציות חלה מיד; ביטול ההפסקה ייכנס לתוקף רק לאחר רענון הדף.",
];

export default function AccessibilityStatementPage() {
  return (
    <>
      <main dir="rtl" className="flex w-full flex-1 flex-col bg-champagne text-charcoal">
        <header className="bg-ink-glow px-gutter py-section-tight text-champagne">
          <div className="mx-auto flex w-full max-w-landing flex-col gap-4">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 self-start text-body text-champagne-muted hover:text-gold-pale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
            >
              {/* חץ "חזרה" מצביע ימינה ב-RTL */}
              <ArrowRight aria-hidden="true" className="size-4" />
              חזרה לעמוד הבית
            </Link>
            <h1 className="font-heading text-h2 text-gold-pale measure-heading">הצהרת נגישות</h1>
            <span aria-hidden="true" className="rule-gilded" />
            <p className="text-lead text-champagne-muted measure-prose">
              ב-<bdi>MAJIDA Beauté Center</bdi> אנו רואים חשיבות בכך שכל אחת ואחד יוכלו להשתמש באתר
              בנוחות. בעמוד זה מפורטות ההתאמות שבוצעו, המגבלות הידועות ודרכי הפנייה בנושא נגישות.
            </p>
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-landing flex-col gap-stack px-gutter py-section-tight">
          <aside
            role="note"
            aria-label="סטטוס ההצהרה"
            className="measure-prose rounded-lg border border-gold-dark bg-porcelain p-5 text-body text-charcoal"
          >
            <p>
              <strong className="font-semibold">טיוטה:</strong> הצהרה זו היא תבנית ראשונית. היא טעונה
              סקירה ואישור של יועץ/ת נגישות מורשה/ית לפני פרסום רשמי.
            </p>
          </aside>

          <div className="flex flex-col gap-stack measure-prose text-body">
            <Section id="standard" title="תקן ורמת הנגישות">
              <p>
                היעד שהצבנו לאתר הוא עמידה בדרישות התקן הישראלי ת״י 5568 ברמה AA, המבוסס על הנחיות
                הנגישות לתוכן אינטרנט (WCAG) של ארגון W3C, ובהנחיות <bdi>WCAG 2.1</bdi> ברמה AA,
                בהתאם לתקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע״ג–2013.
              </p>
              <p>
                זהו יעד ולא אישור עמידה: האתר טרם נבדק על ידי מורשה/ית נגישות (ראו &quot;מגבלות
                ידועות&quot;).
              </p>
            </Section>

            <Section id="adjustments" title="התאמות הנגישות שבוצעו באתר">
              <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-gold-dark">
                {ADJUSTMENTS.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p>
                תפריט הנגישות הוא כלי עזר בלבד ואינו מחליף את הנגישות המובנית של האתר. האתר אינו
                משתמש בתוסף נגישות חיצוני.
              </p>
            </Section>

            <Section id="limitations" title="מגבלות ידועות">
              <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-gold-dark">
                {LIMITATIONS.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p>אנו ממשיכים לשפר את נגישות האתר, ונשמח לשמוע על כל קושי שנתקלתם בו.</p>
            </Section>

            <Section id="physical" title="הסדרי נגישות בקליניקה">
              <p>{LEGAL_ACCESS_PHYSICAL_TEXT}.</p>
            </Section>

            <Section id="contact" title="פנייה בנושא נגישות">
              <p>
                נתקלתם בבעיית נגישות באתר או בקליניקה? נשמח שתפנו אלינו ונטפל בפנייה בהקדם. כדי
                שנוכל לטפל ביעילות, מומלץ לציין את העמוד שבו נתקלתם בבעיה, תיאור קצר שלה ואת סוג
                הדפדפן או הטכנולוגיה המסייעת שבה השתמשתם.
              </p>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-hairline-light bg-porcelain p-5 sm:grid-cols-[auto_1fr]">
                <dt className="font-semibold">רכז/ת הנגישות</dt>
                <dd>{LEGAL_CONTACT_NAME}</dd>
                <dt className="font-semibold">טלפון</dt>
                <dd>
                  <ContactPhoneLink />
                </dd>
                <dt className="font-semibold">כתובת</dt>
                <dd>{LEGAL_ADDRESS}</dd>
              </dl>
            </Section>

            <Section id="updated" title="עדכון ההצהרה">
              <p>
                תאריך הסקירה האחרונה של הצהרה זו: <bdi>{LEGAL_EFFECTIVE_DATE}</bdi>
              </p>
            </Section>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
