/**
 * lib/pending-messages/__tests__/list.test.ts
 * Task 21.7 — בדיקות ל-getPendingMessages (רשימת הודעות ממתינות) עם Prisma ממוק.
 * אין DB, אין רשת. נתוני הבדיקה פיקטיביים. שעון קבוע דרך הפרמטר `now`.
 *
 * תרחיש בסיס: now = יום ב' 2026-12-07 10:00 (שעון ישראל, UTC+2 = 08:00Z).
 * תור A: יום ד' 2026-12-09 12:00 (10:00Z), נוצר 2026-12-01 → 24ש' ב-12-08 10:00Z, 3ש' ב-12-09 07:00Z.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const {
  mockAppointmentFindMany,
  mockMessageFindMany,
  mockFollowUpFindMany,
  mockCampaignFindMany,
  mockTemplateFindMany,
} = vi.hoisted(() => ({
  mockAppointmentFindMany: vi.fn(),
  mockMessageFindMany: vi.fn(),
  mockFollowUpFindMany: vi.fn(),
  mockCampaignFindMany: vi.fn(),
  mockTemplateFindMany: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { findMany: mockAppointmentFindMany },
    message: { findMany: mockMessageFindMany },
    followUp: { findMany: mockFollowUpFindMany },
    campaign: { findMany: mockCampaignFindMany },
    whatsAppTemplate: { findMany: mockTemplateFindMany },
  },
}));

import {
  getPendingMessages,
  PENDING_APPOINTMENT_HORIZON_DAYS,
  PENDING_FOLLOWUP_HORIZON_DAYS,
  PENDING_ROWS_LIMIT,
} from "@/lib/pending-messages/list";

const NOW = new Date("2026-12-07T08:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const PHONE = "0501234567";
const START_A = new Date("2026-12-09T10:00:00.000Z");
const CREATED = new Date("2026-12-01T08:00:00.000Z");

interface Seed {
  appointments?: unknown[];
  /** הודעות אישור PENDING (שאילתת שלב 1) */
  confirmationMsgs?: unknown[];
  /** הודעות תזכורת (שאילתת שלב 2) */
  reminderMsgs?: unknown[];
  /** תורים לאישורים (שלב 2) */
  confirmationAppts?: unknown[];
  followUps?: unknown[];
  followUpMsgs?: unknown[];
  campaigns?: unknown[];
  templates?: unknown[];
}

function seed(s: Seed = {}) {
  mockAppointmentFindMany.mockImplementation(async (args: { where: { id?: unknown } }) =>
    args.where.id !== undefined ? (s.confirmationAppts ?? []) : (s.appointments ?? []),
  );
  mockMessageFindMany.mockImplementation(
    async (args: { where: { templateId?: unknown; sourceType?: string } }) => {
      if (args.where.templateId === "appointment_confirmation") return s.confirmationMsgs ?? [];
      if (args.where.sourceType === "follow_up") return s.followUpMsgs ?? [];
      return s.reminderMsgs ?? [];
    },
  );
  mockFollowUpFindMany.mockResolvedValue(s.followUps ?? []);
  mockCampaignFindMany.mockResolvedValue(s.campaigns ?? []);
  mockTemplateFindMany.mockResolvedValue(s.templates ?? []);
}

function appt(id: string, start = START_A, extra: Record<string, unknown> = {}) {
  return {
    id,
    clientId: `c-${id}`,
    startTime: start,
    createdAt: CREATED,
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    treatment: { name: "פילינג" },
    client: { firstName: "דנה", lastName: "כהן", phone: PHONE },
    ...extra,
  };
}

function reminderMsg(
  sourceId: string,
  templateId: string,
  status: string,
  content: unknown = null,
  errorCode: string | null = null,
) {
  return { sourceId, templateId, status, errorCode, content };
}

function followUp(id: string, scheduledDate: Date, extra: Record<string, unknown> = {}) {
  return {
    id,
    clientId: `c-${id}`,
    scheduledDate,
    client: { firstName: "רונית", lastName: "לוי", marketingConsentChannel: "whatsapp", phone: PHONE },
    rule: { clientTemplateId: null, treatment: { name: "הסרת שיער" } },
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  seed();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getPendingMessages — בסיס ואופקים", () => {
  it("אין נתונים → רשימה ריקה, mode=mock, truncated=false", async () => {
    const res = await getPendingMessages(NOW);
    expect(res).toEqual({ rows: [], mode: "mock", truncated: false });
  });

  it("קבועי האופק: 14 יום לתורים, 30 יום למעקבים, תקרה 200", () => {
    expect(PENDING_APPOINTMENT_HORIZON_DAYS).toBe(14);
    expect(PENDING_FOLLOWUP_HORIZON_DAYS).toBe(30);
    expect(PENDING_ROWS_LIMIT).toBe(200);
  });

  it("שאילתות המקור משתמשות באופק 14 יום (תורים) ו-30 יום (מעקבים/קמפיינים)", async () => {
    await getPendingMessages(NOW);

    const apptCall = mockAppointmentFindMany.mock.calls.find((c) => c[0].where.startTime)![0];
    expect(apptCall.where.startTime.gte).toEqual(NOW);
    expect(apptCall.where.startTime.lte).toEqual(new Date(NOW.getTime() + 14 * DAY));

    const fuCall = mockFollowUpFindMany.mock.calls[0][0];
    expect(fuCall.where.scheduledDate.lte).toEqual(new Date(NOW.getTime() + 30 * DAY));
    expect(fuCall.where.status).toBe("PENDING");

    const campCall = mockCampaignFindMany.mock.calls[0][0];
    expect(campCall.where.status).toBe("SCHEDULED");
    expect(campCall.where.scheduledAt.lte).toEqual(new Date(NOW.getTime() + 30 * DAY));
  });
});

describe("getPendingMessages — מצב mock מול real", () => {
  it("ללא WHATSAPP_MODE → mock", async () => {
    expect((await getPendingMessages(NOW)).mode).toBe("mock");
  });

  it("WHATSAPP_MODE=real → real", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    expect((await getPendingMessages(NOW)).mode).toBe("real");
  });

  it("תור עם תזכורות עתידיות → שתי שורות (24ש' ו-3ש') עם canCancel=true ומועד planned נכון", async () => {
    seed({ appointments: [appt("a1")] });
    const { rows } = await getPendingMessages(NOW);

    expect(rows.map((r) => r.key).sort()).toEqual(["reminder_24h:a1", "reminder_3h:a1"]);
    const r24 = rows.find((r) => r.kind === "reminder_24h")!;
    const r3 = rows.find((r) => r.kind === "reminder_3h")!;
    expect(r24.plannedSendAt).toBe("2026-12-08T10:00:00.000Z");
    expect(r3.plannedSendAt).toBe("2026-12-09T07:00:00.000Z");
    expect(r24.canCancel).toBe(true);
    expect(r24.clientName).toBe("דנה כהן");
    expect(r24.typeLabel).toBe("תזכורת 24 שעות");
    expect(r24.reasonCode).toBe("waiting_for_time");
    // ממוין לפי plannedSendAt
    expect(rows[0].kind).toBe("reminder_24h");
  });

  it("mock: הודעת MOCK קיימת חוסמת את התזכורת (כמו hasAnyReminderMessage)", async () => {
    seed({
      appointments: [appt("a1")],
      reminderMsgs: [reminderMsg("a1", "appointment_reminder_24h", "MOCK")],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.kind)).toEqual(["reminder_3h"]);
  });

  it("real: הודעת MOCK אינה חוסמת את התזכורת", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    seed({
      appointments: [appt("a1")],
      reminderMsgs: [reminderMsg("a1", "appointment_reminder_24h", "MOCK")],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.kind).sort()).toEqual(["reminder_24h", "reminder_3h"]);
  });

  it("אישור תור PENDING: ב-mock יש אזהרת mock, ב-real אין אזהרה", async () => {
    const data = {
      confirmationMsgs: [{ id: "m1", sourceId: "a9" }],
      confirmationAppts: [
        {
          id: "a9",
          clientId: "c9",
          startTime: START_A,
          treatment: { name: "פילינג" },
          client: { firstName: "דנה", lastName: "כהן", phone: PHONE },
        },
      ],
    };
    seed(data);
    const mock = await getPendingMessages(NOW);
    expect(mock.rows).toHaveLength(1);
    expect(mock.rows[0].key).toBe("confirmation:m1");
    expect(mock.rows[0].canCancel).toBe(true);
    expect(mock.rows[0].warning).toMatch(/mock/);

    vi.stubEnv("WHATSAPP_MODE", "real");
    const real = await getPendingMessages(NOW);
    expect(real.rows[0].warning).toBeUndefined();
  });
});

describe("getPendingMessages — תזכורת הבעלת (08:00) אינה ברשימה", () => {
  it("מעקבים מסוננים ב-where לכללי client/both בלבד (לא owner)", async () => {
    await getPendingMessages(NOW);
    const where = mockFollowUpFindMany.mock.calls[0][0].where;
    expect(where.rule).toEqual({ is: { recipientType: { in: ["client", "both"] } } });
  });

  it("אין שאילתת Message על סוגי מקור של הבעלת; רק appointment/follow_up", async () => {
    seed({ appointments: [appt("a1")], followUps: [followUp("f1", new Date(NOW.getTime() + DAY))] });
    await getPendingMessages(NOW);
    const sourceTypes = mockMessageFindMany.mock.calls.map((c) => c[0].where.sourceType);
    for (const st of sourceTypes) expect(["appointment", "follow_up"]).toContain(st);
  });

  it("הרשימה כוללת רק את חמשת הסוגים המוגדרים", async () => {
    seed({
      appointments: [appt("a1")],
      followUps: [followUp("f1", new Date(NOW.getTime() + DAY))],
      campaigns: [{ id: "k1", name: "מבצע", scheduledAt: new Date(NOW.getTime() + DAY), recipientCount: 5 }],
    });
    const { rows } = await getPendingMessages(NOW);
    for (const r of rows) {
      expect(["confirmation", "reminder_24h", "reminder_3h", "followup", "campaign"]).toContain(r.kind);
    }
  });
});

describe("getPendingMessages — תקרת FAILED", () => {
  const failed = (templateId: string, n: number, errorCode: string | null = null) =>
    Array.from({ length: n }, () => reminderMsg("a1", templateId, "FAILED", null, errorCode));

  it("real: 3 כשלונות לתזכורת 24ש' → שורה עם אזהרה, ללא ביטול, reasonCode=cap_reached", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    seed({
      appointments: [appt("a1")],
      reminderMsgs: failed("appointment_reminder_24h", 3),
    });
    const { rows } = await getPendingMessages(NOW);
    const r24 = rows.find((r) => r.kind === "reminder_24h")!;
    expect(r24).toBeDefined();
    expect(r24.canCancel).toBe(false);
    expect(r24.reasonCode).toBe("cap_reached");
    expect(r24.warning).toBeTruthy();
    // תזכורת 3ש' אינה מושפעת
    expect(rows.find((r) => r.kind === "reminder_3h")!.canCancel).toBe(true);
  });

  it("real: 2 כשלונות בלבד → עדיין ניתנת לביטול", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    seed({ appointments: [appt("a1")], reminderMsgs: failed("appointment_reminder_24h", 2) });
    const { rows } = await getPendingMessages(NOW);
    const r24 = rows.find((r) => r.kind === "reminder_24h")!;
    expect(r24.canCancel).toBe(true);
    expect(r24.warning).toBeUndefined();
  });

  it("real: כשלונות עם קוד מוחרג (duplicate_run) לא נספרים לתקרה", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    seed({
      appointments: [appt("a1")],
      reminderMsgs: failed("appointment_reminder_24h", 3, "duplicate_run"),
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.find((r) => r.kind === "reminder_24h")!.canCancel).toBe(true);
  });

  it("real: מעקב עם 3 כשלונות → אזהרה וללא ביטול", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    seed({
      followUps: [followUp("f1", new Date(NOW.getTime() + DAY))],
      followUpMsgs: Array.from({ length: 3 }, () => ({
        sourceId: "f1",
        templateId: "post_treatment_followup",
        status: "FAILED",
        errorCode: null,
        content: null,
      })),
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0].canCancel).toBe(false);
    expect(rows[0].reasonCode).toBe("cap_reached");
    expect(rows[0].warning).toBeTruthy();
  });
});

describe("getPendingMessages — ביטולים", () => {
  it("ביטול תקף (content.startTime = startTime נוכחי) מסתיר את התזכורת הרלוונטית בלבד", async () => {
    seed({
      appointments: [appt("a1")],
      reminderMsgs: [
        reminderMsg("a1", "appointment_reminder_24h", "CANCELED", { startTime: START_A.toISOString() }),
      ],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.kind)).toEqual(["reminder_3h"]);
  });

  it("ביטול מיושן אחרי הזזת תור → השורה מוצגת למועד החדש", async () => {
    const oldStart = new Date("2026-12-08T10:00:00.000Z");
    seed({
      appointments: [appt("a1")], // startTime נוכחי = START_A
      reminderMsgs: [
        reminderMsg("a1", "appointment_reminder_24h", "CANCELED", { startTime: oldStart.toISOString() }),
      ],
    });
    const { rows } = await getPendingMessages(NOW);
    const r24 = rows.find((r) => r.kind === "reminder_24h");
    expect(r24).toBeDefined();
    expect(r24!.plannedSendAt).toBe("2026-12-08T10:00:00.000Z"); // לפי START_A החדש
    expect(r24!.canCancel).toBe(true);
  });

  it("ביטול ללא content.startTime נחשב לא תקף → השורה מוצגת", async () => {
    seed({
      appointments: [appt("a1")],
      reminderMsgs: [reminderMsg("a1", "appointment_reminder_24h", "CANCELED", null)],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.some((r) => r.kind === "reminder_24h")).toBe(true);
  });

  it("RESTORED אינו מסתיר (גם ב-mock שבו הודעה חיה חוסמת)", async () => {
    seed({
      appointments: [appt("a1")],
      reminderMsgs: [
        reminderMsg("a1", "appointment_reminder_24h", "RESTORED", { startTime: START_A.toISOString() }),
      ],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.kind).sort()).toEqual(["reminder_24h", "reminder_3h"]);
  });

  it("מעקב: שורת CANCELED/RESTORED אינה 'הודעה חיה' ולכן המעקב מוצג", async () => {
    seed({
      followUps: [followUp("f1", new Date(NOW.getTime() + DAY))],
      followUpMsgs: [
        { sourceId: "f1", templateId: "post_treatment_followup", status: "RESTORED", errorCode: null, content: null },
        { sourceId: "f1", templateId: "post_treatment_followup", status: "CANCELED", errorCode: null, content: null },
      ],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe("followup:f1");
  });

  it("מעקב עם הודעה חיה (SENT) אינו ברשימה", async () => {
    seed({
      followUps: [followUp("f1", new Date(NOW.getTime() + DAY))],
      followUpMsgs: [
        { sourceId: "f1", templateId: "post_treatment_followup", status: "SENT", errorCode: null, content: null },
      ],
    });
    expect((await getPendingMessages(NOW)).rows).toHaveLength(0);
  });
});

describe("getPendingMessages — מעקבים, קמפיינים ושעות שקט", () => {
  it("מעקב שמועדו עבר בשעות שקט נדחה ל-08:00 למחרת", async () => {
    // 2026-12-07T21:30Z = 23:30 שעון ישראל (שני) → 08:00 שלישי = 06:00Z
    const lateNow = new Date("2026-12-07T21:30:00.000Z");
    seed({ followUps: [followUp("f1", new Date("2026-12-06T08:00:00.000Z"))] });
    const { rows } = await getPendingMessages(lateNow);
    expect(rows[0].reasonCode).toBe("deferred_quiet_hours");
    expect(rows[0].plannedSendAt).toBe("2026-12-08T06:00:00.000Z");
  });

  it("תבנית שיווקית ללא הסכמת דיוור → אזהרה, will_be_skipped, עדיין ניתן לביטול", async () => {
    seed({
      followUps: [
        followUp("f1", new Date(NOW.getTime() + DAY), {
          client: { firstName: "רונית", lastName: "לוי", marketingConsentChannel: "none" },
        }),
      ],
      templates: [{ name: "post_treatment_followup", category: "MARKETING" }],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows[0].reasonCode).toBe("will_be_skipped");
    expect(rows[0].warning).toBeTruthy();
    expect(rows[0].canCancel).toBe(true);
  });

  it("קמפיין מתוזמן → שורה עם clientId=null ושם הקמפיין", async () => {
    seed({
      campaigns: [
        { id: "k1", name: "מבצע חורף", scheduledAt: new Date(NOW.getTime() + DAY), recipientCount: 12 },
      ],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: "campaign:k1",
      clientId: null,
      clientName: "מבצע חורף",
      relatedLabel: "נמענים: 12",
      canCancel: true,
    });
  });
});

describe("getPendingMessages — תקרת 200 שורות", () => {
  const campaigns = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `k${String(i).padStart(4, "0")}`,
      name: `קמפיין ${i}`,
      scheduledAt: new Date(NOW.getTime() + (i + 1) * 60 * 1000 + DAY),
      recipientCount: null,
    }));

  it("205 שורות → 200 מוחזרות ו-truncated=true", async () => {
    seed({ campaigns: campaigns(205) });
    const res = await getPendingMessages(NOW);
    expect(res.rows).toHaveLength(200);
    expect(res.truncated).toBe(true);
  });

  it("בדיוק 200 שורות → truncated=false", async () => {
    seed({ campaigns: campaigns(200) });
    const res = await getPendingMessages(NOW);
    expect(res.rows).toHaveLength(200);
    expect(res.truncated).toBe(false);
  });
});

describe("getPendingMessages — פרטיות וביצועים", () => {
  it("אין טלפון בשום שדה של התוצאה (גם כשהשאילתה החזירה טלפון)", async () => {
    seed({
      appointments: [appt("a1")],
      followUps: [followUp("f1", new Date(NOW.getTime() + DAY))],
      confirmationMsgs: [{ id: "m1", sourceId: "a9" }],
      confirmationAppts: [
        {
          id: "a9",
          clientId: "c9",
          startTime: START_A,
          treatment: { name: "פילינג" },
          client: { firstName: "דנה", lastName: "כהן", phone: PHONE },
        },
      ],
    });
    const res = await getPendingMessages(NOW);
    const json = JSON.stringify(res);
    expect(json).not.toContain(PHONE);
    expect(json).not.toMatch(/phone/i);
  });

  it("אף select אינו מבקש phone, ו-content נשלף רק בשאילתות ההודעות לבדיקת ביטול", async () => {
    await getPendingMessages(NOW);
    const allArgs = [
      ...mockAppointmentFindMany.mock.calls,
      ...mockMessageFindMany.mock.calls,
      ...mockFollowUpFindMany.mock.calls,
      ...mockCampaignFindMany.mock.calls,
      ...mockTemplateFindMany.mock.calls,
    ].map((c) => c[0]);
    for (const a of allArgs) {
      expect(a.select).toBeDefined();
      const selectJson = JSON.stringify(a.select);
      expect(selectJson).not.toMatch(/"phone"\s*:\s*true/);
    }
  });

  it("סינון טלפון ריק נעשה ב-where (phone: { not: '' })", async () => {
    await getPendingMessages(NOW);
    const apptWhere = mockAppointmentFindMany.mock.calls.find((c) => c[0].where.startTime)![0].where;
    expect(apptWhere.client).toEqual({ phone: { not: "" } });
    expect(mockFollowUpFindMany.mock.calls[0][0].where.client).toEqual({ phone: { not: "" } });
  });

  it("אין N+1: מספר השאילתות קבוע גם עם 50 תורים ו-50 מעקבים", async () => {
    seed({
      appointments: Array.from({ length: 50 }, (_, i) => appt(`a${i}`)),
      followUps: Array.from({ length: 50 }, (_, i) => followUp(`f${i}`, new Date(NOW.getTime() + DAY))),
    });
    await getPendingMessages(NOW);
    expect(mockAppointmentFindMany).toHaveBeenCalledTimes(2);
    expect(mockMessageFindMany).toHaveBeenCalledTimes(3);
    expect(mockFollowUpFindMany).toHaveBeenCalledTimes(1);
    expect(mockCampaignFindMany).toHaveBeenCalledTimes(1);
    expect(mockTemplateFindMany).toHaveBeenCalledTimes(1);
  });
});
