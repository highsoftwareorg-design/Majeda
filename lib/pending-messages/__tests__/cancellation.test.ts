/**
 * lib/pending-messages/__tests__/cancellation.test.ts
 * Task 21.3 — בדיקות לשכבת הביטול (cancelReminder / cancelPendingConfirmation / cancelFollowUp) עם Prisma ממוק.
 * אין DB, אין רשת. נתוני הבדיקה פיקטיביים.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const {
  mockAppointmentFindUnique,
  mockMessageFindMany,
  mockMessageFindUnique,
  mockMessageCreate,
  mockMessageUpdateMany,
  mockMessageCount,
  mockFollowUpFindUnique,
  mockFollowUpUpdateMany,
  mockTx,
  mockTransaction,
} = vi.hoisted(() => {
  const mockFollowUpFindUnique = vi.fn();
  const mockFollowUpUpdateMany = vi.fn();
  const mockMessageCreate = vi.fn();
  const mockTx = {
    followUp: { findUnique: mockFollowUpFindUnique, updateMany: mockFollowUpUpdateMany },
    message: { create: mockMessageCreate },
  };
  return {
    mockAppointmentFindUnique: vi.fn(),
    mockMessageFindMany: vi.fn(),
    mockMessageFindUnique: vi.fn(),
    mockMessageCreate,
    mockMessageUpdateMany: vi.fn(),
    mockMessageCount: vi.fn(),
    mockFollowUpFindUnique,
    mockFollowUpUpdateMany,
    mockTx,
    mockTransaction: vi.fn(async (fn: (tx: typeof mockTx) => unknown) => fn(mockTx)),
  };
});

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { findUnique: mockAppointmentFindUnique },
    message: {
      findMany: mockMessageFindMany,
      findUnique: mockMessageFindUnique,
      create: mockMessageCreate,
      updateMany: mockMessageUpdateMany,
      count: mockMessageCount,
    },
    $transaction: mockTransaction,
  },
}));

import {
  cancelReminder,
  cancelPendingConfirmation,
  cancelFollowUp,
} from "@/lib/pending-messages/cancellation";
import { buildFailedAttemptsWhere } from "@/lib/whatsapp/retry-cap";

const START = new Date("2026-12-10T09:00:00.000Z");
const MOVED_START = new Date("2026-12-12T09:00:00.000Z");
const ACTOR = "user-owner-1";

function makeAppointment(overrides: Record<string, unknown> = {}) {
  return {
    id: "appt-1",
    clientId: "client-1",
    status: "SCHEDULED",
    startTime: START,
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    ...overrides,
  };
}

/** מוודא שאין שום מפתח/ערך טלפון בנתון (עומק מלא). */
function expectNoPii(value: unknown) {
  const json = JSON.stringify(value);
  expect(json).not.toMatch(/phone/i);
  expect(json).not.toMatch(/\+?972\d{8,9}/);
  expect(json).not.toMatch(/\b0\d{9}\b/);
  expect(json).not.toMatch(/"body"/i);
  expect(json).not.toMatch(/firstName|lastName|clientName/);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
  mockMessageFindMany.mockResolvedValue([]);
  mockMessageCreate.mockResolvedValue({ id: "cancel-row-1" });
  mockMessageUpdateMany.mockResolvedValue({ count: 1 });
  mockMessageCount.mockResolvedValue(0);
  mockFollowUpUpdateMany.mockResolvedValue({ count: 1 });
  mockTransaction.mockImplementation(async (fn: (tx: typeof mockTx) => unknown) => fn(mockTx));
});

describe("cancelReminder", () => {
  it("יוצר שורת CANCELED חדשה עם מפתח, startTime ו-audit, ללא PII", async () => {
    const result = await cancelReminder("appt-1", "reminder_24h", ACTOR);

    expect(result).toEqual({ outcome: "canceled", recordId: "cancel-row-1" });
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    const data = mockMessageCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      clientId: "client-1",
      channel: "whatsapp",
      templateId: "appointment_reminder_24h",
      direction: "outbound",
      status: "CANCELED",
      sourceType: "appointment",
      sourceId: "appt-1",
      errorCode: "canceled_by_admin",
    });
    expect(data.errorMessage).toMatch(/[֐-׿]/);
    expect(data.content).toMatchObject({
      appointmentId: "appt-1",
      startTime: START.toISOString(),
      canceledBy: ACTOR,
    });
    expect(Number.isNaN(new Date(data.content.canceledAt).getTime())).toBe(false);
    expect(Object.keys(data.content).sort()).toEqual(["appointmentId", "canceledAt", "canceledBy", "startTime"]);
    expectNoPii(data);
  });

  it("3h משתמש בתבנית appointment_reminder_3h", async () => {
    await cancelReminder("appt-1", "reminder_3h", ACTOR);
    expect(mockMessageCreate.mock.calls[0][0].data.templateId).toBe("appointment_reminder_3h");
  });

  it("חיפוש הקיימות מסונן לפי תור/תבנית/CANCELED", async () => {
    await cancelReminder("appt-1", "reminder_24h", ACTOR);
    expect(mockMessageFindMany.mock.calls[0][0].where).toEqual({
      sourceType: "appointment",
      sourceId: "appt-1",
      templateId: "appointment_reminder_24h",
      status: "CANCELED",
    });
  });

  it("אידמפוטנטי: קיימת ביטול תקף -> already_canceled ובלי יצירה", async () => {
    mockMessageFindMany.mockResolvedValue([
      { status: "CANCELED", content: { startTime: START.toISOString() } },
    ]);
    const first = await cancelReminder("appt-1", "reminder_24h", ACTOR);
    const second = await cancelReminder("appt-1", "reminder_24h", ACTOR);

    expect(first).toEqual({ outcome: "already_canceled" });
    expect(second).toEqual({ outcome: "already_canceled" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("קריאה כפולה עם mock שמדמה מסד: נוצרת שורה אחת בלבד", async () => {
    const rows: Array<{ status: string; content: unknown }> = [];
    mockMessageFindMany.mockImplementation(async () => rows.slice());
    mockMessageCreate.mockImplementation(async ({ data }: { data: { status: string; content: unknown } }) => {
      rows.push({ status: data.status, content: data.content });
      return { id: `row-${rows.length}` };
    });

    const a = await cancelReminder("appt-1", "reminder_24h", ACTOR);
    const b = await cancelReminder("appt-1", "reminder_24h", ACTOR);

    expect(a.outcome).toBe("canceled");
    expect(b.outcome).toBe("already_canceled");
    expect(rows).toHaveLength(1);
  });

  it("אחרי שחזור: ה-DB לא מחזיר RESTORED (סינון CANCELED) -> שורה חדשה", async () => {
    // findMany מסונן ל-CANCELED, לכן RESTORED אינו מוחזר; גם אם הוחזר בטעות — אינו תקף
    mockMessageFindMany.mockResolvedValue([
      { status: "RESTORED", content: { startTime: START.toISOString() } },
    ]);
    const result = await cancelReminder("appt-1", "reminder_24h", ACTOR);

    expect(result.outcome).toBe("canceled");
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("אחרי הזזת תור (startTime שונה): שורה חדשה עם startTime הנוכחי, בלי עדכון הישנה", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ startTime: MOVED_START }));
    mockMessageFindMany.mockResolvedValue([
      { status: "CANCELED", content: { startTime: START.toISOString() } },
    ]);
    const result = await cancelReminder("appt-1", "reminder_24h", ACTOR);

    expect(result.outcome).toBe("canceled");
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockMessageCreate.mock.calls[0][0].data.content.startTime).toBe(MOVED_START.toISOString());
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("שורת ביטול ישנה ללא content.startTime נחשבת מיושנת -> שורה חדשה", async () => {
    mockMessageFindMany.mockResolvedValue([{ status: "CANCELED", content: null }]);
    const result = await cancelReminder("appt-1", "reminder_24h", ACTOR);
    expect(result.outcome).toBe("canceled");
  });

  it("אם יש גם מיושנת וגם תקפה -> already_canceled", async () => {
    mockMessageFindMany.mockResolvedValue([
      { status: "CANCELED", content: { startTime: MOVED_START.toISOString() } },
      { status: "CANCELED", content: { startTime: START.toISOString() } },
    ]);
    expect((await cancelReminder("appt-1", "reminder_24h", ACTOR)).outcome).toBe("already_canceled");
  });

  it("תור לא קיים -> not_found", async () => {
    mockAppointmentFindUnique.mockResolvedValue(null);
    expect(await cancelReminder("nope", "reminder_24h", ACTOR)).toEqual({ outcome: "not_found" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it.each(["CANCELLED", "COMPLETED", "NO_SHOW"])("תור בסטטוס %s -> not_cancelable", async (status) => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ status }));
    expect(await cancelReminder("appt-1", "reminder_24h", ACTOR)).toEqual({ outcome: "not_cancelable" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("תור CONFIRMED ניתן לביטול", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ status: "CONFIRMED" }));
    expect((await cancelReminder("appt-1", "reminder_3h", ACTOR)).outcome).toBe("canceled");
  });

  it("תזכורת 24h שכבר נשלחה -> not_cancelable ובלי יצירה", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ reminder24hSentAt: new Date() }));
    expect(await cancelReminder("appt-1", "reminder_24h", ACTOR)).toEqual({ outcome: "not_cancelable" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("תזכורת 3h שכבר נשלחה -> not_cancelable; 24h של אותו תור עדיין ניתנת לביטול", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ reminder3hSentAt: new Date() }));
    expect((await cancelReminder("appt-1", "reminder_3h", ACTOR)).outcome).toBe("not_cancelable");
    expect((await cancelReminder("appt-1", "reminder_24h", ACTOR)).outcome).toBe("canceled");
  });

  it("actorId ריק/רווחים -> זורק ולא נוגע במסד", async () => {
    await expect(cancelReminder("appt-1", "reminder_24h", "")).rejects.toThrow("actorId is required");
    await expect(cancelReminder("appt-1", "reminder_24h", "   ")).rejects.toThrow("actorId is required");
    expect(mockAppointmentFindUnique).not.toHaveBeenCalled();
  });

  it("לא משנה ולא מוחק FAILED: אין updateMany/deleteMany, ושורת הביטול אינה נספרת בתקרה", async () => {
    await cancelReminder("appt-1", "reminder_24h", ACTOR);
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
    // הספירה של retry-cap סופרת FAILED בלבד; שורת הביטול (CANCELED) לא תואמת את תנאי הספירה
    const where = buildFailedAttemptsWhere({
      sourceType: "appointment",
      sourceId: "appt-1",
      templateId: "appointment_reminder_24h",
    });
    expect(where.status).toBe("FAILED");
    expect(mockMessageCreate.mock.calls[0][0].data.status).not.toBe(where.status);
  });
});

describe("cancelPendingConfirmation", () => {
  const confirmation = {
    id: "msg-conf-1",
    status: "PENDING",
    sourceType: "appointment",
    sourceId: "appt-1",
    templateId: "appointment_confirmation",
  };

  beforeEach(() => {
    mockMessageFindUnique.mockResolvedValue(confirmation);
    mockAppointmentFindUnique.mockResolvedValue({ id: "appt-1", startTime: START });
  });

  it("PENDING -> updateMany מותנה ב-PENDING, content מוחלף ב-audit בלבד", async () => {
    const result = await cancelPendingConfirmation("msg-conf-1", ACTOR);

    expect(result).toEqual({ outcome: "canceled", recordId: "msg-conf-1" });
    const arg = mockMessageUpdateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "msg-conf-1", status: "PENDING" });
    expect(arg.data).toMatchObject({
      status: "CANCELED",
      errorCode: "canceled_by_admin",
    });
    expect(arg.data.content).toMatchObject({
      appointmentId: "appt-1",
      startTime: START.toISOString(),
      canceledBy: ACTOR,
    });
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expectNoPii(arg.data);
  });

  it("count=0 (נתפס בינתיים ל-SENDING) -> not_cancelable", async () => {
    mockMessageUpdateMany.mockResolvedValue({ count: 0 });
    expect(await cancelPendingConfirmation("msg-conf-1", ACTOR)).toEqual({ outcome: "not_cancelable" });
  });

  it("כבר CANCELED -> already_canceled בלי עדכון", async () => {
    mockMessageFindUnique.mockResolvedValue({ ...confirmation, status: "CANCELED" });
    expect(await cancelPendingConfirmation("msg-conf-1", ACTOR)).toEqual({ outcome: "already_canceled" });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it.each(["SENDING", "SENT", "FAILED", "RESTORED", "MOCK"])("סטטוס %s -> not_cancelable", async (status) => {
    mockMessageFindUnique.mockResolvedValue({ ...confirmation, status });
    expect(await cancelPendingConfirmation("msg-conf-1", ACTOR)).toEqual({ outcome: "not_cancelable" });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("הודעה שאינה אישור תור (תבנית/מקור אחרים) -> not_cancelable", async () => {
    mockMessageFindUnique.mockResolvedValue({ ...confirmation, templateId: "appointment_reminder_24h" });
    expect((await cancelPendingConfirmation("msg-conf-1", ACTOR)).outcome).toBe("not_cancelable");
    mockMessageFindUnique.mockResolvedValue({ ...confirmation, sourceType: "campaign" });
    expect((await cancelPendingConfirmation("msg-conf-1", ACTOR)).outcome).toBe("not_cancelable");
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("הודעה לא קיימת -> not_found; תור חסר -> not_cancelable", async () => {
    mockMessageFindUnique.mockResolvedValue(null);
    expect(await cancelPendingConfirmation("x", ACTOR)).toEqual({ outcome: "not_found" });
    mockMessageFindUnique.mockResolvedValue(confirmation);
    mockAppointmentFindUnique.mockResolvedValue(null);
    expect(await cancelPendingConfirmation("msg-conf-1", ACTOR)).toEqual({ outcome: "not_cancelable" });
  });

  it("actorId חסר -> זורק", async () => {
    await expect(cancelPendingConfirmation("msg-conf-1", "")).rejects.toThrow();
    expect(mockMessageFindUnique).not.toHaveBeenCalled();
  });
});

describe("cancelFollowUp (טרנזקציה)", () => {
  const followUp = {
    id: "fu-1",
    status: "PENDING",
    clientId: "client-1",
    rule: { clientTemplateId: null as string | null },
  };

  beforeEach(() => {
    mockFollowUpFindUnique.mockResolvedValue(followUp);
  });

  it("PENDING -> updateMany מותנה, שורת CANCELED לתיעוד, הכול בתוך $transaction", async () => {
    const result = await cancelFollowUp("fu-1", ACTOR);

    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(result).toEqual({ outcome: "canceled", recordId: "cancel-row-1" });
    expect(mockFollowUpUpdateMany).toHaveBeenCalledWith({
      where: { id: "fu-1", status: "PENDING" },
      data: { status: "CANCELLED" },
    });
    const data = mockMessageCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      clientId: "client-1",
      templateId: "post_treatment_followup",
      status: "CANCELED",
      sourceType: "follow_up",
      sourceId: "fu-1",
      errorCode: "canceled_by_admin",
      direction: "outbound",
      channel: "whatsapp",
    });
    expect(data.content).toMatchObject({ followUpId: "fu-1", canceledBy: ACTOR });
    expect(data.content.startTime).toBeUndefined();
    expectNoPii(data);
  });

  it("תבנית מהכלל משמשת לשורת התיעוד", async () => {
    mockFollowUpFindUnique.mockResolvedValue({ ...followUp, rule: { clientTemplateId: "custom_followup" } });
    await cancelFollowUp("fu-1", ACTOR);
    expect(mockMessageCreate.mock.calls[0][0].data.templateId).toBe("custom_followup");
  });

  it("מעקב ללא כלל -> תבנית ברירת מחדל", async () => {
    mockFollowUpFindUnique.mockResolvedValue({ ...followUp, rule: null });
    await cancelFollowUp("fu-1", ACTOR);
    expect(mockMessageCreate.mock.calls[0][0].data.templateId).toBe("post_treatment_followup");
  });

  it("כבר CANCELLED -> already_canceled, בלי כתיבות", async () => {
    mockFollowUpFindUnique.mockResolvedValue({ ...followUp, status: "CANCELLED" });
    expect(await cancelFollowUp("fu-1", ACTOR)).toEqual({ outcome: "already_canceled" });
    expect(mockFollowUpUpdateMany).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("SENT -> not_cancelable, בלי כתיבות", async () => {
    mockFollowUpFindUnique.mockResolvedValue({ ...followUp, status: "SENT" });
    expect(await cancelFollowUp("fu-1", ACTOR)).toEqual({ outcome: "not_cancelable" });
    expect(mockFollowUpUpdateMany).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("updateMany count=0 (מרוץ) -> not_cancelable, בלי שורת תיעוד", async () => {
    mockFollowUpUpdateMany.mockResolvedValue({ count: 0 });
    expect(await cancelFollowUp("fu-1", ACTOR)).toEqual({ outcome: "not_cancelable" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("מעקב לא קיים -> not_found", async () => {
    mockFollowUpFindUnique.mockResolvedValue(null);
    expect(await cancelFollowUp("x", ACTOR)).toEqual({ outcome: "not_found" });
  });

  it("כשל ביצירת שורת התיעוד מתפשט (הטרנזקציה תבצע rollback)", async () => {
    mockMessageCreate.mockRejectedValueOnce(new Error("db down"));
    await expect(cancelFollowUp("fu-1", ACTOR)).rejects.toThrow("db down");
  });

  it("actorId חסר -> זורק לפני טרנזקציה", async () => {
    await expect(cancelFollowUp("fu-1", "")).rejects.toThrow("actorId is required");
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
