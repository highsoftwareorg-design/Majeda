/**
 * lib/followups/__tests__/scheduler-cancellation.test.ts
 * Task 21.5(א) — findLiveFollowUpMessage מחריג CANCELED/RESTORED (real + mock).
 * ה-"DB" של Message מדומה בזיכרון (findFirst מיישם את status.notIn שנשלח), כדי לבדוק התנהגות.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

type Row = { id: string; sourceType: string; sourceId: string; direction: string; status: string };

const h = vi.hoisted(() => ({
  followUpFindMany: vi.fn(),
  followUpUpdate: vi.fn(),
  messageCreate: vi.fn(),
  messageFindFirst: vi.fn(),
  messageUpdateMany: vi.fn(),
  messageCount: vi.fn(),
  templateFindUnique: vi.fn(),
  adminTaskFindFirst: vi.fn(),
  adminTaskCreate: vi.fn(),
  sendTemplate: vi.fn(),
  isQuietHour: vi.fn(),
  isShabbat: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    followUp: { findMany: h.followUpFindMany, update: h.followUpUpdate },
    message: {
      create: h.messageCreate,
      findFirst: h.messageFindFirst,
      updateMany: h.messageUpdateMany,
      count: h.messageCount,
    },
    whatsAppTemplate: { findUnique: h.templateFindUnique },
    adminTask: { findFirst: h.adminTaskFindFirst, create: h.adminTaskCreate, delete: vi.fn() },
  },
}));
vi.mock("@/lib/whatsapp/index", () => ({ whatsappService: { sendTemplate: h.sendTemplate } }));
vi.mock("@/lib/whatsapp/quiet-hours", () => ({ isQuietHour: h.isQuietHour, isShabbat: h.isShabbat }));

import { processFollowUps } from "@/lib/followups/scheduler";

const FOLLOW_UP = {
  id: "fu-1",
  status: "PENDING",
  scheduledDate: new Date(),
  messageId: null,
  client: { id: "client-1", firstName: "שרה", lastName: "לוי", phone: "0501234567", marketingConsentChannel: "email" },
  rule: { recipientType: "client", clientTemplateId: null, adminNote: null, treatment: { name: "טיפול פנים" } },
};

let store: Row[] = [];
const row = (id: string, status: string, sourceId = "fu-1"): Row => ({
  id,
  sourceType: "follow_up",
  sourceId,
  direction: "outbound",
  status,
});

beforeEach(() => {
  vi.clearAllMocks();
  store = [];
  h.isQuietHour.mockReturnValue(false);
  h.isShabbat.mockReturnValue(false);
  h.followUpFindMany.mockResolvedValue([FOLLOW_UP]);
  h.followUpUpdate.mockResolvedValue({});
  h.messageUpdateMany.mockResolvedValue({ count: 1 });
  h.messageCount.mockResolvedValue(0);
  h.adminTaskFindFirst.mockResolvedValue(null);
  h.adminTaskCreate.mockResolvedValue({ id: "task-1" });
  h.templateFindUnique.mockResolvedValue({ category: "UTILITY", approvalStatus: "APPROVED", contentSid: "HX_TEST" });
  h.sendTemplate.mockResolvedValue({ externalId: "MOCK_WA_1" });
  h.messageCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const created = {
      id: "msg-new",
      sourceType: data.sourceType as string,
      sourceId: data.sourceId as string,
      direction: data.direction as string,
      status: data.status as string,
    };
    store.push(created);
    return created;
  });
  h.messageFindFirst.mockImplementation(
    async ({ where }: { where: { sourceType: string; sourceId: string; direction: string; status: { notIn: string[] } } }) => {
      const found = store.find(
        (r) =>
          r.sourceType === where.sourceType &&
          r.sourceId === where.sourceId &&
          r.direction === where.direction &&
          !where.status.notIn.includes(r.status),
      );
      return found ? { id: found.id } : null;
    },
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(["real", "mock"])("findLiveFollowUpMessage — מצב %s", (mode) => {
  beforeEach(() => vi.stubEnv("WHATSAPP_MODE", mode));

  it("סינון ה-where כולל CANCELED ו-RESTORED (ו-FAILED)", async () => {
    await processFollowUps();
    const notIn: string[] = h.messageFindFirst.mock.calls[0][0].where.status.notIn;
    expect(notIn).toEqual(expect.arrayContaining(["FAILED", "CANCELED", "RESTORED"]));
    if (mode === "real") expect(notIn).toContain("MOCK");
    else expect(notIn).not.toContain("MOCK");
  });

  it("מעקב ששוחזר ל-PENDING עם שורת CANCELED: נשלח כרגיל ולא מקושר לשורת הביטול", async () => {
    store.push(row("cancel-row", "CANCELED"));

    const result = await processFollowUps();

    expect(h.messageCreate).toHaveBeenCalledOnce();
    expect(h.sendTemplate).toHaveBeenCalledOnce();
    expect(h.messageUpdateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }),
    );
    // לעולם לא מקושר לשורת הביטול
    for (const call of h.followUpUpdate.mock.calls) {
      expect(call[0].data.messageId).not.toBe("cancel-row");
    }
    if (mode === "real") {
      expect(h.followUpUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "fu-1" }, data: { messageId: "msg-new" } }),
      );
      expect(result.sentToClient).toBe(1);
    } else {
      expect(result.mocked).toBe(1);
      expect(result.sentToClient).toBe(0);
    }
  });

  it("שורת RESTORED אינה הודעה חיה", async () => {
    store.push(row("restored-row", "RESTORED"));
    await processFollowUps();
    expect(h.messageCreate).toHaveBeenCalledOnce();
    for (const call of h.followUpUpdate.mock.calls) {
      expect(call[0].data.messageId).not.toBe("restored-row");
    }
  });

  it("CANCELED + RESTORED יחד: עדיין נשלח הודעה חדשה אחת", async () => {
    store.push(row("c1", "CANCELED"), row("r1", "RESTORED"));
    await processFollowUps();
    expect(h.messageCreate).toHaveBeenCalledOnce();
    expect(h.sendTemplate).toHaveBeenCalledOnce();
  });

  it("בקרה: הודעה חיה אמיתית (SENT) עדיין חוסמת שליחה כפולה", async () => {
    store.push(row("c1", "CANCELED"), row("sent-row", "SENT"));

    const result = await processFollowUps();

    expect(h.messageCreate).not.toHaveBeenCalled();
    expect(h.sendTemplate).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
    if (mode === "real") {
      expect(h.followUpUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ data: { messageId: "sent-row" } }),
      );
    }
  });

  it("הודעה של מעקב אחר לא משפיעה", async () => {
    store.push(row("other-cancel", "CANCELED", "fu-other"));
    await processFollowUps();
    expect(h.messageCreate).toHaveBeenCalledOnce();
  });
});

describe("MOCK מול real (רגרסיה)", () => {
  it("real: שורת MOCK לא חוסמת; mock: שורת MOCK חוסמת", async () => {
    store.push(row("mock-row", "MOCK"));

    vi.stubEnv("WHATSAPP_MODE", "real");
    await processFollowUps();
    expect(h.messageCreate).toHaveBeenCalledOnce();

    vi.clearAllMocks();
    store = [row("mock-row", "MOCK")];
    h.followUpFindMany.mockResolvedValue([FOLLOW_UP]);
    vi.stubEnv("WHATSAPP_MODE", "mock");
    await processFollowUps();
    expect(h.messageCreate).not.toHaveBeenCalled();
  });
});
