import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Footer } from "@/components/landing/Footer";
import {
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_BUSINESS_ID,
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_NAME,
  LEGAL_CONTACT_NAME,
  LEGAL_CONTACT_PHONE_DISPLAY,
  LEGAL_CONTACT_PHONE_TEL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_RETENTION_TEXT,
} from "@/lib/legal/facts";

/**
 * מדיניות פרטיות — נוסח מקוצר (משימה 22.12).
 *
 * כל הערכים (שם משפטי, מספר עוסק, כתובת, איש קשר, טלפון, תאריך ונוסח השמירה) מגיעים
 * מ-`lib/legal/facts.ts` בלבד. סעיפי המידע והשיתוף מתארים רק מה שנמצא בקוד:
 * טופס יצירת קשר, תורים וטיפולים, טפסי הסכמה וחתימה, הודעות WhatsApp, ואחסון קבצים.
 * אין לציין אמצעים שאינם קיימים בקוד (שירות מייל, שליחת SMS, הצפנה מיוחדת, הסרת זיהוי
 * או מחיקה אוטומטית). הנוסח אינו ייעוץ משפטי — לפני פרסום סופי נדרשת סקירה של עו״ד.
 *
 * עיצוב: זהה להצהרת הנגישות ולתקנון.
 */

export const metadata: Metadata = {
  title: "מדיניות פרטיות",
  description:
    "מדיניות הפרטיות של MAJIDA Beauté Center: איזה מידע נאסף, למה הוא משמש, עם מי הוא משותף וכיצד לממש את זכויותיכם.",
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

const DATA_COLLECTED = [
  "פרטי קשר: שם ומספר טלפון.",
  "פנייה דרך האתר: שם, טלפון, סוג הטיפול המבוקש והערה שמילאתם בטופס יצירת הקשר, וכן בחירתכם לגבי דיוור שיווקי.",
  "תורים וטיפולים: מועדים, סוג הטיפול, היסטוריית ביקורים והערות טיפול.",
  "טפסי הסכמה מדעת וחתימה דיגיטלית, כולל קובצי PDF של הטפסים החתומים.",
  "הודעות WhatsApp שנשלחות אליכם מהמערכת: תזכורות לתור, מעקב לאחר טיפול ואישורי תור.",
];

const PURPOSES = [
  "ניהול תורים ומתן השירות, לרבות מעקב טיפולי.",
  "יצירת קשר בנוגע לתורים, תזכורות ומעקב לאחר טיפול.",
  "ניהול טופסי הסכמה מדעת ותיעודם.",
  "דיוור שיווקי — רק לאחר הסכמה מפורשת.",
];

export default function PrivacyPolicyPage() {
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
            <h1 className="font-heading text-h2 text-gold-pale measure-heading">מדיניות פרטיות</h1>
            <span aria-hidden="true" className="rule-gilded" />
            <p className="text-lead text-champagne-muted measure-prose">
              ב-<bdi>MAJIDA Beauté Center</bdi> אנו מכבדים את פרטיותכם. מדיניות זו מסבירה איזה מידע
              נאסף, למה הוא משמש, עם מי הוא משותף, וכיצד תוכלו לממש את זכויותיכם.
            </p>
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-landing flex-col gap-stack px-gutter py-section-tight">
          <aside
            role="note"
            aria-label="סטטוס המדיניות"
            className="measure-prose rounded-lg border border-gold-dark bg-porcelain p-5 text-body text-charcoal"
          >
            <p>
              <strong className="font-semibold">טיוטה:</strong> מדיניות זו אינה מהווה ייעוץ משפטי.
              לפני פרסום רשמי נדרשת סקירה ואישור של עורך/ת דין.
            </p>
          </aside>

          <div className="flex flex-col gap-stack measure-prose text-body">
            <Section id="controller" title="1. מי אחראי למידע">
              <p>
                האחראית על המידע היא <bdi>MAJIDA Beauté Center</bdi>, שם משפטי:{" "}
                <bdi>{LEGAL_BUSINESS_NAME}</bdi> (עוסק), מספר עוסק <bdi>{LEGAL_BUSINESS_ID}</bdi>,
                כתובת: {LEGAL_ADDRESS}. לפניות בנושא פרטיות: {LEGAL_CONTACT_NAME}, טלפון{" "}
                <ContactPhoneLink />.
              </p>
            </Section>

            <Section id="data" title="2. איזה מידע נאסף">
              <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-gold-dark">
                {DATA_COLLECTED.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p>
                מסירת המידע נעשית מרצונכם. אינכם חייבים למסור מידע, אך ללא פרטי הקשר לא נוכל לחזור
                אליכם או לקבוע תור.
              </p>
            </Section>

            <Section id="purpose" title="3. למה המידע משמש">
              <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-gold-dark">
                {PURPOSES.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Section>

            <Section id="sharing" title="4. שיתוף המידע עם צדדים שלישיים">
              <p>
                איננו מוכרים מידע אישי. אנו נעזרים בספקי שירות המעבדים מידע עבורנו בלבד ובהתאם
                להנחיותינו, ובהם ספקי שליחת הודעות WhatsApp, ספקי אחסון קבצים לטפסים חתומים, ותשתית
                אירוח ובסיס נתונים. מידע עשוי להימסר אם נידרש לכך על פי דין או צו שיפוטי.
              </p>
            </Section>

            <Section id="security" title="5. אבטחת מידע ושמירתו">
              <p>
                אנו נוקטים אמצעים סבירים להגנה על המידע מפני גישה, שימוש או חשיפה בלתי מורשים, לרבות
                הגבלת הגישה למערכת הניהול למשתמשי צוות מורשים בלבד. {LEGAL_RETENTION_TEXT}
              </p>
            </Section>

            <Section id="rights" title="6. זכויותיכם">
              <p>
                בהתאם לחוק הגנת הפרטיות, התשמ״א–1981, עומדת לכם הזכות לעיין במידע המוחזק עליכם, לבקש
                את תיקונו אם אינו נכון, שלם או מעודכן, ולבקש את מחיקתו בכפוף להוראות הדין. לממש
                זכויות אלה פנו טלפונית אל {LEGAL_CONTACT_NAME}, טלפון <ContactPhoneLink />.
              </p>
            </Section>

            <Section id="marketing" title="7. דיוור שיווקי">
              <p>
                משלוח תכני שיווק ייעשה רק לאחר קבלת הסכמתכם המפורשת. ניתן לחזור בכם מהסכמה זו בכל עת,
                בפנייה טלפונית אל {LEGAL_CONTACT_NAME} בטלפון <ContactPhoneLink />.
              </p>
            </Section>

            <Section id="cookies" title="8. עוגיות (Cookies) ומידע טכני">
              <p>
                האתר משתמש רק בעוגיות הנדרשות לכניסת צוות המרפאה למערכת הניהול. אין באתר עוגיות מעקב,
                פרסום או ניתוח סטטיסטי. הגדרות תפריט הנגישות נשמרות בדפדפן שלכם בלבד.
              </p>
            </Section>

            <Section id="updates" title="9. עדכון המדיניות">
              <p>
                אנו רשאים לעדכן מדיניות זו מעת לעת. הנוסח המחייב הוא הנוסח המתפרסם בעמוד זה.
                בתוקף מיום: <bdi>{LEGAL_EFFECTIVE_DATE}</bdi>.
              </p>
              <p>
                מדיניות זו משלימה את
                <Link
                  href="/terms"
                  className="mx-1 underline decoration-gold-dark underline-offset-4 hover:text-gold-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark"
                >
                  תקנון ותנאי השימוש
                </Link>
                של האתר.
              </p>
            </Section>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
