/**
 * lib/whatsapp/__tests__/reminders-cancellation.test.ts
 * Task 21.4 — כיבוד ביטול ידני ב-sendReminders24h/3h (מצבי real ו-mock).
 *
 * Prisma, שירות ה-WhatsApp ושעות השקט ממוקים. ה-"DB" של Message מדומה בזיכרון (findMany/findFirst
 * מיישמים את סינוני status/sourceId/templateId ש-reminders.ts שולח), כך שהבדיקות בודקות התנהגות ולא רק קריאות.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

type Row = {
  id: string;
  sourceType: string;
  sourceId: string;
  templateId: string;
  status: string;
  content: unknown;
};

const h = vi.hoisted(() => ({
  appointmentFindMany: vi.fn(),
  appointmentUpdateMany: vi.fn(),
  messageFindMany: vi.fn(),
  messageFindFirst: vi.fn(),
  messageCreate: vi.fn(),
  messageUpdateMany: vi.fn(),
  messageCount: vi.fn(),
  templateFindUnique: vi.fn(),
  sendTemplate: vi.fn(),
  isQuietHour: vi.fn(),
  isShabbat: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { findMany: h.appointmentFindMany, updateMany: h.appointmentUpdateMany, update: vi.fn() },
    message: {
      findMany: h.messageFindMany,
      findFirst: h.messageFindFirst,
      create: h.messageCreate,
      updateMany: h.messageUpdateMany,
      count: h.messageCount,
    },
    whatsAppTemplate: { findUnique: h.templateFindUnique },
  },
}));
vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: { sendTemplate: h.sendTemplate, parseWebhookEvent: vi.fn() },
}));
// §23 (23.4): שאר הפונקציות של היישום האמיתי (חלון מועד מותר); isAllowedSendTime נגזר מהמוקים לשעות שקט/שבת.
vi.mock("@/lib/whatsapp/quiet-hours", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/whatsapp/quiet-hours")>();
  return {
    ...actual,
    isQuietHour: h.isQuietHour,
    isShabbat: h.isShabbat,
    isAllowedSendTime: (d: Date) => !h.isQuietHour(d) && !h.isShabbat(d),
  };
});

import { sendReminders24h, sendReminders3h } from "@/lib/whatsapp/reminders";

const START = new Date("2026-12-10T09:00:00.000Z");
// §23 (23.4): שונה מ-12.12 (שבת — 3ש' לא נשלחת בשבת) ל-11.12 (שישי 11:00 ישראל), כדי שהתזכורת תהיה due בשני הסוגים.
const MOVED = new Date("2026-12-11T09:00:00.000Z");
const T24 = "appointment_reminder_24h";
const T3 = "appointment_reminder_3h";
const ADDRESS = "כתובת בדיקה, עיר בדיקה";
const HOUR_MS = 60 * 60 * 1000;

/**
 * §23 (23.4): הסינון לפי מועד נעשה ב-JS (לא בשאילתה), לכן ה-`now` של הבדיקה חייב להיות בתוך חלון ההפעלה
 * של התור. התור מתחיל ב-startTime; 24ש' → now = startTime−24ש' (האידיאלי מותר: 11:00 ישראל), 3ש' → startTime−3ש'.
 */
const dueAt = (startTime: Date, kind: string): Date =>
  new Date(startTime.getTime() - (kind === "24h" ? 24 : 3) * HOUR_MS);

let store: Row[] = [];

function apt(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    clientId: `client-${id}`,
    startTime: START,
    status: "SCHEDULED",
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    client: { id: `client-${id}`, firstName: "שרה", lastName: "לוי", phone: "+972501234567" },
    treatment: { name: "טיפול פנים" },
    ...overrides,
  };
}

function cancelRow(sourceId: string, templateId: string, startTime: Date | null, status = "CANCELED"): Row {
  return {
    id: `c-${sourceId}-${templateId}-${status}`,
    sourceType: "appointment",
    sourceId,
    templateId,
    status,
    content: startTime ? { startTime: startTime.toISOString() } : {},
  };
}

function matchesStatus(rowStatus: string, filter: unknown): boolean {
  if (typeof filter === "string") return rowStatus === filter;
  if (filter && typeof filter === "object" && "notIn" in filter) {
    return !(filter as { notIn: string[] }).notIn.includes(rowStatus);
  }
  return true;
}

beforeEach(() => {
  vi.clearAllMocks();
  store = [];
  h.isQuietHour.mockReturnValue(false);
  h.isShabbat.mockReturnValue(false);
  h.appointmentUpdateMany.mockResolvedValue({ count: 1 });
  h.messageCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "new-msg",
    ...data,
  }));
  h.messageUpdateMany.mockResolvedValue({ count: 1 });
  h.messageCount.mockResolvedValue(0);
  h.templateFindUnique.mockImplementation(async ({ where }: { where: { name: string } }) => ({
    name: where.name,
    approvalStatus: "APPROVED",
    contentSid: "HX_TEST",
    approvedByMeta: true,
  }));
  h.sendTemplate.mockResolvedValue({ externalId: "MOCK_TEST_1" });
  h.messageFindMany.mockImplementation(
    async ({ where }: { where: { templateId: string; status: unknown; sourceId: { in: string[] } } }) =>
      store.filter(
        (r) =>
          r.templateId === where.templateId &&
          matchesStatus(r.status, where.status) &&
          where.sourceId.in.includes(r.sourceId),
      ),
  );
  h.messageFindFirst.mockImplementation(
    async ({ where }: { where: { sourceId: string; templateId: string; status?: unknown } }) =>
      store.find(
        (r) =>
          r.sourceId === where.sourceId &&
          r.templateId === where.templateId &&
          matchesStatus(r.status, where.status),
      ) ?? null,
  );
  vi.stubEnv("CLINIC_ADDRESS", ADDRESS);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each([
  { mode: "real", fn: sendReminders24h, template: T24, other: T3, kind: "24h" },
  { mode: "real", fn: sendReminders3h, template: T3, other: T24, kind: "3h" },
  { mode: "mock", fn: sendReminders24h, template: T24, other: T3, kind: "24h" },
  { mode: "mock", fn: sendReminders3h, template: T3, other: T24, kind: "3h" },
])("ביטול תקף — $kind ($mode)", ({ mode, fn, template, other, kind }) => {
  beforeEach(() => {
    vi.stubEnv("WHATSAPP_MODE", mode);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueAt(START, kind));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const sentCount = (r: { sent: number; mocked: number }) => (mode === "real" ? r.sent : r.mocked);

  it("שליפת הביטולים: findMany אחת לריצה עם sourceType/templateId/CANCELED/in ids (ללא RESTORED)", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1"), apt("a2")]);
    await fn();

    expect(h.messageFindMany).toHaveBeenCalledOnce();
    const arg = h.messageFindMany.mock.calls[0][0];
    expect(arg.where).toEqual({
      sourceType: "appointment",
      templateId: template,
      status: "CANCELED",
      sourceId: { in: ["a1", "a2"] },
    });
    expect(JSON.stringify(arg)).not.toContain("RESTORED");
  });

  it("אין מועמדים -> אין שליפת ביטולים", async () => {
    h.appointmentFindMany.mockResolvedValue([]);
    const r = await fn();
    expect(h.messageFindMany).not.toHaveBeenCalled();
    expect(r).toEqual({ sent: 0, skipped: 0, mocked: 0, canceled: 0 });
  });

  it("תור מבוטל (startTime תואם): לא נשלח, בלי Message, בלי claim, canceled=1", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", template, START));

    const r = await fn();

    expect(h.sendTemplate).not.toHaveBeenCalled();
    expect(h.messageCreate).not.toHaveBeenCalled();
    expect(h.appointmentUpdateMany).not.toHaveBeenCalled();
    expect(r).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 1 });
  });

  it("הדילוג לפני תקרת FAILED: count לא נקרא", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", template, START));
    await fn();
    expect(h.messageCount).not.toHaveBeenCalled();
  });

  it("תור שבוטל ואז הועבר (startTime שונה): כן נשלח", async () => {
    vi.setSystemTime(dueAt(MOVED, kind));
    h.appointmentFindMany.mockResolvedValue([apt("a1", { startTime: MOVED })]);
    store.push(cancelRow("a1", template, START));

    const r = await fn();

    expect(h.sendTemplate).toHaveBeenCalledOnce();
    expect(h.messageCreate).toHaveBeenCalledOnce();
    expect(sentCount(r)).toBe(1);
    expect(r.canceled).toBe(0);
    expect(r.skipped).toBe(0);
    if (mode === "real") expect(h.appointmentUpdateMany).toHaveBeenCalled();
    else expect(h.appointmentUpdateMany).not.toHaveBeenCalled();
  });

  it("ביטול מיושן ללא content.startTime לא חוסם", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", template, null));
    const r = await fn();
    expect(sentCount(r)).toBe(1);
    expect(r.canceled).toBe(0);
  });

  it("RESTORED לא חוסם (גם אם startTime תואם)", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", template, START, "RESTORED"));
    const r = await fn();
    expect(sentCount(r)).toBe(1);
    expect(r.canceled).toBe(0);
  });

  it("תור שאינו מבוטל באותה ריצה כן נשלח, והמבוטל לא", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1"), apt("a2")]);
    store.push(cancelRow("a1", template, START));

    const r = await fn();

    expect(h.sendTemplate).toHaveBeenCalledOnce();
    expect(h.messageCreate).toHaveBeenCalledOnce();
    expect(h.messageCreate.mock.calls[0][0].data.sourceId).toBe("a2");
    expect(sentCount(r)).toBe(1);
    expect(r.canceled).toBe(1);
    expect(r.skipped).toBe(1);
  });

  it("ביטול של הסוג השני (תבנית אחרת) אינו חוסם", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", other, START));
    const r = await fn();
    expect(sentCount(r)).toBe(1);
    expect(r.canceled).toBe(0);
  });

  it("ביטול של תור אחר אינו חוסם", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("zzz", template, START));
    const r = await fn();
    expect(sentCount(r)).toBe(1);
  });

  it("הלוג המצטבר כולל ספירה בלבד, בלי מזהים/טלפון", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", template, START));
    await fn();
    const logged = info.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logged).toContain("1");
    expect(logged).not.toContain("a1");
    expect(logged).not.toContain("972");
    info.mockRestore();
  });

  it("בלי ביטולים לא נרשם לוג ביטול", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    await fn();
    expect(info.mock.calls.join(" ")).not.toMatch(/ידנית/);
    info.mockRestore();
  });
});

describe("ביטול 24h לא חוסם 3h לאותו תור", () => {
  it("real: 24h מבוטל, 3h של אותו תור נשלח", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    vi.useFakeTimers({ toFake: ["Date"] });
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", T24, START));

    vi.setSystemTime(dueAt(START, "24h"));
    const r24 = await sendReminders24h();
    vi.setSystemTime(dueAt(START, "3h"));
    const r3 = await sendReminders3h();
    vi.useRealTimers();

    expect(r24.canceled).toBe(1);
    expect(r3).toEqual({ sent: 1, skipped: 0, mocked: 0, canceled: 0 });
  });
});

describe("hasAnyReminderMessage (mock) — CANCELED/RESTORED אינם נספרים", () => {
  beforeEach(() => {
    vi.stubEnv("WHATSAPP_MODE", "mock");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueAt(START, "24h"));
  });
  afterEach(() => vi.useRealTimers());

  it("שורת CANCELED מיושנת של תור שהועבר לא חוסמת: נוצרת שורת MOCK אחת", async () => {
    vi.setSystemTime(dueAt(MOVED, "24h"));
    h.appointmentFindMany.mockResolvedValue([apt("a1", { startTime: MOVED })]);
    store.push(cancelRow("a1", T24, START));
    const r = await sendReminders24h();
    expect(r.mocked).toBe(1);
    expect(h.messageCreate).toHaveBeenCalledOnce();
  });

  it("שורת RESTORED לא נספרת בבדיקה המקדימה", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push(cancelRow("a1", T24, START, "RESTORED"));
    const r = await sendReminders24h();
    expect(r.mocked).toBe(1);
    const where = h.messageFindFirst.mock.calls[0][0].where;
    expect(where.status).toEqual({ notIn: ["CANCELED", "RESTORED"] });
  });

  it("שורת MOCK קיימת עדיין חוסמת (אין הצפה כל 5 דקות)", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    store.push({ ...cancelRow("a1", T24, START, "MOCK"), content: {} });
    const r = await sendReminders24h();
    expect(r).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(h.messageCreate).not.toHaveBeenCalled();
  });

  it("10 ריצות על תור שהועבר (ביטול מיושן): שורת MOCK אחת בלבד", async () => {
    vi.setSystemTime(dueAt(MOVED, "24h"));
    h.appointmentFindMany.mockResolvedValue([apt("a1", { startTime: MOVED })]);
    store.push(cancelRow("a1", T24, START));
    h.messageCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      store.push({
        id: `m${store.length}`,
        sourceType: "appointment",
        sourceId: data.sourceId as string,
        templateId: data.templateId as string,
        status: "MOCK",
        content: {},
      });
      return { id: "new-msg" };
    });
    h.messageUpdateMany.mockImplementation(async () => {
      // sendTemplatedMessage מסמן את השורה כ-MOCK; הדמיה כבר בוצעה ב-create
      return { count: 1 };
    });
    let mocked = 0;
    for (let i = 0; i < 10; i++) mocked += (await sendReminders24h()).mocked;
    expect(mocked).toBe(1);
  });
});

describe("רגרסיית תקרת FAILED (real)", () => {
  beforeEach(() => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueAt(START, "24h"));
  });
  afterEach(() => vi.useRealTimers());

  it("3 FAILED עדיין חוסמים (בלי ביטול)", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    h.messageCount.mockResolvedValue(3);
    const r = await sendReminders24h();
    expect(r).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(h.appointmentUpdateMany).not.toHaveBeenCalled();
    expect(h.sendTemplate).not.toHaveBeenCalled();
  });

  it("שאילתת הספירה סופרת FAILED בלבד (CANCELED לא נספר)", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    await sendReminders24h();
    const countArg = h.messageCount.mock.calls[0][0];
    expect(countArg.where.status).toBe("FAILED");
  });

  it("2 FAILED -> עדיין נשלח", async () => {
    h.appointmentFindMany.mockResolvedValue([apt("a1")]);
    h.messageCount.mockResolvedValue(2);
    const r = await sendReminders24h();
    expect(r.sent).toBe(1);
  });
});
