/**
 * בדיקות לעזרי הייצוא — נטרול הזרקת נוסחאות (§18.7).
 *
 * נתוני דמה בלבד (ללא PII אמיתי).
 *
 * בודק:
 * 1. neutralizeCell: תווים מסוכנים בתחילת תא מקבלים `'`.
 * 2. neutralizeCell: רווחים מובילים לפני תו מסוכן — עדיין מנוטרל.
 * 3. neutralizeCell: חריגים בטוחים (טלפון, מספר שלילי) נשמרים ללא שינוי.
 * 4. neutralizeCell: טקסט רגיל, עברית, ריק, null/undefined, מספרים — ללא שינוי.
 * 5. neutralizeCell: לא מכפיל `'` קיים.
 * 6. buildCsv: מנטרל תאים וכותרות; מרכאות פנימיות מוכפלות; BOM ו-CRLF נשמרים.
 *
 * הרצה: `npx vitest run lib/exports/__tests__/csv.test.ts`
 */

import { describe, it, expect } from "vitest";
import { buildCsv, neutralizeCell, UTF8_BOM } from "@/lib/exports/csv";

describe("neutralizeCell — תווים מסוכנים בתחילת תא", () => {
  it.each([
    ["=SUM(A1)", "'=SUM(A1)"],
    ["+1+1", "'+1+1"],
    ["-cmd|' /C calc'!A0", "'-cmd|' /C calc'!A0"],
    ["@SUM(1)", "'@SUM(1)"],
    ["\tx", "'\tx"],
    ["\rx", "'\rx"],
    ["=HYPERLINK(\"http://x\")", "'=HYPERLINK(\"http://x\")"],
  ])("מנטרל %j", (input, expected) => {
    expect(neutralizeCell(input)).toBe(expected);
  });

  it("רווחים מובילים לפני תו מסוכן — עדיין מנוטרל", () => {
    expect(neutralizeCell("  =1+1")).toBe("'  =1+1");
    expect(neutralizeCell(" @x")).toBe("' @x");
  });

  it("סימן מסוכן שאינו בתחילת הטקסט — לא מנוטרל", () => {
    expect(neutralizeCell("שלום =1")).toBe("שלום =1");
    expect(neutralizeCell("a+b")).toBe("a+b");
  });

  it("מחרוזת שמתחילה ב-' כבר — לא מכפילים", () => {
    expect(neutralizeCell("'=1+1")).toBe("'=1+1");
  });
});

describe("neutralizeCell — חריגים בטוחים", () => {
  it.each(["+972501234567", "050-1234567", "-5", "-5.5", "+972 50-123-4567"])(
    "%j נשאר ללא שינוי",
    (input) => {
      expect(neutralizeCell(input)).toBe(input);
    }
  );

  it("מספר שלילי כמספר JS (-5) נשאר ללא שינוי", () => {
    expect(neutralizeCell(-5)).toBe("-5");
  });

  it("חריג הטלפון לא מכסה + פנימי", () => {
    expect(neutralizeCell("+1+1")).toBe("'+1+1");
  });
});

describe("neutralizeCell — ערכים רגילים ללא שינוי", () => {
  it.each(["שרה כהן", "תל אביב", "abc", "0501234567", "הערה: לא מגיעה"])(
    "%j נשאר ללא שינוי",
    (input) => {
      expect(neutralizeCell(input)).toBe(input);
    }
  );

  it("מחרוזת ריקה נשארת ריקה", () => {
    expect(neutralizeCell("")).toBe("");
  });

  it("null ו-undefined הופכים למחרוזת ריקה", () => {
    expect(neutralizeCell(null)).toBe("");
    expect(neutralizeCell(undefined)).toBe("");
  });

  it("מספר חיובי נשאר כמחרוזת ללא שינוי", () => {
    expect(neutralizeCell(42)).toBe("42");
    expect(neutralizeCell(0)).toBe("0");
  });
});

describe("buildCsv — נטרול תאים וכותרות", () => {
  it("מנטרל תא עם נוסחה ומוסיף ' לפני המרכאות העוטפות", () => {
    const csv = buildCsv(["שם"], [["=HYPERLINK(\"x\")"]]);
    const lines = csv.replace(UTF8_BOM, "").split("\r\n");
    expect(lines[1]).toBe(`"'=HYPERLINK(""x"")"`);
  });

  it("מנטרל כותרת שמתחילה בתו מסוכן", () => {
    const csv = buildCsv(["=כותרת"], []);
    expect(csv.replace(UTF8_BOM, "")).toBe(`"'=כותרת"`);
  });

  it("טלפון עם + מוביל לא מנוטרל בשורת CSV", () => {
    const csv = buildCsv(["טלפון"], [["+972501234567"]]);
    expect(csv.replace(UTF8_BOM, "").split("\r\n")[1]).toBe(`"+972501234567"`);
  });

  it("מרכאות פנימיות עדיין מוכפלות", () => {
    const csv = buildCsv(["הערה"], [['שם "מיוחד"']]);
    expect(csv.replace(UTF8_BOM, "").split("\r\n")[1]).toBe(
      `"שם ""מיוחד"""`
    );
  });

  it("BOM בתחילת הפלט ו-CRLF בין השורות נשמרים", () => {
    const csv = buildCsv(["א", "ב"], [["1", "2"], ["3", "4"]]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(3);
  });

  it("נתונים תקינים נשארים זהים לפני התיקון (ללא נוסחאות)", () => {
    const csv = buildCsv(["שם", "עיר"], [["שרה", "תל אביב"]]);
    expect(csv).toBe(`${UTF8_BOM}"שם","עיר"\r\n"שרה","תל אביב"`);
  });

  it("ערכים חסרים (null/undefined) נכתבים כתא ריק", () => {
    const csv = buildCsv(["א", "ב"], [[null as unknown as string, undefined as unknown as string]]);
    expect(csv.replace(UTF8_BOM, "").split("\r\n")[1]).toBe(`"",""`);
  });
});
