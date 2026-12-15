/**
 * משימה 25.1 — עזרי תבנית למילונים (ללא מילים גלויות משלהם).
 *
 * - `formatMessage("... {max} ...", { max })` — החלפת פרמטרים `{name}` (כל המופעים).
 * - `renderRich("... {{link}} ...", { link: <a/> })` — החלפת מצייני מקום `{{slot}}` ברכיבי React.
 *
 * מצייני מקום חסרים: בפיתוח נזרקת שגיאה ברורה (כדי לתפוס מילון לא מסונכרן מוקדם);
 * בפרודקשן המקום הריק מוחלף במחרוזת ריקה — ללא קריסה, ולא נחשף `{...}` גולמי ללקוחות.
 */

import { Fragment, createElement, type ReactNode } from "react";

const IS_DEV = process.env.NODE_ENV !== "production";

// `{name}` שאינו חלק מ-`{{slot}}` (lookbehind/lookahead מונעים התנגשות עם מצייני ה-rich).
const PARAM_RE = /(?<!\{)\{(\w+)\}(?!\})/g;
// `{{name}}` — מצייני מקום לרכיבי React.
const SLOT_RE = /\{\{(\w+)\}\}/;

export type MessageParams = Record<string, string | number>;

export function formatMessage(template: string, params: MessageParams = {}): string {
  return template.replace(PARAM_RE, (_match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return String(params[key]);
    }
    if (IS_DEV) {
      throw new Error(`formatMessage: חסר פרמטר "${key}" בתבנית "${template}"`);
    }
    return "";
  });
}

export function renderRich(template: string, slots: Record<string, ReactNode> = {}): ReactNode {
  // split עם קבוצה לוכדת: אינדקסים זוגיים = טקסט, אי-זוגיים = שם מציין מקום.
  const parts = template.split(new RegExp(SLOT_RE.source, "g"));
  const nodes: ReactNode[] = [];

  parts.forEach((part, index) => {
    if (index % 2 === 0) {
      if (part) nodes.push(part);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(slots, part)) {
      nodes.push(slots[part]);
      return;
    }
    if (IS_DEV) {
      throw new Error(`renderRich: חסר מציין מקום "{{${part}}}" בתבנית "${template}"`);
    }
  });

  return createElement(Fragment, null, ...nodes);
}
