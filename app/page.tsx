import type { Metadata } from "next";
import { Suspense } from "react";
import { Hero } from "@/components/landing/Hero";
import { TreatmentMenuSection } from "@/components/landing/TreatmentMenuSection";
import { AboutSection } from "@/components/landing/AboutSection";
import { ContactFormSectionContainer } from "@/components/landing/ContactFormSectionContainer";
import { ContactInfoSection } from "@/components/landing/ContactInfoSection";
import { Footer } from "@/components/landing/Footer";
import { WhatsAppFloatingButton } from "@/components/landing/WhatsAppFloatingButton";
import { LandingMotion } from "@/components/landing/LandingMotion";
import { LandingMotionSectionReady } from "@/components/landing/LandingMotionSectionReady";
import { ContactFormSectionFallback } from "@/components/landing/ContactFormSectionFallback";
import { PublicI18nShell } from "@/components/i18n/PublicI18nShell";
import { commonAr } from "@/lib/i18n/ar/common";
import { getPageMeta } from "@/lib/i18n/metadata";

/**
 * מטא-דאטה סטטי בערבית (ברירת המחדל לאורחים, ראו PLAN §25 החלטה 6). המקור: `getPageMeta("home","ar")`
 * (`lib/i18n/metadata.ts`). כש-`DocumentMetaSync` רץ בעברית הוא מעדכן את title/description בצד לקוח.
 *
 * משימה 2.9 — SEO בסיסי לדף הנחיתה: title, meta description ותגיות Open Graph (כולל og:image מבוסס
 * קובץ הלוגו הקיים). מכסה: FR-LP-06. ה-OG image מצביע על הלוגו הטרנספרנטי הקיים תחת public/brand.
 */
const HOME_META = getPageMeta("home", "ar");

export const metadata: Metadata = {
  // `absolute` — הכותרת כבר מכילה את המותג, ולכן מדלגים על title.template של ה-layout (מניעת כפל מותג).
  title: { absolute: HOME_META.title },
  description: HOME_META.description,
  openGraph: {
    title: HOME_META.openGraph.title,
    description: HOME_META.openGraph.description,
    url: "/",
    siteName: "MAJIDA Beauté Center",
    locale: HOME_META.openGraph.locale,
    type: "website",
    images: [
      {
        url: "/brand/majida_logo_transparent.svg",
        alt: commonAr.logoAlt,
      },
    ],
  },
};

/**
 * דף הנחיתה הציבורי (/) — MAJIDA Beauté Center.
 * שלד סטטי בלבד (משימה 2.1): רקע כהה (bg-ink) לפי BR-02.
 * משימה 2.2: Hero כולל כותרת/CTA, וכפתור WhatsApp צף מוצג ברמת העמוד כולו.
 * משימה 25.11: העמוד עטוף ב-`PublicI18nShell` (lang/dir לפי השפה הפעילה, במקום dir="rtl" קשיח).
 * משימה 2.21 (עודכנה במשימה 20.1, הוסר סקשן לפני/אחרי; משימה 22.6 הסירה את מפריד התמונה):
 * קצב רצועות כהה/בהיר — Hero (ink) → טיפולים (champagne) → אודות (porcelain)
 * → טופס (ink) → פרטי קשר (ink-raised) → Footer (ink).
 * משימה 2.8: סקשן פרטי קשר (ContactInfoSection) ו-Footer עם קישורי placeholder
 * למדיניות פרטיות/נגישות/תקנון.
 *
 * כל שליפת נתונים מה-DB (ContactFormSectionContainer) עטופה ב-Suspense משלה,
 * כנדרש כדי לאפשר Prerendering של ה-shell הסטטי (Next.js Cache Components).
 * סקשן הטיפולים (TreatmentMenuSection) הוא Client Component עם נתונים סטטיים.
 */
export default function Home() {
  return (
    <PublicI18nShell page="home">
      <main className="flex min-h-screen w-full flex-col bg-ink text-champagne">
        {/* משימה 2.16: מתזמר אנימציות (Client, span מוסתר יחיד; לא עוטף את הסקשנים) */}
        <LandingMotion />
        <Hero />
        <TreatmentMenuSection />
        <AboutSection />
        <Suspense fallback={<ContactFormSectionFallback />}>
          <LandingMotionSectionReady section="contact-form">
            <ContactFormSectionContainer />
          </LandingMotionSectionReady>
        </Suspense>
        <ContactInfoSection />
        <Footer />
        <WhatsAppFloatingButton />
      </main>
    </PublicI18nShell>
  );
}
