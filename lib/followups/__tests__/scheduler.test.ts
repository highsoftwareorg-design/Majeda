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
  mockMessageCount,
  mockSendTemplate,
  mockIsQuietHour,
  mockIsShabbat,
} = vi.hoisted(() => ({
  mockMessageCount: vi.fn().mockResolvedValue(0),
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
      count: mockMessageCount,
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
    // תבנית מאושרת (Content API): שליחה ב-real עוברת את שכבת האישור בלי תלות בחלון השירות
    mockWhatsAppTemplateFindUnique.mockResolvedValue({ category: "UTILITY", approvalStatus: "APPROVED", contentSid: "HX_TEST_FOLLOWUP" });
    mockAdminTaskFindFirst.mockResolvedValue(null);
    mockAdminTaskCreate.mockResolvedValue({ id: "task-1" });
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_WA_123" });
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    mockMessageCount.mockResolvedValue(0);
    // 17.8: ברירת המחדל של הקובץ = real (כמו לפני 17.8); מצב mock נבדק בבלוק 17.8 בסוף הקובץ
    process.env.WHATSAPP_MODE = "real";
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
      // תבנית מאושרת → Content API: המשתנים מופיעים ב-contentVariables (ללא undefined/null)
      expect(callArg.contentSid).toBe("HX_TEST_FOLLOWUP");
      expect(Object.values(callArg.contentVariables)).toEqual(expect.arrayContaining(["פנים", "מג'ידה"]));
      expect(Object.values(callArg.contentVariables).join(" ")).not.toMatch(/undefined|null/);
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
          const cond = expected as { not?: unknown; in?: unknown[]; notIn?: unknown[] };
          if ("not" in cond) return actual !== cond.not;
          if ("notIn" in cond) return !(cond.notIn ?? []).includes(actual); // 17.8: סינון mock/real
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

// ════════════════════════════════════════════════════════
// 17.7 — תקרת 3 כשלונות למעקב (לפני message.create)
// ════════════════════════════════════════════════════════

/** שורת Message מדומה לתקרה (שדות שנבדקים ב-where בלבד). */
type FollowUpCapRow = Record<string, unknown> & {
  id: string;
  status: string;
  errorCode: string | null;
  sourceType: string | null;
  sourceId: string | null;
};

function matchesFollowUpField(row: FollowUpCapRow, field: string, cond: unknown): boolean {
  const val = row[field];
  if (cond === null) return val === null;
  if (typeof cond === "object" && cond !== null) {
    const c = cond as { in?: unknown[]; notIn?: unknown[] };
    if (c.in) return c.in.includes(val);
    if (c.notIn) return !c.notIn.includes(val);
  }
  return val === cond;
}

function matchesFollowUpWhere(row: FollowUpCapRow, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") {
      return (cond as Record<string, unknown>[]).some((sub) =>
        Object.entries(sub).every(([f, c]) => matchesFollowUpField(row, f, c))
      );
    }
    return matchesFollowUpField(row, key, cond);
  });
}

describe("17.7 — תקרת 3 כשלונות למעקב (ללא שורות FAILED בכל ריצה)", () => {
  let rows: FollowUpCapRow[];
  let seq: number;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  /** מזריע n שורות FAILED למעקב (errorCode ברירת מחדל: no_approved_template — נספרת בתקרה). */
  function seedFailed(followUpId: string, n: number, errorCode: string | null = "no_approved_template") {
    for (let i = 0; i < n; i++) {
      rows.push({
        id: `seed-${++seq}`,
        status: "FAILED",
        errorCode,
        sourceType: "follow_up",
        sourceId: followUpId,
      });
    }
  }

  beforeEach(() => {
    vi.clearAllMocks();
    rows = [];
    seq = 0;
    process.env.WHATSAPP_MODE = "real";
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    // תבנית לא מאושרת + מחוץ לחלון → no_approved_template (FAILED, בלי שליחה)
    mockWhatsAppTemplateFindUnique.mockResolvedValue({
      category: "UTILITY",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue(null);
    mockFollowUpUpdate.mockResolvedValue({});
    mockAdminTaskFindFirst.mockResolvedValue(null);
    // מסד מדומה מינימלי: create מוסיף שורה, updateMany מעדכן לפי where, count סופר לפי where
    mockMessageCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `m-${++seq}`, errorCode: null, errorMessage: null, ...data } as unknown as FollowUpCapRow;
      rows.push(row);
      return row;
    });
    mockMessageUpdateMany.mockImplementation(
      async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const matched = rows.filter((r) => matchesFollowUpWhere(r, where));
        matched.forEach((r) => Object.assign(r, data));
        return { count: matched.length };
      }
    );
    mockMessageCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      rows.filter((r) => matchesFollowUpWhere(r, where)).length
    );
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    delete process.env.WHATSAPP_MODE;
  });

  it("10 ריצות עם כשל קבוע → בדיוק 3 שורות FAILED ו-3 יצירות Message", async () => {
    mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

    for (let i = 0; i < 10; i++) {
      await processFollowUps();
    }

    expect(rows.filter((r) => r.status === "FAILED" && r.sourceId === "followup-client")).toHaveLength(3);
    expect(mockMessageCreate).toHaveBeenCalledTimes(3);
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  it("3 כשלונות קיימים → אין Message חדש, המעקב נשאר PENDING (לא SENT), skipped עולה", async () => {
    seedFailed("followup-client", 3);
    mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

    const result = await processFollowUps();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    const sentCall = mockFollowUpUpdate.mock.calls.find((call) => call[0]?.data?.status === "SENT");
    expect(sentCall).toBeUndefined();
    expect(result.sentToClient).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("שורות duplicate_run אינן נספרות בתקרה — המשך ניסיונות רגיל", async () => {
    seedFailed("followup-client", 5, "duplicate_run");
    mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

    await processFollowUps();

    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
  });

  it("2 כשלונות קיימים → עדיין מנסה", async () => {
    seedFailed("followup-client", 2);
    mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);

    await processFollowUps();

    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
  });

  it("לוג מצטבר אחד לריצה: 2 מעקבים שנחסמו → שורת אזהרה אחת עם הספירה", async () => {
    seedFailed("followup-client", 3);
    seedFailed("followup-2", 3);
    mockFollowUpFindMany.mockResolvedValue([
      CLIENT_FOLLOW_UP,
      { ...CLIENT_FOLLOW_UP, id: "followup-2" },
    ]);

    const result = await processFollowUps();

    expect(result.skipped).toBe(2);
    const capLogs = warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes("דולגו"));
    expect(capLogs).toHaveLength(1);
    expect(String(capLogs[0][0])).toContain("2 הודעות דולגו");
  });

  it("הצלחה אחרי 2 כשלונות: המעקב נשלח ומסומן SENT", async () => {
    const err = new Error("שגיאה בדיקה");
    // שני כשלונות (no_approved_template) ואז תבנית מאושרת ושליחה מוצלחת
    mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);
    mockWhatsAppTemplateFindUnique.mockResolvedValue({ category: "UTILITY", approvalStatus: "APPROVED", contentSid: "HX_FU" });
    mockSendTemplate.mockRejectedValueOnce(err).mockRejectedValueOnce(err).mockResolvedValueOnce({ externalId: "MOCK_OK" });

    const results: Array<{ sentToClient: number }> = [];
    for (let i = 0; i < 3; i++) {
      results.push(await processFollowUps());
    }

    expect(results.map((r) => r.sentToClient)).toEqual([0, 0, 1]);
    expect(rows.filter((r) => r.status === "FAILED" && r.sourceId === "followup-client")).toHaveLength(2);
  });
});

// ════════════════════════════════════════════════════════
// 17.8 — מצב mock (D5): יומן MOCK בלבד (בלי messageId/SENT, בלי תקרה); mock→real לא נחסם
// ════════════════════════════════════════════════════════

describe("17.8 — scheduler במצב mock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WHATSAPP_MODE", "mock");
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    // תבנית מאושרת (Content API): שליחה ב-real עוברת את שכבת האישור בלי תלות בחלון השירות
    mockWhatsAppTemplateFindUnique.mockResolvedValue({ category: "UTILITY", approvalStatus: "APPROVED", contentSid: "HX_TEST_FOLLOWUP" });
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    mockMessageCreate.mockResolvedValue({ id: "msg-1" });
    mockFollowUpUpdate.mockResolvedValue({});
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_WA_123" });
    mockAdminTaskFindFirst.mockResolvedValue(null);
    mockAdminTaskCreate.mockResolvedValue({ id: "task-1" });
    mockFollowUpFindMany.mockResolvedValue([CLIENT_FOLLOW_UP]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("מעקב client במצב mock → שורת יומן אחת, בלי messageId ובלי SENT; המעקב נשאר PENDING", async () => {
    const result = await processFollowUps();

    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockFollowUpUpdate).not.toHaveBeenCalled();
    expect(result.sentToClient).toBe(0);
    expect(result.mocked).toBe(1);
  });

  it("ריצה שנייה במצב mock (שורת MOCK קיימת) → לא נוצרת שורה ולא נקראת שליחה", async () => {
    mockMessageFindFirst.mockResolvedValue({ id: "msg-mock-old" });

    const result = await processFollowUps();

    expect(mockMessageFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ sourceType: "follow_up", sourceId: "followup-client" }),
      }),
    );
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockFollowUpUpdate).not.toHaveBeenCalled();
    expect(result.mocked).toBe(0);
  });

  it("10 ריצות במצב mock על אותו מעקב → שורת יומן אחת בלבד", async () => {
    let rows = 0;
    mockMessageFindFirst.mockImplementation(async () => (rows > 0 ? { id: "msg-1" } : null));
    mockMessageCreate.mockImplementation(async () => {
      rows++;
      return { id: "msg-1" };
    });

    for (let i = 0; i < 10; i++) {
      await processFollowUps();
    }

    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
    expect(mockSendTemplate).toHaveBeenCalledTimes(1);
    expect(mockFollowUpUpdate).not.toHaveBeenCalled();
  });

  it("mock: לא נקראת תקרת הכשלונות (message.count) ולא נוצרות שורות FAILED", async () => {
    await processFollowUps();

    expect(mockMessageCount).not.toHaveBeenCalled();
    const failed = mockMessageCreate.mock.calls.filter(([arg]) => arg?.data?.status === "FAILED");
    expect(failed).toHaveLength(0);
  });

  it("mock: מעקב admin-only נשאר כמו היום (AdminTask, SENT)", async () => {
    mockFollowUpFindMany.mockResolvedValue([ADMIN_FOLLOW_UP]);

    const result = await processFollowUps();

    expect(mockAdminTaskCreate).toHaveBeenCalledOnce();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockFollowUpUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "followup-admin" }, data: { status: "SENT" } }),
    );
    expect(result.adminTasksCreated).toBe(1);
  });

  it("mock: שעות שקט → מדולג בלי יצירת שורה", async () => {
    mockIsQuietHour.mockReturnValue(true);

    const result = await processFollowUps();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result.mocked).toBe(0);
  });

  it("מעבר mock→real: שורת MOCK קיימת לא חוסמת; הסינון ב-real מתעלם מ-MOCK והמעקב נשלח", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    // ב-real ה-where של הבדיקה המוקדמת מתעלם מ-MOCK (ה-DB מחזיר null כשרק MOCK קיימת)
    mockMessageFindFirst.mockResolvedValue(null);

    const result = await processFollowUps();

    expect(mockMessageFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { notIn: ["FAILED", "MOCK", "CANCELED", "RESTORED"] } }),
      }),
    );
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockFollowUpUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "followup-client" }, data: { messageId: "msg-1" } }),
    );
    expect(result.sentToClient).toBe(1);
  });
});
