"use client";

/**
 * משימה 25.3 — מסנכרן את `document.title` ותגית `meta[name=description]` לפי השפה הפעילה.
 *
 * - בשפה `he`: מעדכן לפי `getPageMeta(page, "he")`.
 * - בשפה `ar`: לא נוגע במטא (המטא הערבי הוא ברירת המחדל הסטטית של ה-HTML); אם שונה קודם לעברית —
 *   משחזר את הערכים המקוריים.
 */

import { useEffect, useRef } from "react";

import { getPageMeta } from "@/lib/i18n/metadata";
import { useLanguage } from "@/lib/i18n/use-language";
import type { PublicPageKey } from "@/lib/i18n/types";

type Saved = {
  title: string;
  description: string | null;
  descriptionCreated: boolean;
};

export function DocumentMetaSync({ page }: { page: PublicPageKey }) {
  const lang = useLanguage();
  const saved = useRef<Saved | null>(null);

  useEffect(() => {
    const head = document.head;
    let descEl = head.querySelector<HTMLMetaElement>('meta[name="description"]');

    if (lang === "he") {
      if (!saved.current) {
        saved.current = {
          title: document.title,
          description: descEl?.getAttribute("content") ?? null,
          descriptionCreated: descEl === null,
        };
      }
      const meta = getPageMeta(page, "he");
      document.title = meta.title;
      if (!descEl) {
        descEl = document.createElement("meta");
        descEl.name = "description";
        head.appendChild(descEl);
      }
      descEl.content = meta.description;
      return;
    }

    // שפה ערבית: משחזרים את מה שנשמר לפני שהוחלפה העברית (אם הוחלפה).
    if (saved.current) {
      document.title = saved.current.title;
      if (descEl) {
        if (saved.current.descriptionCreated) descEl.remove();
        else if (saved.current.description !== null) descEl.content = saved.current.description;
      }
      saved.current = null;
    }
  }, [lang, page]);

  return null;
}
