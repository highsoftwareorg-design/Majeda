"use client";

/**
 * משימה 25.3 — עטיפה לעמודי הציבור שבהם מופעל מעבר השפה (`PUBLIC_I18N_PATHS`).
 *
 * - מציב `lang`/`dir` לפי השפה הפעילה על `<div data-i18n-root>` (שורש התוכן).
 * - מסנכרן את `<html>` לשפה הנכונה (לאחר ה-hydration) ומסיר את `data-lang-pending` שהוחל ע"י
 *   סקריפט ה-head, כדי שהתוכן לא יישאר מוסתר.
 * - ב-unmount (למשל ניווט לקוח ל-`/login`) מחזיר את `<html>` ל-`lang="he" dir="rtl"` ומנקה את
 *   `data-lang`, כך שממשק הניהול נשאר עברית.
 * - מסנכרן גם את המטא-דאטה של העמוד (DocumentMetaSync).
 */

import { useEffect, type ReactNode } from "react";

import { DocumentMetaSync } from "@/components/i18n/DocumentMetaSync";
import { LANG_PENDING_ATTR } from "@/lib/i18n/inline-script";
import { getLanguage } from "@/lib/i18n/language-store";
import { useLanguage } from "@/lib/i18n/use-language";
import { langAttrs, type PublicPageKey } from "@/lib/i18n/types";

export function PublicI18nShell({ page, children }: { page: PublicPageKey; children: ReactNode }) {
  const lang = useLanguage();
  const attrs = langAttrs(lang);

  // ניקוי ב-unmount: חייב להיות מוצהר לפני סנכרון השפה, כדי שב-StrictMode הסדר יישמר.
  useEffect(() => {
    const root = document.documentElement;
    return () => {
      root.lang = "he";
      root.dir = "rtl";
      root.removeAttribute("data-lang");
      root.removeAttribute(LANG_PENDING_ATTR);
    };
  }, []);

  // סנכרון <html> לפי הערך האמיתי של הלקוח (getLanguage) ולא לפי ה-snapshot של ההידרציה,
  // כך שלא מופיע רגע של שפה שגויה. אחרי זה מסירים את ההסתרה.
  useEffect(() => {
    const root = document.documentElement;
    const actual = getLanguage();
    const actualAttrs = langAttrs(actual);
    root.lang = actualAttrs.lang;
    root.dir = actualAttrs.dir;
    root.setAttribute("data-lang", actual);
    root.removeAttribute(LANG_PENDING_ATTR);
  }, [lang]);

  return (
    <div data-i18n-root lang={attrs.lang} dir={attrs.dir}>
      <DocumentMetaSync page={page} />
      {children}
    </div>
  );
}
