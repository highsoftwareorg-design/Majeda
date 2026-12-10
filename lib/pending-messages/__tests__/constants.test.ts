/**
 * lib/pending-messages/__tests__/constants.test.ts
 * Task 21.1 — בדיקות לעזרים הטהורים: isValidCancellation, buildPendingKey, parsePendingKey.
 * ללא DB וללא רשת.
 */

import { describe, it, expect } from "vitest";
import {
  CANCELED_STATUS,
  RESTORED_STATUS,
  CANCELED_ERROR_CODE,
  PENDING_MESSAGE_KINDS,
  PENDING_KIND_LABELS,
  PENDING_REASON_CODES,
  PENDING_REASON_TEXT,
  isValidCancellation,
  buildPendingKey,
  parsePendingKey,
} from "@/lib/pending-messages/constants";

const START = new Date("2026-12-10T09:00:00.000Z");

describe("קבועים", () => {
  it("ערכי הסטטוס וקוד השגיאה", () => {
    expect(CANCELED_STATUS).toBe("CANCELED");
    expect(RESTORED_STATUS).toBe("RESTORED");
    expect(CANCELED_ERROR_CODE).toBe("canceled_by_admin");
  });

  it("לכל סוג יש תווית עברית ולכל קוד סיבה יש טקסט", () => {
    for (const kind of PENDING_MESSAGE_KINDS) {
      expect(PENDING_KIND_LABELS[kind]).toMatch(/[֐-׿]/);
    }
    for (const code of PENDING_REASON_CODES) {
      expect(PENDING_REASON_TEXT[code]).toMatch(/[֐-׿]/);
    }
  });
});

describe("isValidCancellation", () => {
  it("CANCELED עם startTime תואם -> true", () => {
    expect(
      isValidCancellation({ status: "CANCELED", content: { startTime: START.toISOString() } }, START),
    ).toBe(true);
  });

  it("תואם לפי getTime גם עם Date נפרד באותו ערך", () => {
    expect(
      isValidCancellation(
        { status: "CANCELED", content: { startTime: "2026-12-10T09:00:00.000Z" } },
        new Date(START.getTime()),
      ),
    ).toBe(true);
  });

  it("תואם גם בייצוג ISO עם אופסט (אותו רגע)", () => {
    expect(
      isValidCancellation(
        { status: "CANCELED", content: { startTime: "2026-12-10T11:00:00.000+02:00" } },
        START,
      ),
    ).toBe(true);
  });

  it("CANCELED עם startTime שונה (תור הועבר) -> false", () => {
    expect(
      isValidCancellation(
        { status: "CANCELED", content: { startTime: "2026-12-11T09:00:00.000Z" } },
        START,
      ),
    ).toBe(false);
  });

  it("הפרש של אלפית שנייה אחת -> false", () => {
    expect(
      isValidCancellation(
        { status: "CANCELED", content: { startTime: "2026-12-10T09:00:00.001Z" } },
        START,
      ),
    ).toBe(false);
  });

  it("RESTORED עם startTime תואם -> false", () => {
    expect(
      isValidCancellation({ status: "RESTORED", content: { startTime: START.toISOString() } }, START),
    ).toBe(false);
  });

  it("RESTORED ללא currentStartTime (מעקבים) -> false", () => {
    expect(isValidCancellation({ status: "RESTORED", content: {} })).toBe(false);
  });

  it("סטטוסים אחרים (PENDING/FAILED/SENT) -> false", () => {
    for (const status of ["PENDING", "FAILED", "SENT", "canceled", ""]) {
      expect(isValidCancellation({ status, content: { startTime: START.toISOString() } }, START)).toBe(false);
      expect(isValidCancellation({ status, content: null })).toBe(false);
    }
  });

  it("CANCELED בלי content.startTime -> false כשנתון currentStartTime", () => {
    expect(isValidCancellation({ status: "CANCELED", content: {} }, START)).toBe(false);
    expect(isValidCancellation({ status: "CANCELED", content: null }, START)).toBe(false);
    expect(isValidCancellation({ status: "CANCELED", content: undefined }, START)).toBe(false);
  });

  it("content לא תקין (מחרוזת/מספר/מערך/startTime לא מחרוזת/תאריך שבור) -> false", () => {
    expect(isValidCancellation({ status: "CANCELED", content: "x" }, START)).toBe(false);
    expect(isValidCancellation({ status: "CANCELED", content: 5 }, START)).toBe(false);
    expect(isValidCancellation({ status: "CANCELED", content: [START.toISOString()] }, START)).toBe(false);
    expect(isValidCancellation({ status: "CANCELED", content: { startTime: START.getTime() } }, START)).toBe(false);
    expect(isValidCancellation({ status: "CANCELED", content: { startTime: "לא תאריך" } }, START)).toBe(false);
  });

  it("מעקב (ללא currentStartTime): CANCELED מספיק, גם בלי content", () => {
    expect(isValidCancellation({ status: "CANCELED", content: null })).toBe(true);
    expect(isValidCancellation({ status: "CANCELED", content: { followUpId: "f1" } })).toBe(true);
  });
});

describe("buildPendingKey / parsePendingKey", () => {
  it("round trip לכל הסוגים", () => {
    for (const kind of PENDING_MESSAGE_KINDS) {
      const key = buildPendingKey(kind, "clx123ABC_-9");
      expect(key).toBe(`${kind}:clx123ABC_-9`);
      expect(parsePendingKey(key)).toEqual({ kind, id: "clx123ABC_-9" });
    }
  });

  it("סוג לא מוכר -> null", () => {
    expect(parsePendingKey("unknown:abc")).toBeNull();
    expect(parsePendingKey("Reminder_24h:abc")).toBeNull();
  });

  it("חסר מפריד / סוג ריק / id ריק -> null", () => {
    expect(parsePendingKey("reminder_24h")).toBeNull();
    expect(parsePendingKey(":abc")).toBeNull();
    expect(parsePendingKey("reminder_24h:")).toBeNull();
    expect(parsePendingKey("")).toBeNull();
  });

  it("id לא בטוח (רווח, נקודתיים נוספים, נתיב, תווים מיוחדים, עברית) -> null", () => {
    expect(parsePendingKey("followup:a b")).toBeNull();
    expect(parsePendingKey("followup:a:b")).toBeNull();
    expect(parsePendingKey("followup:../etc")).toBeNull();
    expect(parsePendingKey("followup:a;DROP")).toBeNull();
    expect(parsePendingKey("followup:שלום")).toBeNull();
  });

  it("id ארוך מ-100 תווים -> null; בדיוק 100 -> תקין", () => {
    expect(parsePendingKey(`confirmation:${"a".repeat(101)}`)).toBeNull();
    expect(parsePendingKey(`confirmation:${"a".repeat(100)}`)).not.toBeNull();
  });

  it("קלט שאינו מחרוזת -> null", () => {
    expect(parsePendingKey(null)).toBeNull();
    expect(parsePendingKey(undefined)).toBeNull();
    expect(parsePendingKey(123)).toBeNull();
    expect(parsePendingKey({})).toBeNull();
  });
});
