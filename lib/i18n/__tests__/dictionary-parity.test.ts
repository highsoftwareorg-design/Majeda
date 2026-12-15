/**
 * משימה 25.2 — בדיקת זהות בין המילונים (ar / he), גנרית לכל ה-namespaces.
 *
 * - אותה קבוצת מפתחות בדיוק (שטוח, מסלולי נקודה) בכל namespace.
 * - אין מחרוזת ריקה או רווחים בלבד.
 * - אותה קבוצת מצייני מקום `{{slot}}` ו-`{param}` בכל מפתח.
 * - המילון הערבי אינו זהה לעברי בכל מפתח, חוץ מרשימת החריגים המפורשת למטה.
 *
 * הבדיקה עוברת על `ar` / `he` עצמם, כך שמשימות הבאות (הוספת namespaces) לא דורשות שינוי כאן.
 */

import { describe, expect, it } from "vitest";

import { ar } from "../ar";
import { he } from "../he";

/**
 * מפתחות שמותר להם להיות זהים בשתי השפות (נתיב מלא: `namespace.key`). קטגוריות מותרות:
 * שמות מותג, מספרים, ומחרוזות שמייצגות את השפה בשפה עצמה (לא תרגום).
 * בכל הוספה לרשימה — לנמק בתגובה.
 */
const IDENTICAL_ALLOWED = new Set<string>([
  // שם השפה בשפה עצמה — "العربية" / "עברית" נשארים כך בשני המילונים.
  "common.languageSwitch.arabic",
  "common.languageSwitch.hebrew",
  // משימה 25.10: דוגמת מספר טלפון ישראלי (ספרות מערביות בשתי השפות, כמו בפורמט הטלפון עצמו).
  "contact.form.phonePlaceholder",
  // משימה 25.14: הגוף הוא מציין מקום בלבד (`{{physicalAccess}}.`) — הטקסט בפועל מוזרק מ-`facts.ts`
  // (עברית) או מ-`ACCESSIBILITY_PHYSICAL_ACCESS_AR` (ערבית). המבנה זהה מכוון ולא תרגום.
  "accessibility.sections.physical.body",
]);

type Dict = Record<string, unknown>;
const DICTS: Record<"ar" | "he", Dict> = {
  ar: ar as unknown as Dict,
  he: he as unknown as Dict,
};

/** פריסה שטוחה: `{ a: { b: "x" } }` => `{ "a.b": "x" }`. */
function flatten(obj: Dict, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object") {
      Object.assign(out, flatten(value as Dict, path));
    } else {
      out[path] = String(value);
    }
  }
  return out;
}

const SLOT_RE = /\{\{(\w+)\}\}/g;
const PARAM_RE = /(?<!\{)\{(\w+)\}(?!\})/g;

function placeholders(text: string, re: RegExp): string[] {
  return [...text.matchAll(new RegExp(re.source, "g"))].map((m) => m[1]).sort();
}

const NAMESPACES = Object.keys(ar) as (keyof typeof ar)[];

describe("dictionary parity (ar / he)", () => {
  it("שני המילונים מכילים בדיוק אותם namespaces", () => {
    expect(Object.keys(he).sort()).toEqual([...NAMESPACES].sort());
  });

  for (const ns of NAMESPACES) {
    describe(`namespace "${String(ns)}"`, () => {
      const arFlat = flatten(DICTS.ar[ns] as Dict, String(ns));
      const heFlat = flatten(DICTS.he[ns] as Dict, String(ns));

      it("אותה קבוצת מפתחות בדיוק בשתי השפות", () => {
        expect(Object.keys(arFlat).sort()).toEqual(Object.keys(heFlat).sort());
      });

      it("אין מחרוזת ריקה או רווחים בלבד באף מפתח", () => {
        for (const dict of [arFlat, heFlat]) {
          for (const [path, value] of Object.entries(dict)) {
            expect(value.trim(), `מפתח ריק: ${path}`).not.toBe("");
          }
        }
      });

      it("אותם מצייני מקום {{slot}} ו-{param} בכל מפתח", () => {
        for (const path of Object.keys(arFlat)) {
          expect(placeholders(arFlat[path], SLOT_RE), `slots: ${path}`).toEqual(
            placeholders(heFlat[path], SLOT_RE),
          );
          expect(placeholders(arFlat[path], PARAM_RE), `params: ${path}`).toEqual(
            placeholders(heFlat[path], PARAM_RE),
          );
        }
      });

      it("המילון הערבי אינו זהה לעברי בכל מפתח (חוץ מהחריגים המפורשים)", () => {
        for (const path of Object.keys(arFlat)) {
          if (IDENTICAL_ALLOWED.has(path)) continue;
          expect(arFlat[path], `זהה בשתי השפות: ${path}`).not.toBe(heFlat[path]);
        }
      });
    });
  }
});
