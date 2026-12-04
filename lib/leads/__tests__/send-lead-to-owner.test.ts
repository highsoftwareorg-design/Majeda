/**
 * בדיקות `sendLeadToOwner` (PLAN 19.15). הכול מול mocks: ללא DB, ללא Twilio.
 * כל הערכים פיקטיביים.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  messageCreate: vi.fn(),
  messageCount: vi.fn(),
  messageFindFirst: vi.fn(),
  messageUpdate: vi.fn(),
  messageUpdateMany: vi.fn(),
  messageFindMany: vi.fn(),
  sendTemplatedMessage: vi.fn(),
  getAdminWhatsAppRecipient: vi.fn(),
  isRealMode: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: {
      create: mocks.messageCreate,
      count: mocks.messageCount,
      findFirst: mocks.messageFindFirst,
      update: mocks.messageUpdate,
      updateMany: mocks.messageUpdateMany,
      findMany: mocks.messageFindMany,
    },
  },
}));

vi.mock("@/lib/followups/admin-recipient", () => ({
  getAdminWhatsAppRecipient: mocks.getAdminWhatsAppRecipient,
}));

// המודול האמיתי מושך prisma; כאן רק israelDayKey (YYYY-MM-DD לפי Asia/Jerusalem).
vi.mock("@/lib/followups/admin-whatsapp", () => ({
  israelDayKey: (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jerusalem",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d),
}));

vi.mock("@/lib/whatsapp/mode", () => ({ isRealMode: mocks.isRealMode }));

vi.mock("@/lib/whatsapp/send-with-template", () => ({
  sendTemplatedMessage: mocks.sendTemplatedMessage,
}));

import { sendLeadToOwner } from "../send-lead-to-owner";
import {
  ADMIN_NEW_LEAD_SOURCE_TYPE,
  ADMIN_NEW_LEAD_TEMPLATE_NAME,
  LEAD_DEDUPE_WINDOW_MINUTES,
  LEAD_NOTIFY_DAILY_CAP,
  LEAD_SEND_TOTAL_BUDGET_MS,
  hashLeadPhone,
} from "../lead-notify-policy";
import type { LeadTemplateValues } from "../lead-message-values";

const NOW = new Date("2026-12-06T10:00:00.000Z");
const SECRET = "test-only-secret-not-real";
const RECIPIENT = "+972500000000";

const VALUES: LeadTemplateValues = {
  leadName: "פלונית בדיקה",
  leadPhone: "0501234567",
  leadTreatment: "טיפול בדיקה",
  leadNote: "הערת בדיקה פיקטיבית",
};
const PII = [
  VALUES.leadName,
  VALUES.leadPhone,
  VALUES.leadTreatment,
  VALUES.leadNote,
];

let rowCounter = 0;
let consoleSpies: ReturnType<typeof vi.spyOn>[] = [];

function allMessageArgs(): string {
  return JSON.stringify([
    ...mocks.messageCreate.mock.calls,
    ...mocks.messageCount.mock.calls,
    ...mocks.messageFindFirst.mock.calls,
    ...mocks.messageUpdate.mock.calls,
    ...mocks.messageUpdateMany.mock.calls,
  ]);
}

function consoleOutput(): string {
  return JSON.stringify(consoleSpies.flatMap((s) => s.mock.calls));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  rowCounter = 0;
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.messageCreate.mockImplementation(async () => ({
    id: `row-${++rowCounter}`,
  }));
  mocks.messageCount.mockResolvedValue(0);
  mocks.messageFindFirst.mockResolvedValue(null);
  mocks.getAdminWhatsAppRecipient.mockReturnValue(RECIPIENT);
  mocks.isRealMode.mockReturnValue(true);
  mocks.sendTemplatedMessage.mockResolvedValue({ ok: true });
  vi.stubEnv("LEAD_HASH_SECRET", SECRET);
  consoleSpies = (["log", "warn", "error", "info", "debug"] as const).map((k) =>
    vi.spyOn(console, k).mockImplementation(() => {})
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("sendLeadToOwner: הצלחה (real)", () => {
  it("שולח הודעה אחת עם התבנית והערכים, ושורת Message ללא PII", async () => {
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: true, reason: "sent" });
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledTimes(1);
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledWith({
      to: RECIPIENT,
      templateName: ADMIN_NEW_LEAD_TEMPLATE_NAME,
      values: VALUES,
      messageId: "row-1",
    });
    expect(ADMIN_NEW_LEAD_TEMPLATE_NAME).toBe("admin_new_lead");

    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
    const data = mocks.messageCreate.mock.calls[0][0].data;
    expect(data.clientId).toBeNull();
    expect(data.sourceType).toBe(ADMIN_NEW_LEAD_SOURCE_TYPE);
    expect(data.status).toBe("PENDING");
    expect(data.direction).toBe("outbound");
    expect(data.channel).toBe("whatsapp");
    expect(data.templateId).toBeNull();
    expect("content" in data).toBe(false);
    expect(data.sourceId).toBe(hashLeadPhone(VALUES.leadPhone, SECRET));
  });

  it("אין שם, טלפון, טיפול או הערה באף ארגומנט של prisma.message.*", async () => {
    await sendLeadToOwner(VALUES, NOW);
    const dump = allMessageArgs();
    for (const p of PII) expect(dump).not.toContain(p);
    expect(dump).not.toContain(RECIPIENT);
  });
});

describe("sendLeadToOwner: ניסיונות חוזרים", () => {
  it("כשל חולף: עד 3 ניסיונות, שורת Message חדשה לכל ניסיון", async () => {
    mocks.sendTemplatedMessage.mockResolvedValue({
      ok: false,
      errorCode: "send_error",
    });
    const promise = sendLeadToOwner(VALUES, NOW);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(1500);
    const res = await promise;

    expect(res).toEqual({ delivered: false, reason: "send_failed" });
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledTimes(3);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(3);
    const ids = mocks.sendTemplatedMessage.mock.calls.map((c) => c[0].messageId);
    expect(ids).toEqual(["row-1", "row-2", "row-3"]);
  });

  it("כשל חולף ואז הצלחה: שני ניסיונות ו-sent", async () => {
    mocks.sendTemplatedMessage
      .mockResolvedValueOnce({ ok: false, errorCode: "send_error" })
      .mockResolvedValueOnce({ ok: true });
    const promise = sendLeadToOwner(VALUES, NOW);
    await vi.advanceTimersByTimeAsync(500);
    const res = await promise;

    expect(res).toEqual({ delivered: true, reason: "sent" });
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledTimes(2);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(2);
  });

  it("כשל קבוע (no_approved_template): ניסיון אחד בלבד", async () => {
    mocks.sendTemplatedMessage.mockResolvedValue({
      ok: false,
      errorCode: "no_approved_template",
    });
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: false, reason: "send_failed" });
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledTimes(1);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
  });

  it("כשל ביצירת שורת Message נחשב חולף ולא זורק", async () => {
    mocks.messageCreate.mockRejectedValue(new Error("db down"));
    const promise = sendLeadToOwner(VALUES, NOW);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(1500);
    const res = await promise;

    expect(res).toEqual({ delivered: false, reason: "send_failed" });
    expect(mocks.sendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("חריגת תקציב כולל (6000ms): send_failed ולא מתחילים ניסיון נוסף", async () => {
    expect(LEAD_SEND_TOTAL_BUDGET_MS).toBe(6000);
    mocks.sendTemplatedMessage.mockImplementation(() => new Promise(() => {}));
    const promise = sendLeadToOwner(VALUES, NOW);
    await vi.advanceTimersByTimeAsync(LEAD_SEND_TOTAL_BUDGET_MS + 10);
    const res = await promise;

    expect(res).toEqual({ delivered: false, reason: "send_failed" });
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledTimes(1);
  });

  it("sendTemplatedMessage זורק: הפונקציה לא זורקת, ונתוני הפנייה לא נרשמים בלוג", async () => {
    mocks.sendTemplatedMessage.mockRejectedValue(
      new Error(`boom ${VALUES.leadName} ${VALUES.leadPhone}`)
    );
    const promise = sendLeadToOwner(VALUES, NOW);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(promise).resolves.toEqual({
      delivered: false,
      reason: "send_failed",
    });
    const out = consoleOutput();
    for (const p of PII) expect(out).not.toContain(p);
  });
});

describe("sendLeadToOwner: תקרה יומית", () => {
  it("הגעה לתקרה: daily_cap ללא שליחה וללא יצירת שורה", async () => {
    mocks.messageCount.mockResolvedValue(LEAD_NOTIFY_DAILY_CAP);
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: false, reason: "daily_cap" });
    expect(mocks.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });

  it("מתחת לתקרה: שולח; שאילתת הספירה מוציאה FAILED ו-MOCK ומסננת לפי sourceType", async () => {
    mocks.messageCount.mockResolvedValue(LEAD_NOTIFY_DAILY_CAP - 1);
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res.reason).toBe("sent");
    const where = mocks.messageCount.mock.calls[0][0].where;
    expect(where.sourceType).toBe(ADMIN_NEW_LEAD_SOURCE_TYPE);
    expect(where.status).toEqual({ notIn: ["FAILED", "MOCK"] });
    expect(where.createdAt.gte).toBeInstanceOf(Date);
    expect(where.createdAt.gte.getTime()).toBeLessThanOrEqual(NOW.getTime());
    // תחילת היום הישראלי: לכל היותר 24 שעות אחורה
    expect(NOW.getTime() - where.createdAt.gte.getTime()).toBeLessThan(
      24 * 3_600_000
    );
  });

  it("ספירה שנכשלה (זריקה) לא זורקת החוצה ולא שולחת", async () => {
    mocks.messageCount.mockRejectedValue(new Error("db"));
    const res = await sendLeadToOwner(VALUES, NOW);
    expect(res).toEqual({ delivered: false, reason: "send_failed" });
    expect(mocks.sendTemplatedMessage).not.toHaveBeenCalled();
  });
});

describe("sendLeadToOwner: dedupe", () => {
  it("עם LEAD_HASH_SECRET ושליחה אחרונה בתוך החלון: duplicate (delivered:true) ללא שליחה", async () => {
    mocks.messageFindFirst.mockResolvedValue({
      createdAt: new Date(NOW.getTime() - 5 * 60_000),
    });
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: true, reason: "duplicate" });
    expect(mocks.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(mocks.messageCreate).not.toHaveBeenCalled();

    const where = mocks.messageFindFirst.mock.calls[0][0].where;
    expect(where.sourceType).toBe(ADMIN_NEW_LEAD_SOURCE_TYPE);
    expect(where.sourceId).toBe(hashLeadPhone(VALUES.leadPhone, SECRET));
    expect(where.status).toEqual({ notIn: ["FAILED", "MOCK"] });
    expect(where.createdAt.gte.getTime()).toBe(
      NOW.getTime() - LEAD_DEDUPE_WINDOW_MINUTES * 60_000
    );
  });

  it("אחרי החלון: שולח", async () => {
    mocks.messageFindFirst.mockResolvedValue({
      createdAt: new Date(NOW.getTime() - (LEAD_DEDUPE_WINDOW_MINUTES + 1) * 60_000),
    });
    const res = await sendLeadToOwner(VALUES, NOW);
    expect(res).toEqual({ delivered: true, reason: "sent" });
    expect(mocks.sendTemplatedMessage).toHaveBeenCalledTimes(1);
  });

  it("אין שורה אחרונה: שולח", async () => {
    mocks.messageFindFirst.mockResolvedValue(null);
    const res = await sendLeadToOwner(VALUES, NOW);
    expect(res.reason).toBe("sent");
  });

  it("בלי LEAD_HASH_SECRET: אין dedupe, sourceId אקראי (לא hash), ואין כשל", async () => {
    vi.stubEnv("LEAD_HASH_SECRET", "");
    mocks.messageFindFirst.mockResolvedValue({ createdAt: NOW });
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: true, reason: "sent" });
    expect(mocks.messageFindFirst).not.toHaveBeenCalled();
    const sourceId = mocks.messageCreate.mock.calls[0][0].data.sourceId;
    expect(sourceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(sourceId).not.toBe(hashLeadPhone(VALUES.leadPhone, SECRET));
  });

  it("בלי סוד: שתי פניות עוקבות מקבלות sourceId שונה", async () => {
    vi.stubEnv("LEAD_HASH_SECRET", "");
    await sendLeadToOwner(VALUES, NOW);
    await sendLeadToOwner(VALUES, NOW);
    const [a, b] = mocks.messageCreate.mock.calls.map((c) => c[0].data.sourceId);
    expect(a).not.toBe(b);
  });
});

describe("sendLeadToOwner: נמען ומצב mock", () => {
  it("אין נמען: no_recipient ללא שליחה וללא שורה", async () => {
    mocks.getAdminWhatsAppRecipient.mockReturnValue(null);
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: false, reason: "no_recipient" });
    expect(mocks.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });

  it("מצב mock: שורת MOCK אחת, בלי sendTemplatedMessage ובלי ספירה", async () => {
    mocks.isRealMode.mockReturnValue(false);
    const res = await sendLeadToOwner(VALUES, NOW);

    expect(res).toEqual({ delivered: false, reason: "mock_mode" });
    expect(mocks.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
    const data = mocks.messageCreate.mock.calls[0][0].data;
    expect(data.status).toBe("MOCK");
    expect(data.clientId).toBeNull();
    expect(data.sourceType).toBe(ADMIN_NEW_LEAD_SOURCE_TYPE);
    expect("content" in data).toBe(false);
    expect(mocks.messageCount).not.toHaveBeenCalled();
    expect(mocks.messageFindFirst).not.toHaveBeenCalled();

    const dump = allMessageArgs();
    for (const p of PII) expect(dump).not.toContain(p);
  });

  it("מצב mock: גם כשהתקרה מלאה במונה, לא נספר ולא חוסם", async () => {
    mocks.isRealMode.mockReturnValue(false);
    mocks.messageCount.mockResolvedValue(9999);
    const res = await sendLeadToOwner(VALUES, NOW);
    expect(res.reason).toBe("mock_mode");
  });

  it("מצב mock: יצירת שורה שנכשלה לא זורקת", async () => {
    mocks.isRealMode.mockReturnValue(false);
    mocks.messageCreate.mockRejectedValue(new Error("db"));
    await expect(sendLeadToOwner(VALUES, NOW)).resolves.toEqual({
      delivered: false,
      reason: "send_failed",
    });
  });
});

describe("sendLeadToOwner: פרטיות בלוג", () => {
  const scenarios: Array<[string, () => void]> = [
    ["הצלחה", () => {}],
    ["אין נמען", () => mocks.getAdminWhatsAppRecipient.mockReturnValue(null)],
    ["תקרה", () => mocks.messageCount.mockResolvedValue(LEAD_NOTIFY_DAILY_CAP)],
    [
      "כשל קבוע",
      () =>
        mocks.sendTemplatedMessage.mockResolvedValue({
          ok: false,
          errorCode: "no_approved_template",
        }),
    ],
    ["mock", () => mocks.isRealMode.mockReturnValue(false)],
  ];

  it.each(scenarios)("%s: console.* ללא שם, טלפון, טיפול או הערה", async (_n, setup) => {
    setup();
    await sendLeadToOwner(VALUES, NOW);
    const out = consoleOutput();
    for (const p of PII) expect(out).not.toContain(p);
    expect(out).not.toContain(RECIPIENT);
  });
});
