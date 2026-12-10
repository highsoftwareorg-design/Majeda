/**
 * Task 21.13 — בדיקות לשכבת השחזור (restoreReminder / restorePendingConfirmation / restoreFollowUp)
 * עם Prisma ממוק. אין DB, אין רשת. נתוני הבדיקה פיקטיביים.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const {
  mockAppointmentFindUnique,
  mockMessageFindMany,
  mockMessageFindUnique,
  mockMessageUpdateMany,
  mockFollowUpFindUnique,
  mockFollowUpUpdateMany,
  mockTx,
  mockTransaction,
} = vi.hoisted(() => {
  const mockFollowUpFindUnique = vi.fn();
  const mockFollowUpUpdateMany = vi.fn();
  const mockMessageFindMany = vi.fn();
  const mockMessageUpdateMany = vi.fn();
  const mockTx = {
    followUp: { findUnique: mockFollowUpFindUnique, updateMany: mockFollowUpUpdateMany },
    message: { findMany: mockMessageFindMany, updateMany: mockMessageUpdateMany },
  };
  return {
    mockAppointmentFindUnique: vi.fn(),
    mockMessageFindMany,
    mockMessageFindUnique: vi.fn(),
    mockMessageUpdateMany,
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
      updateMany: mockMessageUpdateMany,
    },
    $transaction: mockTransaction,
  },
}));

import {
  restoreReminder,
  restorePendingConfirmation,
  restoreFollowUp,
  FOLLOWUP_RESTORE_MAX_LAG_MS,
} from "@/lib/pending-messages/cancellation";

const NOW = new Date("2026-12-04T08:00:00.000Z");
const START = new Date("2026-12-10T09:00:00.000Z");
const MOVED_START = new Date("2026-12-12T09:00:00.000Z");
const ACTOR = "user-owner-1";
const HOUR = 60 * 60 * 1000;

function makeAppointment(overrides: Record<string, unknown> = {}) {
  return {
    id: "appt-1",
    status: "SCHEDULED",
    startTime: START,
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    ...overrides,
  };
}

function cancelRow(id: string, startTime: Date = START, status = "CANCELED") {
  return {
    id,
    status,
    content: {
      appointmentId: "appt-1",
      startTime: startTime.toISOString(),
      canceledBy: "user-x",
      canceledAt: "2026-12-03T10:00:00.000Z",
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockMessageUpdateMany.mockResolvedValue({ count: 1 });
  mockFollowUpUpdateMany.mockResolvedValue({ count: 1 });
});

describe("restoreReminder", () => {
  it("ביטול תקף → RESTORED עם restoredBy/restoredAt, שומר startTime/canceledBy/canceledAt, ללא טלפון/גוף", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([cancelRow("m1")]);

    const result = await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW);

    expect(result).toEqual({ outcome: "restored", restoredCount: 1 });
    expect(mockMessageUpdateMany).toHaveBeenCalledTimes(1);
    const arg = mockMessageUpdateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "m1", status: "CANCELED" });
    expect(arg.data.status).toBe("RESTORED");
    expect(arg.data.content).toMatchObject({
      appointmentId: "appt-1",
      startTime: START.toISOString(),
      canceledBy: "user-x",
      canceledAt: "2026-12-03T10:00:00.000Z",
      restoredBy: ACTOR,
      restoredAt: NOW.toISOString(),
    });
    const json = JSON.stringify(arg);
    expect(json).not.toMatch(/phone/i);
    expect(json).not.toMatch(/"body"/i);
    expect(json).not.toMatch(/firstName|lastName|clientName/);
  });

  it("שאילתת השורות מסוננת לפי תבנית ה-kind (3h → appointment_reminder_3h)", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([cancelRow("m1")]);
    await restoreReminder("appt-1", "reminder_3h", ACTOR, NOW);
    const where = mockMessageFindMany.mock.calls[0][0].where;
    expect(where.templateId).toBe("appointment_reminder_3h");
    expect(where.sourceType).toBe("appointment");
    expect(where.sourceId).toBe("appt-1");
    expect(where.status).toEqual({ in: ["CANCELED", "RESTORED"] });
  });

  it("מחזיר את כל השורות התקפות (מספר שורות CANCELED) ולא נוגע במיושנות", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([
      cancelRow("m1"),
      cancelRow("m2"),
      cancelRow("stale", MOVED_START),
    ]);
    const result = await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW);
    expect(result).toEqual({ outcome: "restored", restoredCount: 2 });
    const ids = mockMessageUpdateMany.mock.calls.map((c) => c[0].where.id);
    expect(ids).toEqual(["m1", "m2"]);
  });

  it("אין UPDATE-ללא-תנאי ואין מחיקה: שומר על Audit (status מותנה ב-CANCELED)", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([cancelRow("m1")]);
    await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW);
    for (const call of mockMessageUpdateMany.mock.calls) {
      expect(call[0].where.status).toBe("CANCELED");
    }
  });

  it("startTime מיושן (התור הועבר) → 409-equivalent stale_cancel, ללא UPDATE", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ startTime: MOVED_START }));
    mockMessageFindMany.mockResolvedValue([cancelRow("m1", START)]);
    const result = await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW);
    expect(result).toEqual({ outcome: "not_restorable", reason: "stale_cancel" });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("רק שורת RESTORED קיימת → already_restored (200), ללא UPDATE", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([cancelRow("m1", START, "RESTORED")]);
    const result = await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW);
    expect(result).toEqual({ outcome: "already_restored" });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("אין שורות בכלל → no_active_cancel", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([]);
    expect(await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "no_active_cancel",
    });
  });

  it("תור לא קיים → not_found", async () => {
    mockAppointmentFindUnique.mockResolvedValue(null);
    expect(await restoreReminder("nope", "reminder_24h", ACTOR, NOW)).toEqual({ outcome: "not_found" });
    expect(mockMessageFindMany).not.toHaveBeenCalled();
  });

  it("תזכורת 24ש' שכבר נשלחה → already_sent; תזכורת 3ש' לא מושפעת מ-24ש'", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ reminder24hSentAt: NOW }));
    mockMessageFindMany.mockResolvedValue([cancelRow("m1")]);
    expect(await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "already_sent",
    });
    expect(await restoreReminder("appt-1", "reminder_3h", ACTOR, NOW)).toMatchObject({ outcome: "restored" });
  });

  it.each([
    ["CANCELLED", START],
    ["COMPLETED", START],
    ["SCHEDULED", new Date(NOW.getTime() - HOUR)],
  ])("תור לא פעיל (status=%s, startTime=%s) → appointment_not_eligible", async (status, startTime) => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment({ status, startTime }));
    mockMessageFindMany.mockResolvedValue([cancelRow("m1", startTime as Date)]);
    expect(await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "appointment_not_eligible",
    });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("race: כל ה-updateMany מחזירים count=0 → already_restored", async () => {
    mockAppointmentFindUnique.mockResolvedValue(makeAppointment());
    mockMessageFindMany.mockResolvedValue([cancelRow("m1")]);
    mockMessageUpdateMany.mockResolvedValue({ count: 0 });
    expect(await restoreReminder("appt-1", "reminder_24h", ACTOR, NOW)).toEqual({ outcome: "already_restored" });
  });

  it.each(["", "   "])("actorId ריק (%j) → זורק", async (actor) => {
    await expect(restoreReminder("appt-1", "reminder_24h", actor, NOW)).rejects.toThrow("actorId is required");
  });
});

describe("restorePendingConfirmation", () => {
  function makeConfirmation(overrides: Record<string, unknown> = {}) {
    return {
      id: "conf-1",
      status: "CANCELED",
      sourceType: "appointment",
      sourceId: "appt-1",
      templateId: "appointment_confirmation",
      createdAt: new Date(NOW.getTime() - 2 * HOUR),
      content: {
        appointmentId: "appt-1",
        startTime: START.toISOString(),
        canceledBy: "user-x",
        canceledAt: "2026-12-04T07:00:00.000Z",
      },
      ...overrides,
    };
  }
  const apptWithPhone = (o: Record<string, unknown> = {}) => ({
    id: "appt-1",
    status: "SCHEDULED",
    startTime: START,
    client: { phone: "0500000000" },
    ...o,
  });

  it("בתוך 24 שעות ותור זכאי → PENDING, מנקה errorCode/errorMessage, content מועשר", async () => {
    mockMessageFindUnique.mockResolvedValue(makeConfirmation());
    mockAppointmentFindUnique.mockResolvedValue(apptWithPhone());

    const result = await restorePendingConfirmation("conf-1", ACTOR, NOW);

    expect(result).toEqual({ outcome: "restored", restoredCount: 1 });
    const arg = mockMessageUpdateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "conf-1", status: "CANCELED" });
    expect(arg.data).toMatchObject({ status: "PENDING", errorCode: null, errorMessage: null });
    expect(arg.data.content).toMatchObject({
      startTime: START.toISOString(),
      canceledBy: "user-x",
      restoredBy: ACTOR,
      restoredAt: NOW.toISOString(),
    });
    expect(JSON.stringify(arg)).not.toMatch(/phone|0500000000/i);
  });

  it("מעל 24 שעות מיצירה → confirmation_expired, ללא UPDATE", async () => {
    mockMessageFindUnique.mockResolvedValue(
      makeConfirmation({ createdAt: new Date(NOW.getTime() - 24 * HOUR - 1) }),
    );
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "confirmation_expired",
    });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("בדיוק 24 שעות → עדיין ניתן לשחזור (גבול)", async () => {
    mockMessageFindUnique.mockResolvedValue(
      makeConfirmation({ createdAt: new Date(NOW.getTime() - 24 * HOUR) }),
    );
    mockAppointmentFindUnique.mockResolvedValue(apptWithPhone());
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toMatchObject({ outcome: "restored" });
  });

  it.each([
    ["CANCELLED", START, "0500000000"],
    ["SCHEDULED", new Date(NOW.getTime() - HOUR), "0500000000"],
    ["SCHEDULED", START, ""],
  ])("תור לא זכאי (status=%s, phone=%j) → appointment_not_eligible", async (status, startTime, phone) => {
    mockMessageFindUnique.mockResolvedValue(
      makeConfirmation({ content: { startTime: (startTime as Date).toISOString() } }),
    );
    mockAppointmentFindUnique.mockResolvedValue(apptWithPhone({ status, startTime, client: { phone } }));
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "appointment_not_eligible",
    });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("תור נמחק → appointment_not_eligible", async () => {
    mockMessageFindUnique.mockResolvedValue(makeConfirmation());
    mockAppointmentFindUnique.mockResolvedValue(null);
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "appointment_not_eligible",
    });
  });

  it("ביטול מיושן (התור הועבר) → stale_cancel", async () => {
    mockMessageFindUnique.mockResolvedValue(makeConfirmation());
    mockAppointmentFindUnique.mockResolvedValue(apptWithPhone({ startTime: MOVED_START }));
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "stale_cancel",
    });
  });

  it("כבר PENDING → already_restored; לא קיים → not_found; סטטוס אחר/מקור אחר → no_active_cancel", async () => {
    mockMessageFindUnique.mockResolvedValueOnce(makeConfirmation({ status: "PENDING" }));
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({ outcome: "already_restored" });

    mockMessageFindUnique.mockResolvedValueOnce(null);
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({ outcome: "not_found" });

    mockMessageFindUnique.mockResolvedValueOnce(makeConfirmation({ status: "SENT" }));
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "no_active_cancel",
    });

    mockMessageFindUnique.mockResolvedValueOnce(makeConfirmation({ templateId: "appointment_reminder_24h" }));
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "no_active_cancel",
    });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("race: updateMany count=0 → already_restored", async () => {
    mockMessageFindUnique.mockResolvedValue(makeConfirmation());
    mockAppointmentFindUnique.mockResolvedValue(apptWithPhone());
    mockMessageUpdateMany.mockResolvedValue({ count: 0 });
    expect(await restorePendingConfirmation("conf-1", ACTOR, NOW)).toEqual({ outcome: "already_restored" });
  });
});

describe("restoreFollowUp", () => {
  function makeFollowUp(overrides: Record<string, unknown> = {}) {
    return {
      id: "fu-1",
      status: "CANCELLED",
      scheduledDate: new Date(NOW.getTime() + 2 * HOUR),
      messageId: null,
      ...overrides,
    };
  }
  const audit = [{ id: "a1", content: { followUpId: "fu-1", canceledBy: "user-x", canceledAt: "2026-12-04T07:00:00.000Z" } }];

  it("ביטול מערכת תקף → FollowUp חוזר ל-PENDING (מותנה CANCELLED+messageId null) ושורות Audit → RESTORED", async () => {
    mockFollowUpFindUnique.mockResolvedValue(makeFollowUp());
    mockMessageFindMany.mockResolvedValue(audit);

    const result = await restoreFollowUp("fu-1", ACTOR, NOW);

    expect(result).toEqual({ outcome: "restored", restoredCount: 1 });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockFollowUpUpdateMany).toHaveBeenCalledWith({
      where: { id: "fu-1", status: "CANCELLED", messageId: null },
      data: { status: "PENDING" },
    });
    const msgArg = mockMessageUpdateMany.mock.calls[0][0];
    expect(msgArg.where).toEqual({ id: "a1", status: "CANCELED" });
    expect(msgArg.data.status).toBe("RESTORED");
    expect(msgArg.data.content).toMatchObject({
      canceledBy: "user-x",
      restoredBy: ACTOR,
      restoredAt: NOW.toISOString(),
    });
  });

  it("מעקב שבוטל ע\"י 'לא מעוניינת' (אין שורת CANCELED שלנו) → followup_not_system_cancel", async () => {
    mockFollowUpFindUnique.mockResolvedValue(makeFollowUp());
    mockMessageFindMany.mockResolvedValue([]);
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "followup_not_system_cancel",
    });
    expect(mockFollowUpUpdateMany).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("הגבלת lag: מועד שעבר מעל 24 שעות → followup_overdue; בדיוק על הגבול → ניתן לשחזור", async () => {
    mockMessageFindMany.mockResolvedValue(audit);

    mockFollowUpFindUnique.mockResolvedValueOnce(
      makeFollowUp({ scheduledDate: new Date(NOW.getTime() - FOLLOWUP_RESTORE_MAX_LAG_MS - 1) }),
    );
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "followup_overdue",
    });
    expect(mockFollowUpUpdateMany).not.toHaveBeenCalled();

    mockFollowUpFindUnique.mockResolvedValueOnce(
      makeFollowUp({ scheduledDate: new Date(NOW.getTime() - FOLLOWUP_RESTORE_MAX_LAG_MS) }),
    );
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toMatchObject({ outcome: "restored" });
  });

  it("FOLLOWUP_RESTORE_MAX_LAG_MS הוא 24 שעות", () => {
    expect(FOLLOWUP_RESTORE_MAX_LAG_MS).toBe(24 * HOUR);
  });

  it("מעקב שכבר נשלח (messageId) → already_sent", async () => {
    mockFollowUpFindUnique.mockResolvedValue(makeFollowUp({ messageId: "msg-9" }));
    mockMessageFindMany.mockResolvedValue(audit);
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "already_sent",
    });
  });

  it("כבר PENDING → already_restored; לא קיים → not_found; סטטוס אחר → no_active_cancel", async () => {
    mockFollowUpFindUnique.mockResolvedValueOnce(makeFollowUp({ status: "PENDING" }));
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({ outcome: "already_restored" });
    mockFollowUpFindUnique.mockResolvedValueOnce(null);
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({ outcome: "not_found" });
    mockFollowUpFindUnique.mockResolvedValueOnce(makeFollowUp({ status: "SENT" }));
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({
      outcome: "not_restorable",
      reason: "no_active_cancel",
    });
    expect(mockFollowUpUpdateMany).not.toHaveBeenCalled();
  });

  it("race: followUp.updateMany count=0 → already_restored, ללא עדכון Audit", async () => {
    mockFollowUpFindUnique.mockResolvedValue(makeFollowUp());
    mockMessageFindMany.mockResolvedValue(audit);
    mockFollowUpUpdateMany.mockResolvedValue({ count: 0 });
    expect(await restoreFollowUp("fu-1", ACTOR, NOW)).toEqual({ outcome: "already_restored" });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });
});
