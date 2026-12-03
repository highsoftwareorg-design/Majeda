/**
 * בדיקות קצה נוספות ל-deriveR2Key (משימה 18.6). נתוני דמה בלבד.
 *
 * הרצה: `npx vitest run lib/consent/__tests__/r2-key-edge.test.ts`
 */

import { describe, it, expect } from "vitest";
import { deriveR2Key } from "@/lib/consent/r2-key";

const BASE = "https://cdn.example.com";

describe("deriveR2Key — קצה", () => {
  it("URL legacy כללי עם query/hash: נגזר מ-pathname בלבד (בלי query)", () => {
    expect(
      deriveR2Key("https://other.example.org/consents/c1/s1.pdf?X-Amz=1#frag")
    ).toBe("consents/c1/s1.pdf");
  });

  it("%00 ו-%5C מקודדים → null", () => {
    expect(deriveR2Key("https://other.example.org/consents/c1/s%001.pdf")).toBeNull();
    expect(deriveR2Key("https://other.example.org/consents/c1%5Cs1.pdf")).toBeNull();
  });

  it("רצף %252e%252e (קידוד כפול) לא נפתח לנתיב מסוכן", () => {
    const key = deriveR2Key("https://other.example.org/consents/%252e%252e/x.pdf");
    // מפוענח פעם אחת בלבד → "%2e%2e" ולא ".."; אין מעבר תיקיות
    expect(key === null || !key.includes("..")).toBe(true);
  });

  it("סלאשים כפולים מובילים בנתיב גולמי מוסרים", () => {
    expect(deriveR2Key("//consents/c1/s1.pdf")).toBe("consents/c1/s1.pdf");
  });

  it("קידומת consents בלי סלאש (consentsX/...) → null", () => {
    expect(deriveR2Key("consentsX/c1/s1.pdf")).toBeNull();
  });

  it("אותיות גדולות בקידומת הציבורית מתאימות (השוואה לא רגישה לרישיות)", () => {
    expect(
      deriveR2Key("HTTPS://CDN.EXAMPLE.COM/consents/c1/s1.pdf", BASE)
    ).toBe("consents/c1/s1.pdf");
  });

  it("דומיין שמתחיל בקידומת הציבורית (cdn.example.com.evil) לא מוסר כקידומת", () => {
    expect(
      deriveR2Key("https://cdn.example.com.evil.net/consents/c1/s1.pdf", BASE)
    ).toBe("consents/c1/s1.pdf"); // נגזר מ-pathname בלבד; ה-presign הוא מול הדלי שלנו
  });

  it("publicBase ריק/רווחים מתנהג כמו חסר", () => {
    expect(deriveR2Key("https://x.example.org/consents/c1/s1.pdf", "  ")).toBe(
      "consents/c1/s1.pdf"
    );
  });

  it("URL עם קידומת ציבורית ו-query/hash → המפתח אינו כולל query או hash", () => {
    expect(deriveR2Key(`${BASE}/consents/c1/s1.pdf?v=1`, BASE)).toBe(
      "consents/c1/s1.pdf"
    );
    expect(deriveR2Key(`${BASE}/consents/c1/s1.pdf?v=1#frag`, BASE)).toBe(
      "consents/c1/s1.pdf"
    );
  });

  it("קידומת ציבורית עם נתיב בסיס (bucket): נתיב הבסיס מוסר מ-pathname", () => {
    expect(
      deriveR2Key(`${BASE}/bucket/consents/c1/s1.pdf?X-Amz=1`, `${BASE}/bucket/`)
    ).toBe("consents/c1/s1.pdf");
  });

  it("קידומת ציבורית עם מפתח מקודד ו-query → מפוענח, בלי query", () => {
    expect(
      deriveR2Key(`${BASE}/consents/c1/s%201.pdf?v=1`, BASE)
    ).toBe("consents/c1/s 1.pdf");
  });

  it("קידומת ציבורית עם מפתח שאינו consents/ אחרי ה-query → null", () => {
    expect(deriveR2Key(`${BASE}/other/s1.pdf?consents/c1/x.pdf`, BASE)).toBeNull();
  });
});
