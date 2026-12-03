/**
 * בדיקות קצה נוספות ל-neutralizeCell / buildCsv (משימה 18.7). נתוני דמה בלבד.
 *
 * הרצה: `npx vitest run lib/exports/__tests__/csv-edge.test.ts`
 */

import { describe, it, expect } from "vitest";
import { buildCsv, neutralizeCell } from "@/lib/exports/csv";

describe("neutralizeCell — קצה", () => {
  it.each(["=", "+", "-", "@", "=1", "@A1", "-abc", "+abc", "-1.2.3", "-5,5"])(
    "תו/ערך מסוכן בודד או לא-מספרי %j → מנוטרל",
    (input) => {
      expect(neutralizeCell(input)).toBe(`'${input}`);
    }
  );

  it("רווח מוביל לפני טלפון לגיטימי מנוטרל (התנהגות נוכחית, לא קריטית)", () => {
    expect(neutralizeCell(" +972501234567")).toBe("' +972501234567");
  });

  it("מספר שלילי כ-number וכ-bigint/boolean/אובייקט מומרים למחרוזת בלי קריסה", () => {
    expect(neutralizeCell(-5)).toBe("-5");
    expect(neutralizeCell(true)).toBe("true");
    expect(neutralizeCell(0)).toBe("0");
    expect(neutralizeCell(BigInt(7))).toBe("7");
  });

  it("נוסחה שמתחילה אחרי טאב מוביל מנוטרלת (טאב עצמו מסוכן)", () => {
    expect(neutralizeCell("\t=1+1")).toBe("'\t=1+1");
  });

  it("נוסחה אחרי תו RTL/ZW אינה מתחילה בתו מסוכן → ללא שינוי (מתועד)", () => {
    expect(neutralizeCell("‏=1+1")).toBe("‏=1+1");
  });

  it("DDE קלאסי נוטרל", () => {
    expect(neutralizeCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
  });

  it("אידמפוטנטיות חלקית: הפעלה כפולה על ערך מנוטרל אינה מוסיפה עוד '", () => {
    const once = neutralizeCell("=1+1");
    expect(neutralizeCell(once)).toBe(once);
  });

  it.each(["+5-3", "+1 -1", "+1  2", "+1-2-3", "+-1", "+972-", "+1 2", "+123456", "+1 2 3 4 5 6"])(
    "ביטוי חשבוני/מפריד לא תקין או פחות מ-7 ספרות '%s' → מנוטרל",
    (input) => {
      expect(neutralizeCell(input)).toBe(`'${input}`);
    }
  );

  it.each(["+972501234567", "+972 50 123 4567", "050-1234567", "050 123 4567", "+1234567"])(
    "טלפון לגיטימי '%s' (תבנית מותרת, 7+ ספרות) → ללא שינוי",
    (input) => {
      expect(neutralizeCell(input)).toBe(input);
    }
  );
});

describe("buildCsv — קצה", () => {
  it("תא עם מרכאות ונוסחה: ' לפני המרכאות הכפולות והכפלת מרכאות פנימיות", () => {
    const csv = buildCsv(["h"], [['=HYPERLINK("http://x","y")']]);
    expect(csv.split("\r\n")[1]).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });

  it("אין שורות: רק כותרת, ללא CRLF מיותר", () => {
    const csv = buildCsv(["a", "b"], []);
    expect(csv.endsWith("\r\n")).toBe(false);
    expect(csv.split("\r\n")).toHaveLength(1);
  });

  it("שבירת שורה בתוך תא נשמרת בתוך מרכאות ואינה שוברת מבנה", () => {
    const csv = buildCsv(["h"], [["שורה1\nשורה2"]]);
    expect(csv).toContain('"שורה1\nשורה2"');
  });

  it("טלפון עם מקפים ושם עם @ באותה שורה: רק השם מנוטרל", () => {
    const csv = buildCsv(["n", "p"], [["@evil", "050-1234567"]]);
    expect(csv.split("\r\n")[1]).toBe(`"'@evil","050-1234567"`);
  });
});
