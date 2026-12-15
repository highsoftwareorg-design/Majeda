/**
 * משימה 25.3 — מטא-דאטה של עמודי הציבור לפי שפה (`getPageMeta`).
 *
 * הטקסטים נשמרים במילוני `common.meta` (ar/he) — אין כאן מחרוזות קשיחות. ה-metadata של כל עמוד
 * נבנה ממנה (בשלבי העמודים), ו-DocumentMetaSync מעדכן ממנה את `document.title` והתיאור בצד לקוח.
 */

import { ar } from "./ar";
import { he } from "./he";
import { DEFAULT_LANG, type Dictionary, type Lang, type PublicPageKey, isLang } from "./types";

export interface PageMeta {
  title: string;
  description: string;
  openGraph: {
    title: string;
    description: string;
    locale: string;
  };
}

const DICTS: Record<Lang, Dictionary> = { ar, he };

/** מחזיר את מטא-הדאטה של עמוד ציבורי בשפה הנתונה. שפה לא תקינה => `DEFAULT_LANG`. */
export function getPageMeta(page: PublicPageKey, lang: Lang): PageMeta {
  const resolved: Lang = isLang(lang) ? lang : DEFAULT_LANG;
  const entry = DICTS[resolved].common.meta[page];
  return {
    title: entry.title,
    description: entry.description,
    openGraph: {
      title: entry.title,
      description: entry.description,
      locale: entry.ogLocale,
    },
  };
}
