import type { Metadata } from "next";
import {
  Geist_Mono,
  David_Libre,
  Assistant,
  Amiri,
  IBM_Plex_Sans_Arabic,
} from "next/font/google";
import "./globals.css";
import { AccessibilityWidget } from "@/components/accessibility/AccessibilityWidget";
import { buildA11yInlineScript } from "@/lib/a11y/preferences";
import { buildLangInlineScript } from "@/lib/i18n/inline-script";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// David Libre — גופן הכותרות (עברית): סריף עברי אוורירי ואלגנטי, חם ומזמין יותר
// מ-Frank Ruhl Libre, בקו העריכתי של הדף (נספח א.7 — גופן כותרות עברי).
const davidLibre = David_Libre({
  variable: "--font-heading",
  subsets: ["hebrew", "latin"],
  weight: ["400", "500", "700"],
});

// Assistant — גופן הטקסט הרץ, הממשק והמספרים הטבלאיים (עברית), לפי נספח א.7
const assistant = Assistant({
  variable: "--font-body",
  subsets: ["hebrew", "latin"],
});

// משימה 25.4 — גופני ערבית (לעמודים הציבוריים בלבד; מופעלים רק תחת html[lang="ar"] ב-styles/tokens.css).
// בחירה (OQ-25.1, ממתינה לאישור חזותי של הבעלים): Amiri לכותרות — סריף עריכתי קלאסי, הקרוב ביותר
// בקו העריכתי ל-David Libre; IBM Plex Sans Arabic לטקסט רץ ולממשק — קריא במסכים בגדלים קטנים, עם
// משקלים מצומצמים. חלופות אם לא תאושר: El Messiri (כותרות) / Noto Sans Arabic (טקסט).
// preload: false — הגופן אינו נטען מראש; ההורדה מתבצעת רק כשהעמוד בערבית.
const amiri = Amiri({
  variable: "--font-heading-ar",
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
  display: "swap",
  preload: false,
});

const ibmPlexSansArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-body-ar",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "700"],
  display: "swap",
  preload: false,
});

// כתובת הדומיין הרשמי של האתר (נקבע ע"י הבעלים, 2026-11-21);
// ניתן לדרוס דרך משתנה הסביבה NEXT_PUBLIC_SITE_URL.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.majida-beauty.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "MAJIDA Beauté Center | יופי נצחי, בנגיעה אישית",
    template: "%s | MAJIDA Beauté Center",
  },
  description:
    "MAJIDA Beauté Center — מרפאת יופי וטיפולים אסתטיים. יופי נצחי, בנגיעה אישית. קביעת תור, טיפולי פנים וגוף מתקדמים וליווי אישי מקצועי.",
};

// משימה 2.18 — מחיל את העדפות הנגישות השמורות (data-* על <html>) לפני הציור הראשון ולפני
// ה-hydration: ללא הבהוב, ו-LandingMotion לא יוצר אנימציה כלל כשהעצירה שמורה. סקריפט פנימי
// קצר וסטטי בלבד (ללא צד שלישי, ללא מידע אישי).
const A11Y_INLINE_SCRIPT = buildA11yInlineScript();

// משימה 25.3 — מחיל lang/dir של העמודים הציבוריים (לפי עוגיית majida_lang) לפני הציור הראשון.
// בנתיבים שאינם ציבוריים הסקריפט אינו עושה דבר, ו-<html lang="he" dir="rtl"> נשאר ברירת המחדל.
const LANG_INLINE_SCRIPT = buildLangInlineScript();

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="he"
      dir="rtl"
      className={`${davidLibre.variable} ${assistant.variable} ${amiri.variable} ${ibmPlexSansArabic.variable} ${geistMono.variable} h-full antialiased`}
      // הסקריפט ה-inline מוסיף data-a11y-*/data-reduce-motion ל-<html> לפני ה-hydration —
      // אי-התאמה צפויה ומכוונת באלמנט הזה בלבד.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: LANG_INLINE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: A11Y_INLINE_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <AccessibilityWidget />
      </body>
    </html>
  );
}
