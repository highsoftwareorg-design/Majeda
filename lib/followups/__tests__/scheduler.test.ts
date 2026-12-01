/**
 * lib/followups/__tests__/scheduler.test.ts
 * Tasks 8.5 / 8.6 — בדיקות ל-processFollowUps (FR-FU-03, FR-FU-04).
 *
 * כל קריאות ל-Prisma, ל-WhatsApp service ולבדיקות שעות שקטות ממוקות.
 * אין גישה אמיתית ל-DB או לרשת.
 *
 * בודק:
 * 1. מעקב PENDING עם recipientType=client → whatsappService.sendTemplate נקרא,
 *    followUp.update נקרא עם status=SENT.
 * 2. מעקב PENDING עם recipientType=admin → adminTask.create נקרא,
 *    followUp.update נקרא עם status=SENT.
 * 3. מעקב שמועדו מחר (findMany מחזיר ריק) → אין עיבוד.
 * 4. findMany נקרא עם scheduledDate: { lte: ... } — חלון זמן עד שעה מעכשיו.
 * 5. mock mode: whatsappService.sendTemplate הוא vi.fn() (אין רשת אמיתית).
 *
 * הרצה: `npx vitest run lib/followups/__tests__/scheduler.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// --- Mocks (חייבים לפני ה-imports של המודולים הממוקים) ---

const {
  mockFollowUpFindMany,
  mockFollowUpUpdate,
  mockMessageCreate,
  mockWhatsAppTemplateFindUnique,
  mockMessageFindFirst,
  mockMessageUpdateMany,
  mockAdminTaskFindFirst,
  mockAdminTaskCreate,
  mockAdminTaskDelete,
  mockSendTemplate,
  mockIsQuietHour,
  mockIsShabbat,
} = vi.hoisted(() => ({
  mockFollowUpFindMany: vi.fn(),
  mockFollowUpUpdate: vi.fn().mockResolvedValue({}),
  mockMessageCreate: vi.fn().mockResolvedValue({ id: "msg-1" }),
  mockWhatsAppTemplateFindUnique: vi.fn().mockResolvedValue({ category: "UTILITY" }),
  mockMessageFindFirst: vi.fn().mockResolvedValue(null),
  mockMessageUpdateMany: vi.fn().mockResolvedValue({ count: 1 }),
  mockAdminTaskFindFirst: vi.fn().mockResolvedValue(null),
  mockAdminTaskCreate: vi.fn().mockResolvedValue({ id: "task-1" }),
  mockAdminTaskDelete: vi.fn().mockResolvedValue({}),
  mockSendTemplate: vi.fn().mockResolvedValue({ externalId: "MOCK_WA_123" }),
  mockIsQuietHour: vi.fn().mockReturnValue(false),
  mockIsShabbat: vi.fn().mockReturnValue(false),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    followUp: {
      findMany: mockFollowUpFindMany,
      update: mockFollowUpUpdate,
    },
    message: {
      create: mockMessageCreate,
      findFirst: mockMessageFindFirst,
      updateMany: mockMessageUpdateMany,
    },
    whatsAppTemplate: {
      findUnique: mockWhatsAppTemplateFindUnique,
    },
    adminTask: {
      findFirst: mockAdminTaskFindFirst,
      create: mockAdminTaskCreate,
      delete: mockAdminTaskDelete,
    },
  },
}));

vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: {
    sendTemplate: mockSendTemplate,
  },
}));

vi.mock("@/lib/whatsapp/quiet-hours", () => ({
  isQuietHour: mockIsQuietHour,
  isShabbat: mockIsShabbat,
}));

// --- Import אחרי ה-mocks ---
import { processFollowUps } from "@/lib/followups/scheduler";

// --- נתוני בדיקה ---

const NOW = new Date("2026-11-07T10:00:00Z");

const MOCK_CLIENT = {
  id: "client-1",
  firstName: "מג'ידה",
  lastName: "כהן",
  phone: "0501234567",
  marketingConsentChannel: "email",
};

/** מעקב עם recipientType=client */
const CLIENT_FOLLOW_UP = {
  id: "followup-client",
  status: "PENDING",
  scheduledDate: NOW,
  messageId: null,
  client: MOCK_CLIENT,
  rule: {
    recipientType: "client",
    clientTemplateId: null, // ברירת מחדל: post_treatment_followup
    adminNote: null,
    treatment: { name: "טיפול פנים" },
  },
};

/** מעקב עם recipientType=admin */
const ADMIN_FOLLOW_UP = {
  id: "followup-admin",
  status: "PENDING",
  scheduledDate: NOW,
  messageId: null,
  client: { ...MOCK_CLIENT, id: "client-2" },
  rule: {
    recipientType: "admin",
    clientTemplateId: null,
    adminNote: "ליצור קשר ידני",
    treatment: { name: "טיפול פנים" },
  },
};

// --- בדיקות ---

describe("processFollowUps — scheduler (משימה 8.5/8.6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // ברירות מחדל לאחר clearAllMocks
    mockFollowUpUpdate.mockResolvedValue({});
    mockMessageCreate.mockResolvedValue({ id: "msg-1" });
    mockWhatsAppTemplateFindUnique.mockResolvedValue({ category: "UTILITY" });
    mockAdminTaskFindFirst.mockResolvedValue(null);
    mockAdminTaskCreate.mockResolvedValue({ id: "task-1" });
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_WA_123" });
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    delete process.env.WHATSAPP_MODE; // מצב Mock (ברירת מחדל בבדיקות)
  });

  afterEach(() => {
    delete process.env.WHATSAPP_MODE;
  });

  // ════════════════════════════════════════════════════════
  // 1. מעקב עם recipientType=client
  // ════════════════════════════════════════════════════════

  describe("recipientType=client — שליחת WhatsApp", () => {
    beforeEach(() => {
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);
    });

    it("whatsappService.sendTemplate נקרא עבור מעקב client", async () => {
      await processFollowUps();

      expect(mockSendTemplate).toHaveBeenCalledOnce();
      const callArg = mockSendTemplate.mock.calls[0][0];
      expect(callArg.to).toBe(MOCK_CLIENT.phone);
      // 14.6: ללא clientTemplateId מוגדר → post_treatment_followup
      expect(callArg.templateName).toBe("post_treatment_followup");
      // משתנים: firstName + treatment (שם הטיפול מהכלל, ללא קידומת "טיפול")
      expect(callArg.freeTextBody).toContain("פנים");
      expect(callArg.freeTextBody).toContain("מג'ידה");
      expect(callArg.freeTextBody).not.toMatch(/\{\{|undefined|null/);
    });

    it("followUp.update נקרא עם status=SENT לאחר שליחה", async () => {
      await processFollowUps();

      // followUp.update נקרא לפחות פעם אחת עם status=SENT
      const sentCall = mockFollowUpUpdate.mock.calls.find(
        (call) => call[0]?.data?.status === "SENT"
      );
      expect(sentCall).toBeDefined();
      expect(sentCall![0].where.id).toBe("followup-client");
    });

    it("prisma.message.create נקרא כדי לרשום הודעה לפני השליחה", async () => {
      await processFollowUps();

      expect(mockMessageCreate).toHaveBeenCalledOnce();
      const createArg = mockMessageCreate.mock.calls[0][0];
      expect(createArg.data.clientId).toBe(MOCK_CLIENT.id);
      expect(createArg.data.direction).toBe("outbound");
      expect(createArg.data.sourceType).toBe("follow_up");
    });

    it("whatsappService.sendTemplate הוא mock — אין קריאת רשת אמיתית", () => {
      // הבדיקה עצמה מאשרת שה-service הוא vi.fn()
      expect(vi.isMockFunction(mockSendTemplate)).toBe(true);
    });
  });

  // ════════════════════════════════════════════════════════
  // 2. מעקב עם recipientType=admin
  // ════════════════════════════════════════════════════════

  describe("recipientType=admin — יצירת AdminTask", () => {
    beforeEach(() => {
      mockFollowUpFindMany.mockResolvedValue([ADMIN_FOLLOW_UP]);
    });

    it("prisma.adminTask.create נקרא עבור מעקב admin", async () => {
      await processFollowUps();

      expect(mockAdminTaskCreate).toHaveBeenCalledOnce();
      const createArg = mockAdminTaskCreate.mock.calls[0][0];
      expect(createArg.data.followUpId).toBe("followup-admin");
      expect(createArg.data.status).toBe("OPEN");
    });

    it("whatsappService.sendTemplate לא נקרא עבור מעקב admin-only", async () => {
      await processFollowUps();

      expect(mockSendTemplate).not.toHaveBeenCalled();
    });

    it("followUp.update נקרא עם status=SENT לאחר יצירת המשימה", async () => {
      await processFollowUps();

      const sentCall = mockFollowUpUpdate.mock.calls.find(
        (call) => call[0]?.data?.status === "SENT"
      );
      expect(sentCall).toBeDefined();
      expect(sentCall![0].where.id).toBe("followup-admin");
    });

    it("לא יוצר AdminTask אם כבר קיימת משימה OPEN למעקב", async () => {
      mockAdminTaskFindFirst.mockResolvedValue({ id: "existing-task" });

      await processFollowUps();

      expect(mockAdminTaskCreate).not.toHaveBeenCalled();
    });
  });

  // ════════════════════════════════════════════════════════
  // 2b. 14.6 — מצב real: ללא תבנית מאושרת ומחוץ לחלון → לא נשלח, נשאר PENDING
  // ════════════════════════════════════════════════════════

  describe("14.6 — מצב real ללא תבנית מאושרת", () => {
    beforeEach(() => {
      process.env.WHATSAPP_MODE = "real";
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);
      mockWhatsAppTemplateFindUnique.mockResolvedValue({
        category: "UTILITY",
        approvalStatus: "NOT_SUBMITTED",
        contentSid: null,
      });
      mockMessageFindFirst.mockResolvedValue(null); // מחוץ לחלון 24 שעות
    });

    it("הודעה FAILED (no_approved_template), לא נשלחת, ולא מסומנת SENT", async () => {
      const result = await processFollowUps();

      expect(mockSendTemplate).not.toHaveBeenCalled();
      expect(mockMessageUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "FAILED", errorCode: "no_approved_template" }),
        })
      );
      const sentCall = mockFollowUpUpdate.mock.calls.find(
        (call) => call[0]?.data?.status === "SENT"
      );
      expect(sentCall).toBeUndefined();
      // לא נקבע messageId — הניסיון יחזור במחזור הבא
      const linkCall = mockFollowUpUpdate.mock.calls.find((call) => call[0]?.data?.messageId);
      expect(linkCall).toBeUndefined();
      expect(result.sentToClient).toBe(0);
      expect(result.skipped).toBe(1);
    });
  });

  // ════════════════════════════════════════════════════════
  // 3. מעקב שמועדו מחר — לא מעובד
  // ════════════════════════════════════════════════════════

  describe("מועד מחר — מחוץ לחלון הזמן", () => {
    it("כאשר findMany לא מחזיר מעקבים (יום מחר מחוץ לחלון) — אין עיבוד", async () => {
      // findMany מחזיר ריק — מדמה שמועד המחר מחוץ ל-windowEnd
      mockFollowUpFindMany.mockResolvedValue([]);

      const result = await processFollowUps();

      expect(mockSendTemplate).not.toHaveBeenCalled();
      expect(mockAdminTaskCreate).not.toHaveBeenCalled();
      expect(mockFollowUpUpdate).not.toHaveBeenCalled();
      expect(result.sentToClient).toBe(0);
      expect(result.adminTasksCreated).toBe(0);
    });

    it("findMany נקרא עם scheduledDate: { lte: ... } — חלון שעה אחת בלבד", async () => {
      mockFollowUpFindMany.mockResolvedValue([]);

      const before = new Date();
      await processFollowUps();
      const after = new Date();

      expect(mockFollowUpFindMany).toHaveBeenCalledOnce();
      const whereArg = mockFollowUpFindMany.mock.calls[0][0].where;
      expect(whereArg.status).toBe("PENDING");
      expect(whereArg.scheduledDate).toBeDefined();

      // windowEnd = now + 1h — חייב להיות פחות מ-now + 2h
      const windowEnd: Date = whereArg.scheduledDate.lte;
      const twoHoursFromNow = new Date(after.getTime() + 2 * 60 * 60 * 1000);
      expect(windowEnd.getTime()).toBeLessThan(twoHoursFromNow.getTime());
      // ו-windowEnd חייב להיות אחרי before (כלומר עכשיו + משהו)
      expect(windowEnd.getTime()).toBeGreaterThan(before.getTime());
    });
  });

  // ════════════════════════════════════════════════════════
  // 4. שני מעקבים — client ו-admin — ביחד
  // ════════════════════════════════════════════════════════

  describe("שני מעקבים — client ו-admin — ביחד", () => {
    it("מעבד גם client וגם admin בריצה אחת", async () => {
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP, ADMIN_FOLLOW_UP]);

      const result = await processFollowUps();

      expect(mockSendTemplate).toHaveBeenCalledOnce();
      expect(mockAdminTaskCreate).toHaveBeenCalledOnce();
      expect(result.sentToClient).toBe(1);
      expect(result.adminTasksCreated).toBe(1);
    });
  });

  // ════════════════════════════════════════════════════════
  // 5. מעקב שכבר נשלח (messageId קיים) — לא נשלח שוב
  // ════════════════════════════════════════════════════════

  describe("אידמפוטנטיות — messageId קיים → לא נשלח שוב", () => {
    it("מעקב עם messageId קיים → sendTemplate לא נקרא", async () => {
      const alreadySentFollowUp = { ...CLIENT_FOLLOW_UP, messageId: "existing-msg" };
      mockFollowUpFindMany.mockResolvedValue([alreadySentFollowUp]);

      await processFollowUps();

      expect(mockSendTemplate).not.toHaveBeenCalled();
    });
  });

  // ════════════════════════════════════════════════════════
  // 6. מעקב ידני (ללא ruleId) — מדולג
  // ════════════════════════════════════════════════════════

  describe("מעקב ידני — ללא rule", () => {
    it("מעקב ללא rule (ruleId=null) → מדולג (skipped++)", async () => {
      const manualFollowUp = { ...CLIENT_FOLLOW_UP, rule: null };
      mockFollowUpFindMany.mockResolvedValue([manualFollowUp]);

      const result = await processFollowUps();

      expect(mockSendTemplate).not.toHaveBeenCalled();
      expect(mockAdminTaskCreate).not.toHaveBeenCalled();
      expect(result.skipped).toBe(1);
    });
  });

  // ════════════════════════════════════════════════════════
  // 7. Task 16.7 — חסינות כפילות: ריצות עוקבות ומקבילות
  //    מסד בזיכרון (מוקים בלבד): Message + AdminTask נשמרים במערך, והמסננים מדמים Prisma.
  //    מקביליות = Promise.all על שתי קריאות ל-processFollowUps (שתי הריצות מתקדמות בהתאמה).
  // ════════════════════════════════════════════════════════

  describe("16.7 — חסינות כפילות (ריצות עוקבות ומקביליות)", () => {
    type FakeRow = { id: string; createdAt: Date } & Record<string, unknown>;

    /** מסנן בסגנון Prisma: ערך שווה, { not }, { in }. */
    function rowMatches(row: FakeRow, where: Record<string, unknown>): boolean {
      return Object.entries(where).every(([key, expected]) => {
        const actual = row[key];
        if (expected && typeof expected === "object") {
          const cond = expected as { not?: unknown; in?: unknown[] };
          if ("not" in cond) return actual !== cond.not;
          if ("in" in cond) return (cond.in ?? []).includes(actual);
        }
        return actual === expected;
      });
    }

    /** סדר דטרמיניסטי (createdAt, id) — כמו orderBy בשאילתות הייצור. */
    function byCreatedThenId(a: FakeRow, b: FakeRow): number {
      return a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
    }

    /** מתקין מסד בזיכרון למוקים של Message / AdminTask. כל שורה חדשה מקבלת createdAt מונוטוני. */
    function installFakeDb() {
      const messages: FakeRow[] = [];
      const tasks: FakeRow[] = [];
      let seq = 0;
      const BASE = Date.UTC(2026, 10, 7, 10, 0, 0);

      mockMessageCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        const n = ++seq;
        const row: FakeRow = { ...data, id: `msg-${n}`, createdAt: new Date(BASE + n) };
        messages.push(row);
        return { id: row.id };
      });
      mockMessageFindFirst.mockImplementation(
        async ({ where }: { where: Record<string, unknown> }) => {
          const hit = messages.filter((r) => rowMatches(r, where)).sort(byCreatedThenId)[0];
          return hit ? { id: hit.id } : null;
        }
      );
      mockMessageUpdateMany.mockImplementation(
        async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          let count = 0;
          for (const row of messages) {
            if (rowMatches(row, where)) {
              Object.assign(row, data);
              count++;
            }
          }
          return { count };
        }
      );
      mockAdminTaskCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        const n = ++seq;
        const row: FakeRow = { ...data, id: `task-${n}`, createdAt: new Date(BASE + n) };
        tasks.push(row);
        return { id: row.id };
      });
      mockAdminTaskFindFirst.mockImplementation(
        async ({ where }: { where: Record<string, unknown> }) => {
          const hit = tasks.filter((r) => rowMatches(r, where)).sort(byCreatedThenId)[0];
          return hit ? { id: hit.id } : null;
        }
      );
      mockAdminTaskDelete.mockImplementation(async ({ where }: { where: { id: string } }) => {
        const idx = tasks.findIndex((t) => t.id === where.id);
        if (idx >= 0) tasks.splice(idx, 1);
        return { id: where.id };
      });

      return { messages, tasks };
    }

    const followUpWith = (id: string, recipientType: string) => ({
      ...CLIENT_FOLLOW_UP,
      id,
      rule: { ...CLIENT_FOLLOW_UP.rule, recipientType },
    });

    /** מספר עדכוני מעקב שמכילים status=SENT (לבדיקה שרק הזוכה סוגר את המעקב). */
    const sentUpdates = () =>
      mockFollowUpUpdate.mock.calls.filter((call) => call[0]?.data?.status === "SENT");

    beforeEach(() => {
      installFakeDb();
    });

    // ── ריצות עוקבות (sequential) ──────────────────────────────────────────

    it("ריצה ראשונה שולחת פעם אחת ומקשרת את messageId למעקב", async () => {
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

      const result = await processFollowUps();

      expect(mockSendTemplate).toHaveBeenCalledOnce();
      expect(result.sentToClient).toBe(1);
      const linkCall = mockFollowUpUpdate.mock.calls.find((call) => call[0]?.data?.messageId);
      expect(linkCall).toBeDefined();
      expect(linkCall![0].data.messageId).toBe("msg-1");
    });

    it("ריצה שנייה על אותו מעקב (messageId עדיין ריק באובייקט) → לא שולחת, מקשרת להודעה הקיימת ומסמנת SENT", async () => {
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

      await processFollowUps();
      mockFollowUpUpdate.mockClear();
      const second = await processFollowUps();

      expect(mockSendTemplate).toHaveBeenCalledOnce(); // רק מהריצה הראשונה
      expect(second.sentToClient).toBe(0);
      expect(second.skipped).toBe(1);
      const linkCall = mockFollowUpUpdate.mock.calls.find((call) => call[0]?.data?.messageId);
      expect(linkCall![0].data.messageId).toBe("msg-1");
      expect(sentUpdates()).toHaveLength(1);
    });

    it("הודעה FAILED קודמת אינה חוסמת ניסיון חוזר — נשלחת פעם אחת", async () => {
      const { messages } = installFakeDb();
      messages.push({
        id: "msg-old",
        createdAt: new Date(0),
        clientId: MOCK_CLIENT.id,
        direction: "outbound",
        sourceType: "follow_up",
        sourceId: CLIENT_FOLLOW_UP.id,
        status: "FAILED",
      });
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

      const result = await processFollowUps();

      expect(mockSendTemplate).toHaveBeenCalledOnce();
      expect(result.sentToClient).toBe(1);
    });

    it("אדמין — ריצה שנייה לא יוצרת משימה נוספת ולא סופרת אותה", async () => {
      mockFollowUpFindMany.mockResolvedValue([ADMIN_FOLLOW_UP]);

      const first = await processFollowUps();
      const second = await processFollowUps();

      expect(mockAdminTaskCreate).toHaveBeenCalledOnce();
      expect(first.adminTasksCreated).toBe(1);
      expect(second.adminTasksCreated).toBe(0);
    });

    // ── ריצות מקבילות (concurrent) ─────────────────────────────────────────

    it("מקביליות — שתי ריצות על מעקב client → שליחה אחת בלבד; המפסידה מסומנת FAILED (duplicate_run)", async () => {
      const { messages } = installFakeDb();
      mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

      const [r1, r2] = await Promise.all([processFollowUps(), processFollowUps()]);

      expect(mockSendTemplate).toHaveBeenCalledOnce();
      expect(r1.sentToClient + r2.sentToClient).toBe(1);
      const duplicates = messages.filter((m) => m.errorCode === "duplicate_run");
      expect(duplicates).toHaveLength(1);
      expect(duplicates[0].status).toBe("FAILED");
      expect(messages.filter((m) => m.status !== "FAILED")).toHaveLength(1);
      // המפסידה לא סוגרת את המעקב — רק הזוכה (כלומר SENT פעם אחת)
      expect(sentUpdates()).toHaveLength(1);
    });

    it("מקביליות — recipientType=both → שליחה אחת, משימה אחת, ללא כפילות ב-adminTasksCreated", async () => {
      const { tasks } = installFakeDb();
      mockFollowUpFindMany.mockResolvedValue([followUpWith("followup-both", "both")]);

      const [r1, r2] = await Promise.all([processFollowUps(), processFollowUps()]);

      expect(mockSendTemplate).toHaveBeenCalledOnce();
      // אם שתי הריצות יצרו משימה במקביל, המפסידה מוחקת את שורתה; בכל מקרה נשארת משימה אחת
      expect(tasks).toHaveLength(1);
      expect(r1.adminTasksCreated + r2.adminTasksCreated).toBe(1);
      expect(sentUpdates().length).toBeGreaterThanOrEqual(1);
    });

    it("מקביליות — admin-only → משימה OPEN אחת בלבד; adminTasksCreated סה\"כ = 1", async () => {
      const { tasks } = installFakeDb();
      mockFollowUpFindMany.mockResolvedValue([ADMIN_FOLLOW_UP]);

      const [r1, r2] = await Promise.all([processFollowUps(), processFollowUps()]);

      expect(tasks).toHaveLength(1);
      expect(mockSendTemplate).not.toHaveBeenCalled();
      expect(r1.adminTasksCreated + r2.adminTasksCreated).toBe(1);
    });
  });
});
