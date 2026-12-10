/**
 * Task 21.12/21.13 (list.ts) — createsAdminTask לפי recipientType=both, ושורת RESTORED אינה חוסמת
 * (שורה ששוחזרה חוזרת לרשימה הראשית; CANCELED תקף עדיין מסתיר). Prisma ממוק, שעון קבוע.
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

import { getPendingMessages } from "@/lib/pending-messages/list";

const NOW = new Date("2026-12-07T08:00:00.000Z");
const START_A = new Date("2026-12-09T10:00:00.000Z");
const CREATED = new Date("2026-12-01T08:00:00.000Z");

function seed(opts: { appointments?: unknown[]; reminderMsgs?: unknown[]; followUps?: unknown[]; templates?: unknown[] }) {
  mockAppointmentFindMany.mockImplementation(async (args: { where: { id?: unknown } }) =>
    args.where.id !== undefined ? [] : (opts.appointments ?? []),
  );
  mockMessageFindMany.mockImplementation(
    async (args: { where: { templateId?: unknown; sourceType?: string } }) => {
      if (args.where.templateId === "appointment_confirmation") return [];
      if (args.where.sourceType === "follow_up") return [];
      return opts.reminderMsgs ?? [];
    },
  );
  mockFollowUpFindMany.mockResolvedValue(opts.followUps ?? []);
  mockCampaignFindMany.mockResolvedValue([]);
  mockTemplateFindMany.mockResolvedValue(opts.templates ?? []);
}

function appt(id: string) {
  return {
    id,
    clientId: `c-${id}`,
    startTime: START_A,
    createdAt: CREATED,
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    treatment: { name: "פילינג" },
    client: { firstName: "דנה", lastName: "כהן" },
  };
}

function followUp(id: string, recipientType: string | undefined, consent = "whatsapp", templateId: string | null = null) {
  return {
    id,
    clientId: `c-${id}`,
    scheduledDate: new Date("2026-12-08T09:00:00.000Z"),
    client: { firstName: "רונית", lastName: "לוי", marketingConsentChannel: consent },
    rule: recipientType === undefined ? null : { clientTemplateId: templateId, recipientType, treatment: { name: "לייזר" } },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});
afterEach(() => vi.unstubAllEnvs());

describe("list.ts — createsAdminTask", () => {
  it("recipientType=both → createsAdminTask=true; client → לא מופיע בשדה", async () => {
    seed({ followUps: [followUp("fb", "both"), followUp("fc", "client")] });
    const { rows } = await getPendingMessages(NOW);
    const both = rows.find((r) => r.key === "followup:fb")!;
    const client = rows.find((r) => r.key === "followup:fc")!;
    expect(both.createsAdminTask).toBe(true);
    expect(client.createsAdminTask).toBeUndefined();
  });

  it("מעקב ללא rule → ללא createsAdminTask", async () => {
    seed({ followUps: [followUp("fn", undefined)] });
    const { rows } = await getPendingMessages(NOW);
    expect(rows[0].createsAdminTask).toBeUndefined();
  });

  it("מעקב both חסום-שיווק (will_be_skipped) עדיין מסמן createsAdminTask", async () => {
    seed({
      followUps: [followUp("fm", "both", "none", "marketing_tpl")],
      templates: [{ name: "marketing_tpl", category: "MARKETING" }],
    });
    const { rows } = await getPendingMessages(NOW);
    expect(rows[0].reasonCode).toBe("will_be_skipped");
    expect(rows[0].createsAdminTask).toBe(true);
  });

  it("תזכורות/קמפיינים אינם מסומנים createsAdminTask", async () => {
    seed({ appointments: [appt("a1")] });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.createsAdminTask).toBeUndefined();
  });

  it("אין טלפון ב-DTO", async () => {
    seed({ appointments: [appt("a1")], followUps: [followUp("fb", "both")] });
    const json = JSON.stringify((await getPendingMessages(NOW)).rows);
    expect(json).not.toMatch(/phone/i);
  });
});

describe("list.ts — RESTORED אינו חוסם", () => {
  const content = { startTime: START_A.toISOString() };
  const msg = (status: string) => ({
    sourceId: "a1",
    templateId: "appointment_reminder_24h",
    status,
    errorCode: null,
    content,
  });

  it("CANCELED תקף → תזכורת 24ש' מוסתרת (3ש' נשארת)", async () => {
    seed({ appointments: [appt("a1")], reminderMsgs: [msg("CANCELED")] });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.key)).toEqual(["reminder_3h:a1"]);
  });

  it("RESTORED → שתי התזכורות חוזרות לרשימה (גם במצב mock)", async () => {
    seed({ appointments: [appt("a1")], reminderMsgs: [msg("RESTORED")] });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.key).sort()).toEqual(["reminder_24h:a1", "reminder_3h:a1"]);
  });

  it("RESTORED + CANCELED חדש → מוסתרת", async () => {
    seed({ appointments: [appt("a1")], reminderMsgs: [msg("RESTORED"), msg("CANCELED")] });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.key)).toEqual(["reminder_3h:a1"]);
  });

  it("CANCELED מיושן (התור הועבר) → לא חוסם", async () => {
    const stale = { ...msg("CANCELED"), content: { startTime: "2026-12-01T10:00:00.000Z" } };
    seed({ appointments: [appt("a1")], reminderMsgs: [stale] });
    const { rows } = await getPendingMessages(NOW);
    expect(rows.map((r) => r.key).sort()).toEqual(["reminder_24h:a1", "reminder_3h:a1"]);
  });
});
