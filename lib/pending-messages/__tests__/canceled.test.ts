/**
 * Task 21.14 — getCanceledMessages (רשימת ביטולים, קריאה בלבד) עם Prisma ממוק. אין DB.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockMessageFindMany, mockAppointmentFindMany, mockFollowUpFindMany, mockWrites } = vi.hoisted(() => ({
  mockMessageFindMany: vi.fn(),
  mockAppointmentFindMany: vi.fn(),
  mockFollowUpFindMany: vi.fn(),
  mockWrites: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: {
      findMany: mockMessageFindMany,
      create: mockWrites,
      update: mockWrites,
      updateMany: mockWrites,
      delete: mockWrites,
    },
    appointment: { findMany: mockAppointmentFindMany, update: mockWrites, updateMany: mockWrites },
    followUp: { findMany: mockFollowUpFindMany, update: mockWrites, updateMany: mockWrites },
  },
}));

import {
  getCanceledMessages,
  CANCELED_LOOKBACK_DAYS,
  CANCELED_ROWS_LIMIT,
  CANCELED_BLOCKED_TEXT,
} from "@/lib/pending-messages/canceled";

const NOW = new Date("2026-12-04T08:00:00.000Z");
const START = new Date("2026-12-10T09:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

function cancelMsg(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    sourceType: "appointment",
    sourceId: "appt-1",
    templateId: "appointment_reminder_24h",
    status: "CANCELED",
    createdAt: new Date(NOW.getTime() - 2 * HOUR),
    content: { startTime: START.toISOString(), canceledBy: "user-secret-id", canceledAt: "2026-12-04T06:00:00.000Z" },
    ...overrides,
  };
}

function appt(overrides: Record<string, unknown> = {}) {
  return {
    id: "appt-1",
    clientId: "c1",
    status: "SCHEDULED",
    startTime: START,
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    treatment: { name: "פייסיאל" },
    client: { firstName: "דנה", lastName: "כהן" },
    ...overrides,
  };
}

function followUp(overrides: Record<string, unknown> = {}) {
  return {
    id: "fu-1",
    clientId: "c2",
    status: "CANCELLED",
    scheduledDate: new Date(NOW.getTime() + 3 * HOUR),
    messageId: null,
    client: { firstName: "רונית", lastName: "לוי" },
    rule: { treatment: { name: "לייזר" } },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockMessageFindMany.mockResolvedValue([]);
  mockAppointmentFindMany.mockResolvedValue([]);
  mockFollowUpFindMany.mockResolvedValue([]);
});

describe("getCanceledMessages — שאילתה", () => {
  it("חלון 30 ימים לפי createdAt, סטטוס CANCELED בלבד, ממוין מהחדש לישן", async () => {
    await getCanceledMessages(NOW);
    const arg = mockMessageFindMany.mock.calls[0][0];
    expect(CANCELED_LOOKBACK_DAYS).toBe(30);
    expect(arg.where.status).toBe("CANCELED");
    expect(arg.where.createdAt.gte).toEqual(new Date(NOW.getTime() - 30 * DAY));
    expect(arg.orderBy).toEqual({ createdAt: "desc" });
    expect(arg.where.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sourceType: "appointment" }),
        { sourceType: "follow_up" },
      ]),
    );
  });

  it("select ללא טלפון/גוף הודעה בכל שלוש השאילתות; סינון 'יש טלפון' ב-where בלבד", async () => {
    mockMessageFindMany.mockResolvedValue([
      cancelMsg(),
      cancelMsg({ id: "m2", sourceType: "follow_up", sourceId: "fu-1", templateId: "post_treatment_followup", content: {} }),
    ]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    mockFollowUpFindMany.mockResolvedValue([followUp()]);
    await getCanceledMessages(NOW);

    for (const mock of [mockMessageFindMany, mockAppointmentFindMany, mockFollowUpFindMany]) {
      const select = JSON.stringify(mock.mock.calls[0][0].select);
      expect(select).not.toMatch(/phone|body|content.*variables/i);
    }
    // הטלפון מופיע רק בתנאי סינון של תורים, לא ב-select
    expect(JSON.stringify(mockAppointmentFindMany.mock.calls[0][0].where)).toMatch(/phone/);
    expect(JSON.stringify(mockAppointmentFindMany.mock.calls[0][0].select)).not.toMatch(/phone/);
  });

  it("ללא כתיבה ל-DB (קריאה בלבד)", async () => {
    mockMessageFindMany.mockResolvedValue([cancelMsg()]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    await getCanceledMessages(NOW);
    expect(mockWrites).not.toHaveBeenCalled();
  });

  it("אין שורות → לא שולף תורים/מעקבים (ללא N+1) ומחזיר ריק", async () => {
    const result = await getCanceledMessages(NOW);
    expect(result).toEqual({ rows: [], truncated: false });
    expect(mockAppointmentFindMany).not.toHaveBeenCalled();
    expect(mockFollowUpFindMany).not.toHaveBeenCalled();
  });
});

describe("getCanceledMessages — DTO", () => {
  it("תזכורת תקפה: מפתח, שם, תוויות, מועדים, canRestore=true; ללא טלפון/מבצע", async () => {
    mockMessageFindMany.mockResolvedValue([cancelMsg()]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    const { rows } = await getCanceledMessages(NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: "reminder_24h:appt-1",
      kind: "reminder_24h",
      clientId: "c1",
      clientName: "דנה כהן",
      typeLabel: "תזכורת 24 שעות",
      originalAt: START.toISOString(),
      canceledAt: "2026-12-04T06:00:00.000Z",
      canRestore: true,
    });
    expect(rows[0].relatedLabel).toContain("פייסיאל");
    expect(rows[0]).not.toHaveProperty("restoreBlockedText");
    const json = JSON.stringify(rows);
    expect(json).not.toMatch(/phone|canceledBy|user-secret-id/);
  });

  it("canceledAt נופל ל-createdAt כשחסר ב-Audit", async () => {
    const created = new Date(NOW.getTime() - HOUR);
    mockMessageFindMany.mockResolvedValue([
      cancelMsg({ createdAt: created, content: { startTime: START.toISOString() } }),
    ]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    const { rows } = await getCanceledMessages(NOW);
    expect(rows[0].canceledAt).toBe(created.toISOString());
  });

  it("אישור תור: המפתח לפי id ההודעה", async () => {
    mockMessageFindMany.mockResolvedValue([cancelMsg({ id: "conf-9", templateId: "appointment_confirmation" })]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    const { rows } = await getCanceledMessages(NOW);
    expect(rows[0].key).toBe("confirmation:conf-9");
    expect(rows[0].typeLabel).toBe("אישור תור");
  });

  it("מעקב שבוטל: followup:<id>, תווית 'מעקב אחרי: <טיפול>'", async () => {
    mockMessageFindMany.mockResolvedValue([
      cancelMsg({ sourceType: "follow_up", sourceId: "fu-1", templateId: "post_treatment_followup", content: {} }),
    ]);
    mockFollowUpFindMany.mockResolvedValue([followUp()]);
    const { rows } = await getCanceledMessages(NOW);
    expect(rows[0]).toMatchObject({
      key: "followup:fu-1",
      kind: "followup",
      clientName: "רונית לוי",
      relatedLabel: "מעקב אחרי: לייזר",
      canRestore: true,
    });
  });

  it("כפילויות (שתי שורות CANCELED לאותו מפתח) → שורה אחת", async () => {
    mockMessageFindMany.mockResolvedValue([cancelMsg(), cancelMsg({ id: "m1b" })]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    expect((await getCanceledMessages(NOW)).rows).toHaveLength(1);
  });
});

describe("getCanceledMessages — סינון", () => {
  it("ביטול מיושן (התור הועבר) לא מוצג", async () => {
    mockMessageFindMany.mockResolvedValue([cancelMsg()]);
    mockAppointmentFindMany.mockResolvedValue([appt({ startTime: new Date(START.getTime() + DAY) })]);
    expect((await getCanceledMessages(NOW)).rows).toEqual([]);
  });

  it("מעקב שחזר ל-PENDING/נשלח (לא CANCELLED) לא מוצג", async () => {
    mockMessageFindMany.mockResolvedValue([
      cancelMsg({ sourceType: "follow_up", sourceId: "fu-1", templateId: "x", content: {} }),
    ]);
    mockFollowUpFindMany.mockResolvedValue([followUp({ status: "PENDING" })]);
    expect((await getCanceledMessages(NOW)).rows).toEqual([]);
  });

  it("תור שנמחק/ללא טלפון (לא הוחזר מהשאילתה) לא מוצג", async () => {
    mockMessageFindMany.mockResolvedValue([cancelMsg()]);
    mockAppointmentFindMany.mockResolvedValue([]);
    expect((await getCanceledMessages(NOW)).rows).toEqual([]);
  });

  it("שורה עם sourceId=null או templateId לא מוכר מדולגת", async () => {
    mockMessageFindMany.mockResolvedValue([
      cancelMsg({ sourceId: null }),
      cancelMsg({ id: "m3", templateId: "campaign_x" }),
    ]);
    mockAppointmentFindMany.mockResolvedValue([appt()]);
    expect((await getCanceledMessages(NOW)).rows).toEqual([]);
  });

  it("חותך ל-CANCELED_ROWS_LIMIT ומסמן truncated", async () => {
    const total = CANCELED_ROWS_LIMIT + 5;
    const msgs = Array.from({ length: total }, (_, i) => cancelMsg({ id: `m${i}`, sourceId: `a${i}` }));
    mockMessageFindMany.mockResolvedValue(msgs);
    mockAppointmentFindMany.mockResolvedValue(
      Array.from({ length: total }, (_, i) => appt({ id: `a${i}` })),
    );
    const result = await getCanceledMessages(NOW);
    expect(result.rows).toHaveLength(CANCELED_ROWS_LIMIT);
    expect(result.truncated).toBe(true);
  });
});

describe("getCanceledMessages — canRestore וסיבות", () => {
  async function one(msgOver: Record<string, unknown>, aptOver: Record<string, unknown>) {
    mockMessageFindMany.mockResolvedValue([cancelMsg(msgOver)]);
    mockAppointmentFindMany.mockResolvedValue([appt(aptOver)]);
    return (await getCanceledMessages(NOW)).rows[0];
  }

  it("תזכורת שכבר נשלחה → reminderSent", async () => {
    const row = await one({}, { reminder24hSentAt: NOW });
    expect(row.canRestore).toBe(false);
    expect(row.restoreBlockedText).toBe(CANCELED_BLOCKED_TEXT.reminderSent);
  });

  it("תזכורת 3ש': נשלחה 24ש' בלבד לא חוסמת 3ש'", async () => {
    const row = await one(
      { templateId: "appointment_reminder_3h" },
      { reminder24hSentAt: NOW },
    );
    expect(row.canRestore).toBe(true);
  });

  it.each([
    ["התור בוטל", { status: "CANCELLED" }],
    ["התור התחיל", { status: "SCHEDULED", startTime: new Date(NOW.getTime() - HOUR) }],
  ])("%s → appointmentInactive", async (_l, aptOver) => {
    const startTime = (aptOver as { startTime?: Date }).startTime ?? START;
    const row = await one({ content: { startTime: startTime.toISOString() } }, aptOver);
    expect(row.canRestore).toBe(false);
    expect(row.restoreBlockedText).toBe(CANCELED_BLOCKED_TEXT.appointmentInactive);
  });

  it("אישור שנוצר לפני יותר מ-24 שעות → confirmationExpired", async () => {
    const row = await one(
      { templateId: "appointment_confirmation", createdAt: new Date(NOW.getTime() - 25 * HOUR) },
      {},
    );
    expect(row.canRestore).toBe(false);
    expect(row.restoreBlockedText).toBe(CANCELED_BLOCKED_TEXT.confirmationExpired);
  });

  it("אישור בתוך 24 שעות → canRestore", async () => {
    const row = await one({ templateId: "appointment_confirmation" }, {});
    expect(row.canRestore).toBe(true);
  });

  it("מעקב שנשלח → followUpSent; מעקב שמועדו עבר >24ש' → followUpOverdue", async () => {
    mockMessageFindMany.mockResolvedValue([
      cancelMsg({ id: "a", sourceType: "follow_up", sourceId: "fu-sent", templateId: "x", content: {} }),
      cancelMsg({ id: "b", sourceType: "follow_up", sourceId: "fu-old", templateId: "x", content: {} }),
    ]);
    mockFollowUpFindMany.mockResolvedValue([
      followUp({ id: "fu-sent", messageId: "msg-1" }),
      followUp({ id: "fu-old", scheduledDate: new Date(NOW.getTime() - 25 * HOUR) }),
    ]);
    const { rows } = await getCanceledMessages(NOW);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(byKey["followup:fu-sent"].restoreBlockedText).toBe(CANCELED_BLOCKED_TEXT.followUpSent);
    expect(byKey["followup:fu-old"].restoreBlockedText).toBe(CANCELED_BLOCKED_TEXT.followUpOverdue);
    expect(byKey["followup:fu-sent"].canRestore).toBe(false);
    expect(byKey["followup:fu-old"].canRestore).toBe(false);
  });
});
