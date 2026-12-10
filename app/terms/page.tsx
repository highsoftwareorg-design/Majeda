import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Footer } from "@/components/landing/Footer";
import {
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_ID,
  LEGAL_BUSINESS_NAME,
  LEGAL_CANCELLATION_FEE_ILS,
  LEGAL_CANCELLATION_FREE_HOURS,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_JURISDICTION_CITY,
} from "@/lib/legal/facts";

/**
 * תקנון ותנאי שימוש (מחליף את קישור ה-placeholder שהוביל ל-/terms מאז 2.8).
 *
 * משימה 22.16 — קיצור לעיקר: נוסח כללי בלבד; פרטי העסק, כתובת, ערכי הביטול, עיר השיפוט,
 * תאריך התוקף ופרטי הקשר מגיעים מ-`lib/legal/facts.ts` בלבד (ללא `ToFill` ובלי ערכים
 * שלא נמסרו). לא מופיעים: מחירון, מע״מ, אמצעי תשלום ודוא״ל. הנוסח אינו ייעוץ משפטי —
 * לפני פרסום בפרודקשן נדרשת סקירה ואישור של עו״ד והבעלים (ניסוח דמי הביטול לאישור הבעלים).
 *
 * עיצוב: זהה להצהרת הנגישות — רצועת כותרת כהה (bg-ink-glow) כ"רגע" יחיד, גוף על רקע
 * בהיר ל-measure-prose, Server Component סטטי ללא JS נוסף.
 */

export const metadata: Metadata = {
  title: "תקנון ותנאי שימוש",
  description:
    "תקנון ותנאי השימוש באתר MAJIDA Beauté Center: השירותים, תורים וביטולים, פרטיות, אחריות ודין.",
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

const linkClassName =
  "mx-1 underline decoration-gold-dark underline-offset-4 hover:text-gold-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark";

export default function TermsOfUsePage() {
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
            <h1 className="font-heading text-h2 text-gold-pale measure-heading">תקנון ותנאי שימוש</h1>
            <span aria-hidden="true" className="rule-gilded" />
            <p className="text-lead text-champagne-muted measure-prose">
              תקנון זה מסדיר את השימוש באתר <bdi>MAJIDA Beauté Center</bdi> ואת ההתקשרות בין הקליניקה
              לבין המשתמשות והמשתמשים בו. המשך הגלישה והשימוש בשירותי האתר מהווים הסכמה לתנאים
              שלהלן.
            </p>
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-landing flex-col gap-stack px-gutter py-section-tight">
          <aside
            role="note"
            aria-label="סטטוס התקנון"
            className="measure-prose rounded-lg border border-gold-dark bg-porcelain p-5 text-body text-charcoal"
          >
            <p>
              <strong className="font-semibold">טיוטה:</strong> תקנון זה אינו מהווה ייעוץ משפטי. הוא טעון
              סקירה ואישור של עורך/ת דין ושל הבעלים לפני פרסום רשמי ולפני שניתן להסתמך עליו.
            </p>
          </aside>

          <div className="flex flex-col gap-stack measure-prose text-body">
            <Section id="general" title="1. כללי">
              <p>
                אתר זה (&quot;האתר&quot;) מופעל על ידי {LEGAL_BUSINESS_NAME}, עוסק מספר{" "}
                {LEGAL_BUSINESS_ID}, שכתובתו {LEGAL_ADDRESS} (&quot;הקליניקה&quot;). &quot;משתמש&quot; — כל
                אדם הגולש באתר או עושה בו שימוש. בכל מקום בתקנון שבו נכתבת לשון זכר או נקבה, הכוונה לכל
                המגדרים כאחד.
              </p>
              <p>
                תנאי התקנון מנוסחים בלשון כללית לנוחות הקריאה בלבד, ואינם גורעים מזכויות המוקנות
                לצרכן/ית לפי דין.
              </p>
            </Section>

            <Section id="services" title="2. השירותים והתוכן באתר">
              <p>
                האתר מציג מידע כללי על הקליניקה ועל הטיפולים המוצעים בה, ומקבל פניות ליצירת קשר. האתר
                אינו מבצע הזמנת תור. המידע המוצג באתר הוא כללי ועשוי להתעדכן מעת לעת, ואינו מהווה הצעה
                מחייבת. תמונות להמחשה בלבד. אין במידע המוצג משום התחייבות לתוצאה טיפולית, והוא אינו
                מהווה ייעוץ רפואי או אסתטי; כל טיפול כפוף לאבחון ולהתאמה אישית במעמד הפגישה.
              </p>
            </Section>

            <Section id="appointments" title="3. תורים וביטולים">
              <p>
                תורים נקבעים בפנייה לקליניקה בטלפון, בכפוף לזמינות. הקליניקה רשאית לדחות או לבטל תור
                במקרים חריגים, תוך מתן הודעה סבירה למטופל/ת.
              </p>
              <p>
                ביטול תור שנעשה לפחות {LEGAL_CANCELLATION_FREE_HOURS} שעות לפני מועד התור — ללא עלות.
                ביטול שנעשה מאוחר יותר יחויב בדמי ביטול בסך {LEGAL_CANCELLATION_FEE_ILS} ₪. האמור כפוף
                להוראות הדין, לרבות חוק הגנת הצרכן, התשמ״א–1981, ואין בו כדי לגרוע מזכויות הצרכן/ית
                לפיו.
              </p>
            </Section>

            <Section id="privacy" title="4. פרטיות ומידע אישי">
              <p>
                השימוש במידע אישי הנמסר באתר כפוף ל
                <Link href="/privacy" className={linkClassName}>
                  מדיניות הפרטיות
                </Link>
                של הקליניקה, המהווה חלק בלתי נפרד מתקנון זה. מסירת פרטים אישיים נעשית מרצון, ונתונה
                להסכמתך; ניתן לעיין במידע, לתקנו או לבקש את מחיקתו בהתאם לחוק הגנת הפרטיות, התשמ״א–1981.
              </p>
            </Section>

            <Section id="ip" title="5. קניין רוחני">
              <p>
                כל הזכויות בתכני האתר — לרבות הטקסטים, העיצוב, הסמל (לוגו), התמונות והסימנים
                המסחריים — שייכות לקליניקה או לבעלי הזכויות מטעמה, ואין לעשות בהם שימוש, להעתיקם או
                להפיצם ללא אישור מראש ובכתב.
              </p>
            </Section>

            <Section id="liability" title="6. אחריות והגבלתה">
              <p>
                הקליניקה פועלת לשמירה על תקינות האתר ועל דיוק המידע, אך אינה מתחייבת שהשירות יהיה נקי
                מתקלות או מטעויות, ואינה אחראית לנזק עקיף שנגרם משימוש באתר או מהסתמכות על מידע כללי
                המוצג בו. אין באמור כדי להגביל אחריות שלא ניתן להגבילה לפי דין, לרבות אחריות לנזק גוף
                או לנזק שנגרם בזדון או ברשלנות חמורה.
              </p>
            </Section>

            <Section id="accessibility" title="7. נגישות">
              <p>
                הקליניקה פועלת להנגשת האתר. פירוט ההתאמות, המגבלות הידועות ודרכי הפנייה מופיעים ב
                <Link href="/accessibility" className={linkClassName}>
                  הצהרת הנגישות
                </Link>
                .
              </p>
            </Section>

            <Section id="law" title="8. דין וסמכות שיפוט">
              <p>
                על תקנון זה ועל השימוש באתר יחולו דיני מדינת ישראל בלבד. סמכות השיפוט הבלעדית בכל
                מחלוקת תהיה נתונה לבתי המשפט המוסמכים ב{LEGAL_JURISDICTION_CITY}, ואין בכך כדי לגרוע
                מהוראות כופות לטובת צרכן/ית לפי דין.
              </p>
            </Section>

            <Section id="changes" title="9. שינויים בתקנון">
              <p>
                הקליניקה רשאית לעדכן תקנון זה מעת לעת. הנוסח המחייב הוא הנוסח המתפרסם בעמוד זה.
                במקרה של שינוי מהותי תינתן הודעה סבירה, ולגבי התקשרות חדשה תידרש הסכמה מחודשת.
              </p>
              <p>בתוקף מיום: {LEGAL_EFFECTIVE_DATE}</p>
            </Section>

            <Section id="contact" title="10. יצירת קשר">
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-hairline-light bg-porcelain p-5 sm:grid-cols-[auto_1fr]">
                <dt className="font-semibold">איש קשר</dt>
                <dd>{LEGAL_CONTACT_NAME}</dd>
                <dt className="font-semibold">טלפון</dt>
                <dd>
                  <a
                    href={`tel:${LEGAL_CONTACT_PHONE_TEL}`}
                    className="inline-flex min-h-11 items-center underline decoration-gold-dark underline-offset-4 hover:text-gold-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark"
                  >
                    <bdi dir="ltr">{LEGAL_CONTACT_PHONE_DISPLAY}</bdi>
                  </a>
                </dd>
                <dt className="font-semibold">כתובת</dt>
                <dd>{LEGAL_ADDRESS}</dd>
              </dl>
            </Section>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
