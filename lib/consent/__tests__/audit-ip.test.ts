/**
 * בדיקות יחידה ל-`lib/consent/audit-ip.ts` (משימה 18.2, ג'). ללא רשת ו-DB; כתובות דמה בלבד.
 */

import { describe, it, expect } from "vitest";
import {
  getAuditDevice,
  getClientIp,
  MAX_AUDIT_DEVICE_LENGTH,
  MAX_IP_LENGTH,
} from "@/lib/consent/audit-ip";

/** כותרות מדומות (מפתחות באותיות קטנות, כמו ב-Headers) */
function headersOf(record: Record<string, string>) {
  return {
    get: (name: string): string | null => record[name.toLowerCase()] ?? null,
  };
}

describe("getClientIp", () => {
  it("x-vercel-forwarded-for גובר על x-forwarded-for", () => {
    expect(
      getClientIp(
        headersOf({
          "x-vercel-forwarded-for": "198.51.100.7",
          "x-forwarded-for": "203.0.113.42",
        })
      )
    ).toBe("198.51.100.7");
  });

  it("x-forwarded-for: האיבר הראשון בלבד (\"1.2.3.4, 5.6.7.8\" → 1.2.3.4)", () => {
    expect(getClientIp(headersOf({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBe(
      "1.2.3.4"
    );
  });

  it("רווחים סביב האיבר הראשון נחתכים", () => {
    expect(getClientIp(headersOf({ "x-forwarded-for": "  1.2.3.4 ,x" }))).toBe("1.2.3.4");
  });

  it("רק x-real-ip → הוא", () => {
    expect(getClientIp(headersOf({ "x-real-ip": "9.8.7.6" }))).toBe("9.8.7.6");
  });

  it("אין כותרות כלל → null", () => {
    expect(getClientIp(headersOf({}))).toBeNull();
  });

  it("x-forwarded-for ריקה → null (ולא נופלים ל-x-real-ip)", () => {
    expect(
      getClientIp(headersOf({ "x-forwarded-for": "", "x-real-ip": "9.9.9.9" }))
    ).toBeNull();
  });

  it("ערך זבל (לא IP) → null", () => {
    expect(getClientIp(headersOf({ "x-forwarded-for": "<script>alert(1)</script>" }))).toBeNull();
    expect(getClientIp(headersOf({ "x-forwarded-for": "example.com" }))).toBeNull();
    expect(getClientIp(headersOf({ "x-forwarded-for": "999.1.1.1" }))).toBeNull();
  });

  it("ערך ארוך מ-64 תווים → null", () => {
    const long = "1".repeat(MAX_IP_LENGTH + 1);
    expect(getClientIp(headersOf({ "x-forwarded-for": long }))).toBeNull();
  });

  it("IPv6 תקין מתקבל", () => {
    expect(getClientIp(headersOf({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
  });

  it("IPv4 תקין מתקבל", () => {
    expect(getClientIp(headersOf({ "x-forwarded-for": "203.0.113.42" }))).toBe("203.0.113.42");
  });
});

describe("getAuditDevice", () => {
  it("מחזיר את ה-user-agent כמו שהוא כשהוא קצר", () => {
    const ua = "Mozilla/5.0 (iPhone)";
    expect(getAuditDevice(headersOf({ "user-agent": ua }))).toBe(ua);
  });

  it("חותך ל-300 תווים", () => {
    const result = getAuditDevice(headersOf({ "user-agent": "b".repeat(500) }));
    expect(result).toHaveLength(MAX_AUDIT_DEVICE_LENGTH);
  });

  it("אין user-agent → null", () => {
    expect(getAuditDevice(headersOf({}))).toBeNull();
  });
});
