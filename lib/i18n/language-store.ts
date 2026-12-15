/**
 * משימה 25.1 — חנות שפה גלובלית מחוץ ל-React (ללא JSX).
 *
 * - בשרת (אין `window`): `getLanguage()` תמיד `DEFAULT_LANG`, ולא נכתב דבר לזיכרון המודול
 *   (כדי שבקשות לא ידלפו זו לזו).
 * - בלקוח: הערך ההתחלתי נקרא מ-`data-lang` על `<html>` (שמוצב ע"י סקריפט inline, משימה 25.3),
 *   ואם אין — מעוגיית `majida_lang`.
 *
 * `setLanguage` כותב את העוגייה, מעדכן `<html lang dir data-lang>` ומודיע למנויים.
 * משימה 25.3: `getLanguage` מחזיר `NON_PUBLIC_LANG` (`he`) בנתיב שאינו ציבורי.
 */

import { buildLangCookie, parseLangFromCookieString } from "./cookie";
import { DEFAULT_LANG, type Lang, isLang, isPublicI18nPath, langAttrs } from "./types";

/**
 * שפת הממשק בנתיבים שאינם ציבוריים (ניהול, התחברות, חתימה) — תמיד עברית, ללא קשר לעוגייה.
 * נאכף כאן (משימה 25.3) כדי שרכיבים שנמצאים מחוץ ל-PublicI18nShell (למשל AccessibilityWidget)
 * לא יקבלו ערבית בנתיב ניהול.
 */
export const NON_PUBLIC_LANG: Lang = "he";

type Listener = () => void;

const listeners = new Set<Listener>();

/** ערך השפה בצד הלקוח; `null` עד הקריאה הראשונה (lazy). */
let clientLang: Lang | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function readInitialClientLang(): Lang {
  const fromAttr = document.documentElement.getAttribute("data-lang");
  if (isLang(fromAttr)) return fromAttr;
  return parseLangFromCookieString(document.cookie);
}

/** השפה הנוכחית. בשרת — תמיד `DEFAULT_LANG`; בנתיב לא-ציבורי — תמיד `NON_PUBLIC_LANG`. */
export function getLanguage(): Lang {
  if (!isBrowser()) return DEFAULT_LANG;
  if (!isPublicI18nPath(window.location.pathname)) return NON_PUBLIC_LANG;
  if (clientLang === null) clientLang = readInitialClientLang();
  return clientLang;
}

/** snapshot לשרת ולהידרציה (`useSyncExternalStore`). תמיד `DEFAULT_LANG`. */
export function getServerLanguage(): Lang {
  return DEFAULT_LANG;
}

function applyToDocument(lang: Lang): void {
  const root = document.documentElement;
  const attrs = langAttrs(lang);
  root.lang = attrs.lang;
  root.dir = attrs.dir;
  root.setAttribute("data-lang", lang);
}

/**
 * קובע את השפה: כותב את עוגיית `majida_lang` (שנה, Path=/), מעדכן את `<html>`,
 * ומודיע למנויים אם הערך השתנה. בשרת — אין פעולה. ערך לא תקין נופל ל-`DEFAULT_LANG`.
 */
export function setLanguage(lang: Lang): void {
  if (!isBrowser()) return;

  const next: Lang = isLang(lang) ? lang : DEFAULT_LANG;
  const secure = window.location.protocol === "https:";
  document.cookie = buildLangCookie(next, { secure });

  const changed = getLanguage() !== next;
  clientLang = next;
  applyToDocument(next);

  if (changed) {
    for (const listener of listeners) listener();
  }
}

/** רישום למנוי לשינויי שפה. מחזיר פונקציית ביטול רישום. */
export function subscribeLanguage(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
