"use client";

/**
 * משימה 25.12 — מעטפת משותפת לעמודים המשפטיים (`/privacy`, `/accessibility`, `/terms`).
 *
 * - עטוף ב-`PublicI18nShell` (סנכרון שפה/`<html>`, `DocumentMetaSync`).
 * - כותרת: קישור "חזרה לעמוד הבית" (מתורגם, חץ לוגי), `LanguageSwitch`, h1, קו מוזהב, פתיח.
 * - הערת "טיוטה" מתורגמת (`aside role="note"`, `aria-label` לפי העמוד).
 * - `children` = גוף העמוד (סקשנים). כרגע העמודים מעבירים את הגוף הקיים בעברית; 25.13-25.15
 *   מעבירים אותו מהמילון.
 * - `Footer` בסוף.
 *
 * כל הטקסטים הגלויים כאן מגיעים מ-`common` (`backToHome`, `draft`, `legalDraft`); ה-`title`/`intro`
 * מועברים מהעמוד.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { Footer } from "@/components/landing/Footer";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { PublicI18nShell } from "@/components/i18n/PublicI18nShell";
import { ar as arDict } from "@/lib/i18n/ar";
import { he as heDict } from "@/lib/i18n/he";
import { useDictionary, useLanguage } from "@/lib/i18n/use-language";
import { langAttrs, type Dictionary, type LegalPageKey } from "@/lib/i18n/types";

const DICTIONARIES: Record<"ar" | "he", Dictionary> = { ar: arDict, he: heDict };

export function LegalPageShell({
  page,
  title,
  intro,
  children,
}: {
  page: LegalPageKey;
  title: ReactNode;
  intro: ReactNode;
  children: ReactNode;
}) {
  const common = useDictionary(DICTIONARIES).common;
  const attrs = langAttrs(useLanguage());
  const draft = common.legalDraft[page];

  return (
    <PublicI18nShell page={page}>
      <main lang={attrs.lang} dir={attrs.dir} className="flex w-full flex-1 flex-col bg-champagne text-charcoal">
        <header className="bg-ink-glow px-gutter py-section-tight text-champagne">
          <div className="mx-auto flex w-full max-w-landing flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <Link
                href="/"
                className="inline-flex min-h-11 items-center gap-2 self-start text-body text-champagne-muted hover:text-gold-pale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
              >
                {/* חץ "חזרה" — מצביע ימינה, שתי השפות RTL */}
                <ArrowRight aria-hidden="true" className="size-4" />
                {common.backToHome}
              </Link>
              <LanguageSwitch />
            </div>
            <h1 className="font-heading text-h2 text-gold-pale measure-heading">{title}</h1>
            <span aria-hidden="true" className="rule-gilded" />
            <p className="text-lead text-champagne-muted measure-prose">{intro}</p>
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-landing flex-col gap-stack px-gutter py-section-tight">
          <aside
            role="note"
            aria-label={draft.ariaLabel}
            className="measure-prose rounded-lg border border-gold-dark bg-porcelain p-5 text-body text-charcoal"
          >
            <p>
              <strong className="font-semibold">{common.draft}:</strong> {draft.text}
            </p>
          </aside>

          <div className="flex flex-col gap-stack measure-prose text-body">{children}</div>
        </div>
      </main>
      <Footer />
    </PublicI18nShell>
  );
}

export default LegalPageShell;
