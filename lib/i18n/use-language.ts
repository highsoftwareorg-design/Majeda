/**
 * משימה 25.1 — hooks לשפה (`useSyncExternalStore` על החנות ב-language-store.ts).
 *
 * ה-snapshot לשרת ולהידרציה הוא `DEFAULT_LANG`, כך שאין אזהרת hydration; אחרי ההידרציה
 * React קורא את הערך האמיתי מהלקוח.
 */

import { useSyncExternalStore } from "react";

import { getLanguage, getServerLanguage, subscribeLanguage } from "./language-store";
import type { Lang } from "./types";

export function useLanguage(): Lang {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getServerLanguage);
}

/** מחזיר את המילון של השפה הפעילה. `dictionaries` חייב להכיל את שתי השפות. */
export function useDictionary<T>(dictionaries: Record<Lang, T>): T {
  const lang = useLanguage();
  return dictionaries[lang];
}
