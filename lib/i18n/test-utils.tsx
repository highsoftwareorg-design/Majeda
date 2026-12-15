/**
 * משימה 25.6 — עזר לבדיקות (לא נכלל בבניית האפליקציה; נטען רק מקבצי `*.test.*`).
 *
 * `renderWithLang(ui, "he")` מגדיר את חנות השפה לשפה הנתונה לפני הרינדור, ומחזיר לברירת המחדל
 * (`DEFAULT_LANG` = ערבית) אחרי כל בדיקה, כדי שבדיקות אחרות באותו קובץ לא יירשו שפה.
 * הרינדור עצמו הוא `@testing-library/react` `render` רגיל.
 */

import { act, render, type RenderOptions, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach } from "vitest";

import { setLanguage } from "./language-store";
import { DEFAULT_LANG, type Lang } from "./types";

afterEach(() => {
  act(() => {
    setLanguage(DEFAULT_LANG);
  });
});

export function renderWithLang(
  ui: ReactElement,
  lang: Lang,
  options?: Omit<RenderOptions, "wrapper">,
): RenderResult {
  act(() => {
    setLanguage(lang);
  });
  return render(ui, options);
}
