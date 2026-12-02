/**
 * lib/whatsapp/__tests__/retry-cap.test.ts
 * Task 17.7 (D4) — בדיקות לעזר התקרה (retry-cap.ts): ספירת FAILED, סינון קודי לא-ניסיון, סינון תבנית, לוג מצטבר.
 *
 * Prisma ממוק (message.count בלבד). אין גישה אמיתית ל-DB או לרשת.
 * הבדיקות כוללות מסד מדומה קטן שמפרש את ה-where (כולל OR ו-notIn) כדי לוודא את הסמנטיקה, לא רק את צורת השאילתה.
 *
 * הרצה: `powershell.exe -NoProfile -Command "npx vitest run lib/whatsapp/__tests__/retry-cap.test.ts; exit $LASTEXITCODE"`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const { mockMessageCount } = vi.hoisted(() => ({
  mockMessageCount: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: {
      count: mockMessageCount,
    },
  },
}));

import {
  MAX_FAILED_ATTEMPTS,
  CAP_EXCLUDED_ERROR_CODES,
  buildFailedAttemptsWhere,
  countFailedAttempts,
  hasReachedFailedCap,
  logCapSkips,
} from "@/lib/whatsapp/retry-cap";

// ─── מסד מדומה קטן לפירוש where ─────────────────────────────────────────────

type Row = {
  status: string;
  sourceType: string | null;
  sourceId: string | null;
  templateId: string | null;
  errorCode: string | null;
};

function matchesField(row: Row, field: keyof Row, cond: unknown): boolean {
  const val = row[field];
  if (cond === null) return val === null;
  if (typeof cond === "object" && cond !== null) {
    const c = cond as { in?: unknown[]; notIn?: unknown[] };
    if (c.in) return c.in.includes(val);
    if (c.notIn) return !c.notIn.includes(val);
  }
  return val === cond;
}

function matchesWhere(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") {
      return (cond as Record<string, unknown>[]).some((sub) =>
        Object.entries(sub).every(([f, c]) => matchesField(row, f as keyof Row, c))
      );
    }
    return matchesField(row, key as keyof Row, cond);
  });
}

function makeRow(overrides: Partial<Row> = {}): Row {
  return {
    status: "FAILED",
    sourceType: "appointment",
    sourceId: "apt-1",
    templateId: "appointment_reminder_24h",
    errorCode: "send_error",
    ...overrides,
  };
}

let store: Row[];

beforeEach(() => {
  vi.clearAllMocks();
  store = [];
  mockMessageCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    store.filter((r) => matchesWhere(r, where)).length
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ════════════════════════════════════════════════════════════════════════════════
// קבועים וצורת השאילתה
// ════════════════════════════════════════════════════════════════════════════════

describe("17.7 — קבועים", () => {
  it("MAX_FAILED_ATTEMPTS = 3", () => {
    expect(MAX_FAILED_ATTEMPTS).toBe(3);
  });

  it("קודי ה-FAILED שאינם נספרים: duplicate_run, appointment_not_eligible, confirmation_expired", () => {
    expect([...CAP_EXCLUDED_ERROR_CODES].sort()).toEqual(
      ["appointment_not_eligible", "confirmation_expired", "duplicate_run"].sort()
    );
  });
});

describe("17.7 — buildFailedAttemptsWhere", () => {
  it("כולל status=FAILED ו-sourceType/sourceId", () => {
    const where = buildFailedAttemptsWhere({ sourceType: "follow_up", sourceId: "f-1" });
    expect(where).toMatchObject({ status: "FAILED", sourceType: "follow_up", sourceId: "f-1" });
  });

  it("בלי templateId — לא מוסיף סינון תבנית", () => {
    const where = buildFailedAttemptsWhere({ sourceType: "follow_up", sourceId: "f-1" });
    expect(where).not.toHaveProperty("templateId");
  });

  it("עם templateId — מוסיף סינון תבנית", () => {
    const where = buildFailedAttemptsWhere({
      sourceType: "appointment",
      sourceId: "apt-1",
      templateId: "appointment_reminder_3h",
    });
    expect(where).toMatchObject({ templateId: "appointment_reminder_3h" });
  });

  it("OR: errorCode null (נספר) או errorCode לא ברשימת ההחרגה", () => {
    const where = buildFailedAttemptsWhere({ sourceType: "follow_up", sourceId: "f-1" });
    expect(where.OR).toEqual([
      { errorCode: null },
      { errorCode: { notIn: [...CAP_EXCLUDED_ERROR_CODES] } },
    ]);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// ספירה והשוואה לתקרה
// ════════════════════════════════════════════════════════════════════════════════

describe("17.7 — hasReachedFailedCap / countFailedAttempts", () => {
  it("countFailedAttempts שולח ל-prisma.message.count את ה-where שנבנה", async () => {
    await countFailedAttempts({ sourceType: "follow_up", sourceId: "f-1" });
    expect(mockMessageCount).toHaveBeenCalledWith({
      where: buildFailedAttemptsWhere({ sourceType: "follow_up", sourceId: "f-1" }),
    });
  });

  it("0 / 1 / 2 כשלונות → false", async () => {
    for (const n of [0, 1, 2]) {
      store = Array.from({ length: n }, () => makeRow());
      expect(await hasReachedFailedCap({ sourceType: "appointment", sourceId: "apt-1" })).toBe(false);
    }
  });

  it("3 כשלונות → true (ומעליהם true)", async () => {
    store = Array.from({ length: 3 }, () => makeRow());
    expect(await hasReachedFailedCap({ sourceType: "appointment", sourceId: "apt-1" })).toBe(true);

    store.push(makeRow());
    expect(await hasReachedFailedCap({ sourceType: "appointment", sourceId: "apt-1" })).toBe(true);
  });

  it("duplicate_run לא נספר (גם כשיש הרבה שורות כאלה)", async () => {
    store = Array.from({ length: 5 }, () => makeRow({ errorCode: "duplicate_run" }));
    expect(await countFailedAttempts({ sourceType: "appointment", sourceId: "apt-1" })).toBe(0);
    expect(await hasReachedFailedCap({ sourceType: "appointment", sourceId: "apt-1" })).toBe(false);
  });

  it("appointment_not_eligible ו-confirmation_expired לא נספרים", async () => {
    store = [
      makeRow({ errorCode: "appointment_not_eligible" }),
      makeRow({ errorCode: "confirmation_expired" }),
      makeRow({ errorCode: "appointment_not_eligible" }),
      makeRow({ errorCode: "confirmation_expired" }),
    ];
    expect(await countFailedAttempts({ sourceType: "appointment", sourceId: "apt-1" })).toBe(0);
  });

  it("errorCode null נספר (לא נופל בפילטר notIn של Prisma)", async () => {
    store = [makeRow({ errorCode: null }), makeRow({ errorCode: null }), makeRow({ errorCode: null })];
    expect(await hasReachedFailedCap({ sourceType: "appointment", sourceId: "apt-1" })).toBe(true);
  });

  it("שגיאות שליחה רגילות (no_approved_template, send_error, missing_clinic_address) נספרות", async () => {
    store = [
      makeRow({ errorCode: "no_approved_template" }),
      makeRow({ errorCode: "send_error" }),
      makeRow({ errorCode: "missing_clinic_address" }),
    ];
    expect(await hasReachedFailedCap({ sourceType: "appointment", sourceId: "apt-1" })).toBe(true);
  });

  it("הודעות שאינן FAILED (PENDING/SENT/MOCK) לא נספרות", async () => {
    store = [
      makeRow({ status: "PENDING", errorCode: null }),
      makeRow({ status: "SENT", errorCode: null }),
      makeRow({ status: "MOCK", errorCode: null }),
    ];
    expect(await countFailedAttempts({ sourceType: "appointment", sourceId: "apt-1" })).toBe(0);
  });

  it("סינון לפי sourceId/sourceType — לא סופרים תור/מעקב אחר", async () => {
    store = [
      makeRow({ sourceId: "apt-2" }),
      makeRow({ sourceType: "follow_up", sourceId: "apt-1" }),
    ];
    expect(await countFailedAttempts({ sourceType: "appointment", sourceId: "apt-1" })).toBe(0);
  });

  it("סינון templateId: 24h נחסם, 3h לאותו תור לא נחסם", async () => {
    store = Array.from({ length: 3 }, () => makeRow({ templateId: "appointment_reminder_24h" }));

    expect(
      await hasReachedFailedCap({
        sourceType: "appointment",
        sourceId: "apt-1",
        templateId: "appointment_reminder_24h",
      })
    ).toBe(true);
    expect(
      await hasReachedFailedCap({
        sourceType: "appointment",
        sourceId: "apt-1",
        templateId: "appointment_reminder_3h",
      })
    ).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// לוג מצטבר
// ════════════════════════════════════════════════════════════════════════════════

describe("17.7 — logCapSkips (שורת לוג אחת לריצה, בלי PII)", () => {
  it("skipped=0 → אין לוג", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    logCapSkips(0);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("skipped=2 → שורת לוג אחת עם הספירה ומגבלת 3", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    logCapSkips(2);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const line = String(warnSpy.mock.calls[0][0]);
    expect(line).toContain("2 הודעות דולגו");
    expect(line).toContain("מגבלת 3 כשלונות");
  });
});
