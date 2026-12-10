/**
 * lib/whatsapp/__tests__/reminders.test.ts
 * Tasks 6.4 / 6.5 — בדיקות ל-sendReminders24h, sendReminders3h וה-cron handler.
 *
 * כל הקריאות ל-Prisma, ל-WhatsApp service ולבדיקות שעות שקטות ממוקות.
 * אין גישה אמיתית ל-DB או לרשת.
 *
 * בדיקות sendReminders24h:
 *  1. תור 24h קדימה עם reminder24hSentAt=null, status=SCHEDULED → Message נוצרת (PENDING), reminder24hSentAt מסומן
 *  2. תור 24h קדימה אך reminder24hSentAt כבר מסומן → לא מעובד (idempotency)
 *  3. תור 48h קדימה (מחוץ לחלון) → לא נשלח
 *
 * בדיקות sendReminders3h:
 *  4. תור 3h קדימה עם reminder3hSentAt=null → Message נוצרת, reminder3hSentAt מסומן
 *  5. תור 3h קדימה אך reminder3hSentAt כבר מסומן → לא מעובד
 *
 * בדיקות cron handler (GET /api/cron/run):
 *  6. GET ללא Authorization header → 401
 *  7. GET עם Authorization: Bearer <CRON_SECRET> נכון → 200 עם { ok: true, results }
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/reminders.test.ts`
 */

import { vi, describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";

// --- מוקים (חייבים להיות לפני ה-imports) ---

const {
  mockFindMany,
  mockMessageCreate,
  mockMessageFindFirst,
  mockMessageUpdateMany,
  mockTemplateFindUnique,
  mockAppointmentUpdate,
  mockAppointmentUpdateMany,
  mockMessageCount,
  mockMessageFindMany,
  mockSendTemplate,
  mockIsQuietHour,
  mockIsShabbat,
} = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockMessageCreate: vi.fn(),
  mockMessageFindFirst: vi.fn(),
  mockMessageUpdateMany: vi.fn(),
  mockTemplateFindUnique: vi.fn(),
  mockAppointmentUpdate: vi.fn(),
  mockAppointmentUpdateMany: vi.fn(),
  mockMessageCount: vi.fn().mockResolvedValue(0),
  mockMessageFindMany: vi.fn().mockResolvedValue([]),
  mockSendTemplate: vi.fn().mockResolvedValue({ externalId: "MOCK_TEST_123" }),
  mockIsQuietHour: vi.fn().mockReturnValue(false),
  mockIsShabbat: vi.fn().mockReturnValue(false),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: {
      findMany: mockFindMany,
      update: mockAppointmentUpdate,
      updateMany: mockAppointmentUpdateMany,
    },
    message: {
      create: mockMessageCreate,
      findFirst: mockMessageFindFirst,
      findMany: mockMessageFindMany,
      updateMany: mockMessageUpdateMany,
      count: mockMessageCount,
    },
    whatsAppTemplate: {
      findUnique: mockTemplateFindUnique,
    },
  },
}));

/** כתובת מרפאה לבדיקות (ערך פיקטיבי, לא הערך האמיתי מ-.env). */
const TEST_CLINIC_ADDRESS = "כתובת בדיקה, עיר בדיקה";

/** תבנית מאושרת (ברירת מחדל לבדיקות התזכורות): מזהה Content פיקטיבי. */
function approvedTemplate(name: string, contentSid: string) {
  return { name, approvalStatus: "APPROVED", contentSid, approvedByMeta: true };
}

vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: {
    sendTemplate: mockSendTemplate,
    parseWebhookEvent: vi.fn().mockReturnValue(null),
  },
}));

// §23 (23.4): המוק שומר על היישום האמיתי לשאר הפונקציות (חלון/מועד מותר בשימוש reminder-send-time.ts),
// וגוזר ממנו את isAllowedSendTime לפי המוקים של שעות שקט/שבת — כך שמועד ההקדמה/הדחייה וה-due עקביים לאותו מוק.
vi.mock("@/lib/whatsapp/quiet-hours", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/whatsapp/quiet-hours")>();
  return {
    ...actual,
    isQuietHour: mockIsQuietHour,
    isShabbat: mockIsShabbat,
    isAllowedSendTime: (d: Date) => !mockIsQuietHour(d) && !mockIsShabbat(d),
  };
});

// מוק ל-next/server — נדרש לבדיקות ה-cron handler
vi.mock("next/server", () => ({
  NextRequest: class MockNextRequest {
    private _headers: Map<string, string>;
    constructor(_url: string, init?: { headers?: Record<string, string> }) {
      this._headers = new Map(Object.entries(init?.headers ?? {}));
    }
    get headers() {
      return { get: (k: string) => this._headers.get(k) ?? null };
    }
  },
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

// --- imports אחרי המוקים ---

import {
  sendReminders24h,
  sendReminders3h,
  getReminderWindow,
  getReminderEligibility,
  isBookedTooLateForReminder,
} from "@/lib/whatsapp/reminders";

// --- נתוני עזר ---

/**
 * §23 (23.4): ברירת המחדל של startTime הייתה `new Date()` (אפס זמן עד התור). מאחר שהסינון לפי מועד נעשה ב-JS,
 * ברירת המחדל קבועה: חמישי 10.12 11:00 ישראל. ה-`now` של כל describe נקבע למועד ה-due שלה (ראו DUE_START).
 */
const DEFAULT_START = new Date("2026-12-10T09:00:00.000Z");
/** מועד הפעלה (due) לתור ברירת המחדל לפי סוג תזכורת (24ש' → רביעי 11:00 ישראל; 3ש' → חמישי 08:00 ישראל). */
const dueFor = (kind: "24h" | "3h"): Date =>
  new Date(DEFAULT_START.getTime() - (kind === "24h" ? 24 : 3) * 60 * 60 * 1000);

function makeAppointment(overrides: Record<string, unknown> = {}) {
  return {
    id: "appt-1",
    clientId: "client-1",
    startTime: DEFAULT_START,
    endTime: new Date(DEFAULT_START.getTime() + 60 * 60 * 1000),
    status: "SCHEDULED",
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    treatmentId: "treatment-1",
    therapist: "מג׳ידה",
    room: "חדר 1",
    notes: null,
    // 17.6: תור "ותיק" כברירת מחדל (לא נקבע מאוחר), כך שהגנת "נקבע מאוחר" לא משפיעה על בדיקות קיימות
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date(),
    client: {
      id: "client-1",
      firstName: "שרה",
      lastName: "לוי",
      phone: "+972501234567",
      email: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    treatment: {
      id: "treatment-1",
      name: "טיפול פנים",
      durationMinutes: 60,
      price: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    ...overrides,
  };
}

const FAKE_MESSAGE = {
  id: "msg-1",
  clientId: "client-1",
  channel: "whatsapp",
  templateId: "appointment_reminder_24h",
  status: "PENDING",
  sourceType: "appointment",
  sourceId: "appt-1",
  direction: "outbound",
  createdAt: new Date(),
  updatedAt: new Date(),
};

// ════════════════════════════════════════════════════════════════════════════════
// sendReminders24h
// ════════════════════════════════════════════════════════════════════════════════

describe("sendReminders24h", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // §23 (23.4): now = מועד ה-due של התור (הסינון לפי מועד ב-JS)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueFor("24h"));
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockMessageCreate.mockResolvedValue(FAKE_MESSAGE);
    mockAppointmentUpdate.mockResolvedValue({});
    mockAppointmentUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_TEST_123" });
    // 14.6: מצב אמיתי כדי לאכוף כללי אישור/חלון; תבנית 24h מאושרת כברירת מחדל
    process.env.WHATSAPP_MODE = "real";
    process.env.CLINIC_ADDRESS = TEST_CLINIC_ADDRESS;
    mockTemplateFindUnique.mockResolvedValue(
      approvedTemplate("appointment_reminder_24h", "HX_TEST_24H")
    );
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    mockMessageCount.mockResolvedValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.WHATSAPP_MODE;
    delete process.env.CLINIC_ADDRESS;
  });

  it("1. תור 24h קדימה עם reminder24hSentAt=null, status=SCHEDULED — יוצר Message ומסמן reminder24hSentAt", async () => {
    const apt = makeAppointment({ status: "SCHEDULED", reminder24hSentAt: null });
    // findMany מחזיר את התור הזה (כי הוא עומד בתנאי החלון)
    mockFindMany.mockResolvedValue([apt]);

    const result = await sendReminders24h();

    // Message נוצרה
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          clientId: "client-1",
          channel: "whatsapp",
          templateId: "appointment_reminder_24h",
          status: "PENDING",
          sourceType: "appointment",
          sourceId: "appt-1",
          direction: "outbound",
        }),
      })
    );

    // sendTemplate נקראה
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "+972501234567",
        templateName: "appointment_reminder_24h",
      })
    );

    // 16.6: claim אטומי (updateMany) מסמן reminder24hSentAt לפני השליחה; אין שחרור בהצלחה
    expect(mockAppointmentUpdateMany).toHaveBeenCalledOnce();
    expect(mockAppointmentUpdateMany).toHaveBeenCalledWith({
      where: { id: "appt-1", reminder24hSentAt: null },
      data: { reminder24hSentAt: expect.any(Date) },
    });
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();

    // ספירות
    expect(result.sent).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it("2. תור עם reminder24hSentAt כבר מסומן — לא מעובד (idempotency)", async () => {
    // findMany מחזיר רשימה ריקה כי Prisma מסנן reminder24hSentAt: null
    // — זה ההתנהגות הנכונה: השאילתה עצמה מסננת את השדה
    mockFindMany.mockResolvedValue([]);

    const result = await sendReminders24h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(0);
  });

  it("3. תור 48h קדימה (מחוץ לחלון 23:50–24:10) — לא נשלח", async () => {
    // findMany מחזיר ריק כי 48h לא עומד בתנאי startTime בין windowStart ל-windowEnd
    mockFindMany.mockResolvedValue([]);

    const result = await sendReminders24h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
  });

  it("3b. בשעת שקט — תור נדלג (skipped++), לא נשלחת הודעה", async () => {
    mockIsQuietHour.mockReturnValue(true);
    const apt = makeAppointment({ status: "SCHEDULED", reminder24hSentAt: null });
    mockFindMany.mockResolvedValue([apt]);

    const result = await sendReminders24h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("3c. בשבת — תור נדלג, לא נשלחת הודעה", async () => {
    mockIsShabbat.mockReturnValue(true);
    const apt = makeAppointment({ status: "SCHEDULED", reminder24hSentAt: null });
    mockFindMany.mockResolvedValue([apt]);

    const result = await sendReminders24h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("3d. לקוח ללא טלפון — תור נדלג", async () => {
    const apt = makeAppointment({
      status: "SCHEDULED",
      reminder24hSentAt: null,
      client: { id: "client-1", firstName: "שרה", lastName: "לוי", phone: null },
    });
    mockFindMany.mockResolvedValue([apt]);

    const result = await sendReminders24h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });

  // ─── 14.6: חיווט לתבנית ───────────────────────────────────────────────────

  it("14.6-a. תבנית מאושרת — שליחה עם contentSid + contentVariables לפי variableMap (ללא undefined)", async () => {
    // DEFAULT_START = 10/12 09:00Z = חמישי 10/12, 11:00 שעון ישראל (§23: מועד ה-due = רביעי 09:00Z)
    mockFindMany.mockResolvedValue([
      makeAppointment({ startTime: DEFAULT_START }),
    ]);

    const result = await sendReminders24h();

    expect(result.sent).toBe(1);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBe("HX_TEST_24H");
    expect(arg.contentVariables).toEqual({
      "1": "שרה",
      "2": "פנים", // "טיפול פנים" → הקידומת "טיפול" הוסרה (הנוסח כבר כולל "לטיפול")
      "3": "חמישי 10/12",
      "4": "11:00",
      "5": TEST_CLINIC_ADDRESS,
    });
    expect(Object.values(arg.contentVariables).every((v) => typeof v === "string" && v !== "")).toBe(true);
    expect(arg.freeTextBody).toBeUndefined();
  });

  it("14.6-b. Message.content שומר מזהה תור בלבד (ללא שם/טלפון)", async () => {
    mockFindMany.mockResolvedValue([makeAppointment()]);

    await sendReminders24h();

    expect(mockMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ content: { appointmentId: "appt-1" } }),
      })
    );
  });

  it("14.6-c. שם לקוחה חסר — ערך {{1}} הוא 'לקוחה יקרה' ולא ערך ריק", async () => {
    mockFindMany.mockResolvedValue([
      makeAppointment({
        client: { id: "client-1", firstName: "  ", lastName: "לוי", phone: "+972501234567" },
      }),
    ]);

    await sendReminders24h();

    expect(mockSendTemplate.mock.calls[0][0].contentVariables["1"]).toBe("לקוחה יקרה");
  });

  it("14.6-d. תבנית לא מאושרת + מחוץ לחלון — Twilio לא נקרא, Message FAILED, ו-reminder24hSentAt לא מסומן", async () => {
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue(null); // אין הודעה נכנסת ב-24 שעות
    mockFindMany.mockResolvedValue([makeAppointment()]);

    const result = await sendReminders24h();

    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED", errorCode: "no_approved_template" }),
      })
    );
    // 16.6: claim ואז שחרור (FAILED לא נשאר מסומן)
    expect(mockAppointmentUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockAppointmentUpdateMany.mock.calls[1][0]).toEqual({
      where: { id: "appt-1", reminder24hSentAt: expect.any(Date) },
      data: { reminder24hSentAt: null },
    });
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("14.6-e. תבנית לא מאושרת + בתוך חלון 24 שעות — טקסט חופשי (ללא contentSid) ותזכורת מסומנת", async () => {
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue({ id: "inbound-1" }); // הלקוחה שלחה הודעה לאחרונה
    mockFindMany.mockResolvedValue([
      makeAppointment({ startTime: DEFAULT_START }),
    ]);

    const result = await sendReminders24h();

    expect(mockSendTemplate).toHaveBeenCalledOnce();
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBeUndefined();
    expect(typeof arg.freeTextBody).toBe("string");
    expect(arg.freeTextBody).toContain(TEST_CLINIC_ADDRESS);
    expect(arg.freeTextBody).toContain("לטיפול פנים");
    expect(arg.freeTextBody).not.toMatch(/\{\{|undefined|null/);
    expect(mockAppointmentUpdateMany).toHaveBeenCalledOnce();
    expect(result.sent).toBe(1);
  });

  it("14.6-f. CLINIC_ADDRESS חסר — לא נשלחת הודעה, Message FAILED עם missing_clinic_address, ולא מסומן", async () => {
    delete process.env.CLINIC_ADDRESS;
    mockFindMany.mockResolvedValue([makeAppointment()]);

    const result = await sendReminders24h();

    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errorCode: "missing_clinic_address",
        }),
      })
    );
    // 16.6: claim ואז שחרור — לא נשאר מסומן
    expect(mockAppointmentUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockAppointmentUpdateMany.mock.calls[1][0]).toEqual({
      where: { id: "appt-1", reminder24hSentAt: expect.any(Date) },
      data: { reminder24hSentAt: null },
    });
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("14.6-g. שגיאת שליחה (Twilio נכשל) — הפונקציה לא זורקת, והתזכורת לא מסומנת", async () => {
    mockSendTemplate.mockRejectedValue(Object.assign(new Error("boom +972501234567"), { code: 21211 }));
    mockFindMany.mockResolvedValue([makeAppointment()]);

    const result = await sendReminders24h();

    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
    // 16.6: claim ואז שחרור לאחר כשל שליחה
    expect(mockAppointmentUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockAppointmentUpdateMany.mock.calls[1][0]).toEqual({
      where: { id: "appt-1", reminder24hSentAt: expect.any(Date) },
      data: { reminder24hSentAt: null },
    });
  });

  it("חלון שאילתה — findMany נקרא עם תנאי reminder24hSentAt: null ו-status in [SCHEDULED, CONFIRMED]", async () => {
    mockFindMany.mockResolvedValue([]);

    await sendReminders24h();

    expect(mockFindMany).toHaveBeenCalledOnce();
    const callArgs = mockFindMany.mock.calls[0][0] as {
      where: {
        reminder24hSentAt: null;
        status: { in: string[] };
        startTime: { gte: Date; lte: Date };
      };
    };
    expect(callArgs.where.reminder24hSentAt).toBeNull();
    expect(callArgs.where.status.in).toContain("SCHEDULED");
    expect(callArgs.where.status.in).toContain("CONFIRMED");
    // §23 (23.4): שאילתה רחבה — startTime ∈ [now+2ש' (MIN_LEAD), now+24ש'+48ש' (תקרת ההקדמה)]. הסינון המדויק ב-JS.
    const now = Date.now();
    const windowStart = callArgs.where.startTime.gte.getTime();
    const windowEnd = callArgs.where.startTime.lte.getTime();
    expect(Math.abs(windowStart - (now + 2 * 60 * 60 * 1000))).toBeLessThan(1000);
    expect(Math.abs(windowEnd - (now + (24 + 48) * 60 * 60 * 1000))).toBeLessThan(1000);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// sendReminders3h
// ════════════════════════════════════════════════════════════════════════════════

describe("sendReminders3h", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // §23 (23.4): now = מועד ה-due של התור (הסינון לפי מועד ב-JS)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueFor("3h"));
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockMessageCreate.mockResolvedValue({ ...FAKE_MESSAGE, templateId: "appointment_reminder_3h" });
    mockAppointmentUpdate.mockResolvedValue({});
    mockAppointmentUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_3H_123" });
    // 14.6: מצב אמיתי + תבנית 3h מאושרת כברירת מחדל
    process.env.WHATSAPP_MODE = "real";
    process.env.CLINIC_ADDRESS = TEST_CLINIC_ADDRESS;
    mockTemplateFindUnique.mockResolvedValue(
      approvedTemplate("appointment_reminder_3h", "HX_TEST_3H")
    );
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.WHATSAPP_MODE;
    delete process.env.CLINIC_ADDRESS;
  });

  it("14.6-3h-a. תבנית 3h מאושרת — contentVariables עם 4 משתנים לפי variableMap (ללא תאריך)", async () => {
    mockFindMany.mockResolvedValue([
      makeAppointment({ status: "SCHEDULED", reminder3hSentAt: null, startTime: DEFAULT_START }),
    ]);

    const result = await sendReminders3h();

    expect(result.sent).toBe(1);
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBe("HX_TEST_3H");
    expect(arg.contentVariables).toEqual({
      "1": "שרה",
      "2": "פנים",
      "3": "11:00", // DEFAULT_START = 11:00 שעון ישראל (§23)
      "4": TEST_CLINIC_ADDRESS,
    });
  });

  it("14.6-3h-b. שליחה FAILED (מחוץ לחלון, לא מאושרת) — reminder3hSentAt לא מסומן", async () => {
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_3h",
      approvalStatus: "PENDING",
      contentSid: "HX_TEST_3H",
    });
    mockFindMany.mockResolvedValue([makeAppointment({ reminder3hSentAt: null })]);

    const result = await sendReminders3h();

    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();
    // 16.6: claim ואז שחרור — לא נשאר מסומן
    expect(mockAppointmentUpdateMany.mock.calls[1][0]).toEqual({
      where: { id: "appt-1", reminder3hSentAt: expect.any(Date) },
      data: { reminder3hSentAt: null },
    });
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("14.6-3h-c. CLINIC_ADDRESS חסר — FAILED missing_clinic_address ולא נשלח", async () => {
    delete process.env.CLINIC_ADDRESS;
    mockFindMany.mockResolvedValue([makeAppointment({ reminder3hSentAt: null })]);

    const result = await sendReminders3h();

    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED", errorCode: "missing_clinic_address" }),
      })
    );
    expect(result.sent).toBe(0);
  });

  it("4. תור 3h קדימה עם reminder3hSentAt=null — יוצר Message ומסמן reminder3hSentAt", async () => {
    const apt = makeAppointment({ status: "SCHEDULED", reminder3hSentAt: null });
    mockFindMany.mockResolvedValue([apt]);

    const result = await sendReminders3h();

    // Message נוצרה
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          templateId: "appointment_reminder_3h",
          status: "PENDING",
          sourceType: "appointment",
          sourceId: "appt-1",
        }),
      })
    );

    // sendTemplate נקראה
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "+972501234567",
        templateName: "appointment_reminder_3h",
      })
    );

    // 16.6: claim אטומי (updateMany) מסמן reminder3hSentAt לפני השליחה; אין שחרור בהצלחה
    expect(mockAppointmentUpdateMany).toHaveBeenCalledOnce();
    expect(mockAppointmentUpdateMany).toHaveBeenCalledWith({
      where: { id: "appt-1", reminder3hSentAt: null },
      data: { reminder3hSentAt: expect.any(Date) },
    });
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();

    expect(result.sent).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it("5. תור עם reminder3hSentAt כבר מסומן — לא מעובד (idempotency)", async () => {
    // findMany מחזיר ריק כי Prisma מסנן reminder3hSentAt: null
    mockFindMany.mockResolvedValue([]);

    const result = await sendReminders3h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
  });

  it("5b. חלון שאילתה — findMany נקרא עם תנאי reminder3hSentAt: null וחלון 2:50–3:10", async () => {
    mockFindMany.mockResolvedValue([]);

    await sendReminders3h();

    expect(mockFindMany).toHaveBeenCalledOnce();
    const callArgs = mockFindMany.mock.calls[0][0] as {
      where: {
        reminder3hSentAt: null;
        status: { in: string[] };
        startTime: { gte: Date; lte: Date };
      };
    };
    expect(callArgs.where.reminder3hSentAt).toBeNull();
    expect(callArgs.where.status.in).toContain("SCHEDULED");
    expect(callArgs.where.status.in).toContain("CONFIRMED");
    // §23 (23.4): שאילתה רחבה — startTime ∈ [now+2ש' (MIN_LEAD), now+3ש'+24ש' (יום קלנדרי אחד)]. הסינון המדויק ב-JS.
    const now = Date.now();
    const windowStart = callArgs.where.startTime.gte.getTime();
    const windowEnd = callArgs.where.startTime.lte.getTime();
    expect(Math.abs(windowStart - (now + 2 * 60 * 60 * 1000))).toBeLessThan(1000);
    expect(Math.abs(windowEnd - (now + (3 + 24) * 60 * 60 * 1000))).toBeLessThan(1000);
  });

  it("5c. בשבת — תור נדלג (skipped++), לא נשלחת הודעה", async () => {
    mockIsShabbat.mockReturnValue(true);
    const apt = makeAppointment({ status: "CONFIRMED", reminder3hSentAt: null });
    mockFindMany.mockResolvedValue([apt]);

    const result = await sendReminders3h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(result.skipped).toBe(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// GET /api/cron/run — cron handler
// ════════════════════════════════════════════════════════════════════════════════

describe("GET /api/cron/run", () => {
  const CRON_SECRET = "test-cron-secret-xyz";

  // מוקים ל-reminders — מוגדרים כאן ברמת ה-describe
  const mockSendReminders24h = vi.fn().mockResolvedValue({ sent: 2, skipped: 0 });
  const mockSendReminders3h = vi.fn().mockResolvedValue({ sent: 1, skipped: 1 });

  // מוק לרמת ה-describe — לא ניתן להשתמש ב-vi.mock בתוך describe, אז נשתמש ב-vi.doMock
  // הפתרון: test helper שמוק את המודול מחדש עם vi.mock ב-top level
  // ונשתמש ב-dynamic import בתוך כל בדיקה

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = CRON_SECRET;
  });

  it("6. GET ללא Authorization header — מחזיר 401", async () => {
    // ייבוא דינמי אחרי הגדרת CRON_SECRET
    const { GET } = await import("@/app/api/cron/run/route");

    // בניית בקשה ללא header
    const { NextRequest } = await import("next/server");
    const req = new NextRequest("http://localhost/api/cron/run", {
      headers: {},
    });

    const res = await GET(req as Parameters<typeof GET>[0]);
    expect(res.status).toBe(401);

    const body = await res.json();
    expect(body).toHaveProperty("error");
  });

  it("6b. GET עם Authorization header שגוי — מחזיר 401", async () => {
    const { GET } = await import("@/app/api/cron/run/route");
    const { NextRequest } = await import("next/server");

    const req = new NextRequest("http://localhost/api/cron/run", {
      headers: { authorization: "Bearer wrong-secret" },
    });

    const res = await GET(req as Parameters<typeof GET>[0]);
    expect(res.status).toBe(401);
  });

  it("7. GET עם Authorization: Bearer <CRON_SECRET> נכון — מחזיר 200 עם { ok: true, results }", async () => {
    // findMany מחזיר ריק לשתי הפונקציות (הן מממשות את הלוגיקה עצמן)
    mockFindMany.mockResolvedValue([]);

    const { GET } = await import("@/app/api/cron/run/route");
    const { NextRequest } = await import("next/server");

    const req = new NextRequest("http://localhost/api/cron/run", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });

    const res = await GET(req as Parameters<typeof GET>[0]);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toHaveProperty("ok", true);
    expect(body).toHaveProperty("results");
    expect(body.results).toHaveProperty("reminders24h");
    expect(body.results).toHaveProperty("reminders3h");
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// 16.6 — חסינות כפילות: claim אטומי לפני שליחה + שחרור על כשל (מוקים בלבד)
// ════════════════════════════════════════════════════════════════════════════════

describe("16.6 — claim אטומי בתזכורת 24h (ללא כפילות)", () => {
  /** ערך השדה reminder24hSentAt בשורת התור — מדמה את ה-DB. */
  let stamp: Date | null;

  /**
   * מדמה את ה-DB: updateMany עם תנאי מבצע את הבדיקה והכתיבה כפעולה אחת.
   * ריצה שקראה את התור לפני שנתפס (findMany) תקבל count=0 כאן.
   */
  function installAtomicStore() {
    mockAppointmentUpdateMany.mockImplementation(
      async ({ where, data }: { where: { id: string; reminder24hSentAt: Date | null }; data: { reminder24hSentAt: Date | null } }) => {
        if (where.id !== "appt-1") return { count: 0 };
        const expected = where.reminder24hSentAt;
        const matches =
          expected === null
            ? stamp === null
            : stamp !== null && stamp.getTime() === expected.getTime();
        if (!matches) return { count: 0 };
        stamp = data.reminder24hSentAt;
        return { count: 1 };
      },
    );
    // findMany מדמה את השאילתה: התור מופיע רק כל עוד החותמת ריקה
    mockFindMany.mockImplementation(async () => (stamp === null ? [makeAppointment()] : []));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    // §23 (23.4): now = מועד ה-due של התור (הסינון לפי מועד ב-JS)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueFor("24h"));
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockMessageCreate.mockResolvedValue(FAKE_MESSAGE);
    mockAppointmentUpdate.mockResolvedValue({});
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_TEST_123" });
    process.env.WHATSAPP_MODE = "real";
    process.env.CLINIC_ADDRESS = TEST_CLINIC_ADDRESS;
    mockTemplateFindUnique.mockResolvedValue(
      approvedTemplate("appointment_reminder_24h", "HX_TEST_24H")
    );
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    stamp = null;
    installAtomicStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.WHATSAPP_MODE;
    delete process.env.CLINIC_ADDRESS;
  });

  it("ריצות עוקבות (sequential) — ריצה שנייה אחרי הצלחה לא שולחת", async () => {
    const first = await sendReminders24h();
    const second = await sendReminders24h();

    expect(first.sent).toBe(1);
    expect(second.sent).toBe(0);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(stamp).toBeInstanceOf(Date);
  });

  it("ריצות מקבילות (Promise.all) על אותו תור — שליחה אחת בלבד", async () => {
    // שתי הריצות קוראות את התור לפני שאחת מהן תפסה אותו (מירוץ קלאסי)
    const [a, b] = await Promise.all([sendReminders24h(), sendReminders24h()]);

    expect(a.sent + b.sent).toBe(1);
    expect(a.skipped + b.skipped).toBe(1);
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledOnce();
  });

  it("claim שנכשל (count=0) — לא נוצרת Message ולא נקראת השליחה, ואין שחרור", async () => {
    mockFindMany.mockResolvedValue([makeAppointment()]);
    mockAppointmentUpdateMany.mockReset();
    mockAppointmentUpdateMany.mockResolvedValue({ count: 0 });

    const result = await sendReminders24h();

    expect(mockAppointmentUpdateMany).toHaveBeenCalledOnce();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
  });

  it("כשל שליחה (ok:false/שגיאה) — שחרור החותמת, והריצה הבאה בחלון שולחת שוב", async () => {
    mockSendTemplate.mockRejectedValueOnce(new Error("boom"));

    const first = await sendReminders24h();
    expect(first).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(stamp).toBeNull();

    const second = await sendReminders24h();
    expect(second.sent).toBe(1);
    expect(mockSendTemplate).toHaveBeenCalledTimes(2);
    expect(stamp).toBeInstanceOf(Date);
  });

  it("חריגה לפני השליחה — שחרור החותמת ואז הזרקת השגיאה (לא נשארת תפוסה)", async () => {
    mockMessageCreate.mockRejectedValueOnce(new Error("db down"));

    await expect(sendReminders24h()).rejects.toThrow("db down");
    expect(stamp).toBeNull();
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  it("ריצות עוקבות כל 5 דקות (3 קריאות, fake timers) — הודעה אחת, החותמת נשארת", async () => {
    vi.setSystemTime(dueFor("24h"));

    const runs = [];
    for (let i = 0; i < 3; i++) {
      runs.push(await sendReminders24h());
      vi.setSystemTime(new Date(Date.now() + 5 * 60 * 1000));
    }

    expect(runs.map((r) => r.sent)).toEqual([1, 0, 0]);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    // הריצה הראשונה נתפסה ב-now = מועד ה-due (רביעי 09:00Z)
    expect(stamp?.toISOString()).toBe(dueFor("24h").toISOString());
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// 17.6 — חלון ±30 דקות + catch-up: עזר טהור
// ════════════════════════════════════════════════════════════════════════════════

describe("17.6 — עזר חלון התזכורת (טהור)", () => {
  const H = 60 * 60 * 1000;
  const M = 60 * 1000;
  const NOW = new Date("2026-11-25T08:00:00Z");
  const after = (ms: number) => new Date(NOW.getTime() + ms);

  it("24h: גבולות הכלה — 24h30m כלול, 24h30m+1ms לא, 12h כלול, 12h-1ms לא, 24h כלול", () => {
    expect(getReminderEligibility("24h", after(24 * H + 30 * M), NOW)).toBe(true);
    expect(getReminderEligibility("24h", after(24 * H + 30 * M + 1), NOW)).toBe(false);
    expect(getReminderEligibility("24h", after(12 * H), NOW)).toBe(true);
    expect(getReminderEligibility("24h", after(12 * H - 1), NOW)).toBe(false);
    expect(getReminderEligibility("24h", after(24 * H), NOW)).toBe(true);
  });

  it("3h: 3h30m כלול, 3h30m+1ms לא, 1h כלול, 59m לא", () => {
    expect(getReminderEligibility("3h", after(3 * H + 30 * M), NOW)).toBe(true);
    expect(getReminderEligibility("3h", after(3 * H + 30 * M + 1), NOW)).toBe(false);
    expect(getReminderEligibility("3h", after(1 * H), NOW)).toBe(true);
    expect(getReminderEligibility("3h", after(59 * M), NOW)).toBe(false);
  });

  it("חלון ±30 דקות: T-24h25m בתוך החלון; T-24h35m מחוץ לו (ולא נשלח מאוחר יותר לעולם מה-cutoff)", () => {
    expect(getReminderEligibility("24h", after(24 * H + 25 * M), NOW)).toBe(true);
    expect(getReminderEligibility("24h", after(24 * H + 35 * M), NOW)).toBe(false);
    expect(getReminderEligibility("24h", after(11 * H + 59 * M), NOW)).toBe(false);
  });

  it("getReminderWindow: 24h = [now+12h, now+24h30m], 3h = [now+1h, now+3h30m]", () => {
    expect(getReminderWindow("24h", NOW)).toEqual({
      from: after(12 * H),
      to: after(24 * H + 30 * M),
    });
    expect(getReminderWindow("3h", NOW)).toEqual({
      from: after(1 * H),
      to: after(3 * H + 30 * M),
    });
  });
});

describe("17.6 — תור שנקבע מאוחר (isBookedTooLateForReminder)", () => {
  const H = 60 * 60 * 1000;
  const M = 60 * 1000;
  const start = new Date("2026-11-25T08:00:00Z");
  const before = (ms: number) => new Date(start.getTime() - ms);

  it("24h: נקבע 20 שעות לפני התור → מוגבל (לא מקבל catch-up)", () => {
    expect(isBookedTooLateForReminder("24h", start, before(20 * H))).toBe(true);
  });

  it("24h: נקבע 25 שעות לפני התור (לפני הנומינלי) → מותר", () => {
    expect(isBookedTooLateForReminder("24h", start, before(25 * H))).toBe(false);
  });

  it("24h: גבול עליון (startTime−24h+30m) כלול; +1ms → מוגבל", () => {
    const upper = new Date(start.getTime() - 24 * H + 30 * M);
    expect(isBookedTooLateForReminder("24h", start, upper)).toBe(false);
    expect(isBookedTooLateForReminder("24h", start, new Date(upper.getTime() + 1))).toBe(true);
  });

  it("3h: נקבע שעתיים לפני התור → מוגבל; נקבע 3h10m לפני → מותר", () => {
    expect(isBookedTooLateForReminder("3h", start, before(2 * H))).toBe(true);
    expect(isBookedTooLateForReminder("3h", start, before(3 * H + 10 * M))).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// 17.6 — תרחישים: catch-up בשעות שקט, תור קרוב/מאוחר, ביטול (DB מדומה לפי where)
// ════════════════════════════════════════════════════════════════════════════════

describe("17.6 — תרחישי חלון ו-catch-up (שעון מדומה, שעות שקט אמיתיות)", () => {
  type Apt = ReturnType<typeof makeAppointment>;
  let actualQuiet: typeof import("@/lib/whatsapp/quiet-hours");

  /**
   * DB מדומה: מסנן לפי where שנשלח ל-findMany (חלון startTime, status, חותמת null).
   * כך בדיקות החלון מייצגות את ההתנהגות האמיתית של השאילתה.
   */
  function simulateDb(apts: Apt[]) {
    mockFindMany.mockImplementation(
      async (args: {
        where: {
          startTime: { gte: Date; lte: Date };
          status: { in: string[] };
          reminder24hSentAt?: null;
          reminder3hSentAt?: null;
        };
      }) => {
        const w = args.where;
        return apts.filter((a) => {
          const t = a.startTime.getTime();
          if (t < w.startTime.gte.getTime() || t > w.startTime.lte.getTime()) return false;
          if (!w.status.in.includes(a.status)) return false;
          if ("reminder24hSentAt" in w && a.reminder24hSentAt !== null) return false;
          if ("reminder3hSentAt" in w && a.reminder3hSentAt !== null) return false;
          return true;
        });
      },
    );
  }

  beforeAll(async () => {
    actualQuiet = await vi.importActual<typeof import("@/lib/whatsapp/quiet-hours")>(
      "@/lib/whatsapp/quiet-hours",
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    // שעות שקט/שבת אמיתיות (שעון ישראל), כדי שהתרחישים ישקפו את הכללים בפועל
    mockIsQuietHour.mockImplementation((d: Date) => actualQuiet.isQuietHour(d));
    mockIsShabbat.mockImplementation((d: Date) => actualQuiet.isShabbat(d));
    mockMessageCreate.mockResolvedValue(FAKE_MESSAGE);
    mockAppointmentUpdate.mockResolvedValue({});
    mockAppointmentUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_TEST_123" });
    process.env.WHATSAPP_MODE = "real";
    process.env.CLINIC_ADDRESS = TEST_CLINIC_ADDRESS;
    mockTemplateFindUnique.mockImplementation(async ({ where }: { where: { name: string } }) =>
      approvedTemplate(where.name, `HX_${where.name}`),
    );
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.WHATSAPP_MODE;
    delete process.env.CLINIC_ADDRESS;
  });

  it("הקדמה (§23): תזכורת 24h לתור רביעי 06:00 (אידיאלי שלישי 06:00 שקט) — לא נשלחת בשעות השקט ולא לפני 20:55, נשלחת ב-20:56 של שני", async () => {
    // תור רביעי 25/11 06:00 שעון ישראל (04:00Z). האידיאלי (24h לפני) = שלישי 24/11 06:00 — שעת שקט.
    // §23 (שונה מ-§17 שדחה ל-08:00): מועד השליחה = סוף החלון המותר הקודם = שני 23/11 21:00 (due מ-20:55).
    simulateDb([makeAppointment({ startTime: new Date("2026-11-25T04:00:00Z") })]);

    // שלישי 06:00 שעון ישראל — שעות שקט: נדלג, בלי claim ובלי שליחה
    vi.setSystemTime(new Date("2026-11-24T04:00:00Z"));
    const quietRun = await sendReminders24h();
    expect(quietRun).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(mockAppointmentUpdateMany).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();

    // שני 20:30 שעון ישראל — לפני מועד ההקדמה (20:55): עדיין לא
    vi.setSystemTime(new Date("2026-11-23T18:30:00Z"));
    expect((await sendReminders24h()).sent).toBe(0);
    expect(mockSendTemplate).not.toHaveBeenCalled();

    // שני 20:56 שעון ישראל — בתוך החלון המותר האחרון (לפני 21:00): נשלחת
    vi.setSystemTime(new Date("2026-11-23T18:56:00Z"));
    const allowedRun = await sendReminders24h();
    expect(allowedRun.sent).toBe(1);
    expect(mockAppointmentUpdateMany).toHaveBeenCalledOnce();
    expect(mockAppointmentUpdateMany.mock.calls[0][0].data.reminder24hSentAt).toBeInstanceOf(Date);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
  });

  it("3h: cron נפל 40 דקות אחרי הנומינלי — הריצה הבאה (שעתיים ו-20 דקות לפני) שולחת", async () => {
    // תור 25/11 12:00 שעון ישראל (10:00Z). נומינלי 3h = 09:00 שעון ישראל. הריצה נפלה; הבאה ב-09:40 שעון ישראל
    simulateDb([makeAppointment({ startTime: new Date("2026-11-25T10:00:00Z") })]);
    vi.setSystemTime(new Date("2026-11-25T07:40:00Z"));

    const result = await sendReminders3h();

    expect(result.sent).toBe(1);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
  });

  it("§23 (שונה מ-§17 ±30 דקות): לא נשלחת לפני המועד — T-24h25m לא נשלחת, T-24h+5m נשלחת", async () => {
    simulateDb([makeAppointment({ startTime: DEFAULT_START })]);
    // האידיאלי = T-24h (רביעי 11:00 ישראל). אין שליחה "מוקדם ב-30 דקות" (ביטול ה-slack של §17).
    vi.setSystemTime(new Date(DEFAULT_START.getTime() - (24 * 60 + 25) * 60 * 1000));
    expect((await sendReminders24h()).sent).toBe(0);

    vi.setSystemTime(new Date(DEFAULT_START.getTime() - (24 * 60 - 5) * 60 * 1000));
    expect((await sendReminders24h()).sent).toBe(1);
  });

  it("תור ביום ראשון 10:00 (שעון ישראל): 24h לא נשלחת ב-08:00 (no_slot — תקרת 48ש' חסמה; נספרת skipped), 3h כן נשלחת באותה ריצה", async () => {
    // ראשון 29/11 10:00 שעון ישראל = 08:00Z. ריצה ב-08:00 שעון ישראל = 06:00Z
    // §23 (שונה ב-23.4): התור נמצא בטווח השאילתה הרחב ונספר skipped (לא due). הקודם לא נספר כלל (מחוץ לחלון).
    const apt = makeAppointment({ startTime: new Date("2026-11-29T08:00:00Z") });
    simulateDb([apt]);
    vi.setSystemTime(new Date("2026-11-29T06:00:00Z"));

    const r24 = await sendReminders24h();
    expect(r24).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(mockSendTemplate).not.toHaveBeenCalled();

    const r3 = await sendReminders3h();
    expect(r3.sent).toBe(1);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
  });

  it("תור ב-08:30 (שעון ישראל, ראשון): 3h לא נשלחת ב-08:00 (cutoff של שעה חלף)", async () => {
    // ראשון 29/11 08:30 שעון ישראל = 06:30Z. ריצה ב-08:00 שעון ישראל: נותרו 30 דקות בלבד
    simulateDb([makeAppointment({ startTime: new Date("2026-11-29T06:30:00Z") })]);
    vi.setSystemTime(new Date("2026-11-29T06:00:00Z"));

    const result = await sendReminders3h();

    // §23 (23.4): התור פחות משעתיים מהריצה → מחוץ לטווח השאילתה הרחב (MIN_LEAD), לכן לא נספר בכלל (skipped 0)
    expect(result).toEqual({ sent: 0, skipped: 0, mocked: 0, canceled: 0 });
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("תור שנקבע 20 שעות לפני התור — לא מקבל 24h מיד (createdAt מאוחר מהגבול העליון)", async () => {
    const start = new Date("2026-11-25T08:00:00Z");
    simulateDb([
      makeAppointment({
        startTime: start,
        createdAt: new Date(start.getTime() - 20 * 60 * 60 * 1000),
      }),
    ]);
    // שלישי 10:00 שעון ישראל = 24 שעות לפני התור (בתוך החלון, מותר לשלוח מבחינת שעות)
    vi.setSystemTime(new Date("2026-11-24T08:00:00Z"));

    const result = await sendReminders24h();

    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockAppointmentUpdateMany).not.toHaveBeenCalled();
  });

  it("תור מבוטל (CANCELLED) בחלון — לא נשלח ולא נתפס", async () => {
    simulateDb([makeAppointment({ status: "CANCELLED", startTime: new Date("2026-11-25T08:00:00Z") })]);
    vi.setSystemTime(new Date("2026-11-24T08:00:00Z"));

    const result = await sendReminders24h();

    expect(result).toEqual({ sent: 0, skipped: 0, mocked: 0, canceled: 0 });
    expect(mockAppointmentUpdateMany).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// 17.7 — תקרת 3 כשלונות לתזכורות (נבדקת לפני ה-claim)
// ════════════════════════════════════════════════════════════════════════════════

/** שורת Message מדומה לבדיקות התקרה (שדות שנבדקים ב-where בלבד). */
type CapRow = Record<string, unknown> & {
  id: string;
  status: string;
  errorCode: string | null;
  sourceType: string | null;
  sourceId: string | null;
  templateId: string | null;
};

/** בודק תנאי שדה בודד: ערך מדויק, null, {in}, {notIn}. */
function matchesCapField(row: CapRow, field: string, cond: unknown): boolean {
  const val = row[field];
  if (cond === null) return val === null;
  if (typeof cond === "object" && cond !== null) {
    const c = cond as { in?: unknown[]; notIn?: unknown[] };
    if (c.in) return c.in.includes(val);
    if (c.notIn) return !c.notIn.includes(val);
  }
  return val === cond;
}

/** בודק where של Prisma (שדות + OR) על שורה מדומה. */
function matchesCapWhere(row: CapRow, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") {
      return (cond as Record<string, unknown>[]).some((sub) =>
        Object.entries(sub).every(([f, c]) => matchesCapField(row, f, c))
      );
    }
    return matchesCapField(row, key, cond);
  });
}

describe("17.7 — תקרת 3 כשלונות לתזכורות (לפני ה-claim)", () => {
  const APT_24H_NOW = new Date("2026-11-24T08:00:00Z");
  const APT_START = new Date("2026-11-25T08:00:00Z");
  const APT_3H_NOW = new Date("2026-11-25T05:00:00Z");

  let rows: CapRow[];
  let seq: number;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  /** מזריע n שורות FAILED לתור ולתבנית (errorCode ברירת מחדל: send_error — נספרת בתקרה). */
  function seedFailed(sourceId: string, templateId: string, n: number, errorCode: string | null = "send_error") {
    for (let i = 0; i < n; i++) {
      rows.push({
        id: `seed-${++seq}`,
        status: "FAILED",
        errorCode,
        sourceType: "appointment",
        sourceId,
        templateId,
      });
    }
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(APT_24H_NOW);
    rows = [];
    seq = 0;
    process.env.WHATSAPP_MODE = "real";
    process.env.CLINIC_ADDRESS = TEST_CLINIC_ADDRESS;
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockTemplateFindUnique.mockResolvedValue(approvedTemplate("appointment_reminder", "HX_TEST"));
    mockMessageFindFirst.mockResolvedValue(null);
    mockAppointmentUpdate.mockResolvedValue({});
    mockAppointmentUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockRejectedValue(new Error("שגיאה בדיקה"));
    // מסד מדומה מינימלי: create מוסיף שורה, updateMany מעדכן לפי where, count סופר לפי where
    mockMessageCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `m-${++seq}`, errorCode: null, errorMessage: null, ...data } as unknown as CapRow;
      rows.push(row);
      return row;
    });
    mockMessageUpdateMany.mockImplementation(
      async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const matched = rows.filter((r) => matchesCapWhere(r, where));
        matched.forEach((r) => Object.assign(r, data));
        return { count: matched.length };
      }
    );
    mockMessageCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      rows.filter((r) => matchesCapWhere(r, where)).length
    );
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    warnSpy.mockRestore();
    delete process.env.WHATSAPP_MODE;
    delete process.env.CLINIC_ADDRESS;
  });

  it("3 כשלונות לתור (24h) → אין claim, אין Message חדש, אין שליחה; דילוג", async () => {
    seedFailed("apt-1", "appointment_reminder_24h", 3);
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    const result = await sendReminders24h();

    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(mockAppointmentUpdateMany).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(rows).toHaveLength(3);
  });

  it("2 כשלונות לתור → עדיין מנסה (claim ושליחה)", async () => {
    seedFailed("apt-1", "appointment_reminder_24h", 2);
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    const result = await sendReminders24h();

    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 }); // השליחה נכשלה (mock)
    expect(mockAppointmentUpdateMany).toHaveBeenCalled();
    expect(mockSendTemplate).toHaveBeenCalledTimes(1);
  });

  it("10 ריצות עם כשל קבוע → בדיוק 3 שורות FAILED ו-3 ניסיונות שליחה", async () => {
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    for (let i = 0; i < 10; i++) {
      await sendReminders24h();
    }

    expect(rows.filter((r) => r.status === "FAILED" && r.sourceId === "apt-1")).toHaveLength(3);
    expect(mockSendTemplate).toHaveBeenCalledTimes(3);
  });

  it("כתובת מרפאה חסרה: 10 ריצות → בדיוק 3 שורות FAILED (missing_clinic_address), ללא שליחה", async () => {
    delete process.env.CLINIC_ADDRESS;
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    for (let i = 0; i < 10; i++) {
      await sendReminders24h();
    }

    const failed = rows.filter((r) => r.status === "FAILED" && r.sourceId === "apt-1");
    expect(failed).toHaveLength(3);
    expect(failed.every((r) => r.errorCode === "missing_clinic_address")).toBe(true);
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  it("התקרה נספרת לפי תבנית: 3 כשלונות 24h לא חוסמים תזכורת 3h לאותו תור", async () => {
    seedFailed("apt-1", "appointment_reminder_24h", 3);
    vi.setSystemTime(APT_3H_NOW);
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    await sendReminders3h();

    expect(mockSendTemplate).toHaveBeenCalledTimes(1);
  });

  it("הצלחה אחרי 2 כשלונות: נשלחת, ונשארות 2 שורות FAILED בלבד", async () => {
    const err = new Error("שגיאה בדיקה");
    mockSendTemplate
      .mockRejectedValueOnce(err)
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce({ externalId: "MOCK_OK_1" });
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    const results: Array<{ sent: number; skipped: number }> = [];
    for (let i = 0; i < 3; i++) {
      results.push(await sendReminders24h());
    }

    expect(results.map((r) => r.sent)).toEqual([0, 0, 1]);
    expect(rows.filter((r) => r.status === "FAILED" && r.sourceId === "apt-1")).toHaveLength(2);
  });

  it("לוג מצטבר אחד לריצה: 2 תורים שנחסמו → שורת אזהרה אחת עם הספירה", async () => {
    seedFailed("apt-1", "appointment_reminder_24h", 3);
    seedFailed("apt-2", "appointment_reminder_24h", 3);
    mockFindMany.mockResolvedValue([
      makeAppointment({ id: "apt-1", startTime: APT_START }),
      makeAppointment({ id: "apt-2", startTime: APT_START }),
    ]);

    const result = await sendReminders24h();

    expect(result).toEqual({ sent: 0, skipped: 2, mocked: 0, canceled: 0 });
    const capLogs = warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes("דולגו"));
    expect(capLogs).toHaveLength(1);
    expect(String(capLogs[0][0])).toContain("2 הודעות דולגו");
  });

  it("אין לוג תקרה כשאף תור לא נחסם", async () => {
    mockFindMany.mockResolvedValue([makeAppointment({ id: "apt-1", startTime: APT_START })]);

    await sendReminders24h();

    expect(warnSpy.mock.calls.filter((c: unknown[]) => String(c[0]).includes("דולגו"))).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// 17.8 — מצב mock (D5): בלי claim/חותמת/תקרה; שורת MOCK אחת לתור/תבנית
// ════════════════════════════════════════════════════════════════════════════════

describe("17.8 — תזכורות במצב mock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // §23 (23.4): now = מועד ה-due של התור (ברירת המחדל 24ש'; תורי 3ש' קובעים שעון משלהם)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(dueFor("24h"));
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockMessageCreate.mockResolvedValue(FAKE_MESSAGE);
    mockAppointmentUpdate.mockResolvedValue({});
    mockAppointmentUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockResolvedValue({ externalId: "MOCK_TEST_123" });
    vi.stubEnv("WHATSAPP_MODE", "mock");
    vi.stubEnv("CLINIC_ADDRESS", TEST_CLINIC_ADDRESS);
    mockTemplateFindUnique.mockResolvedValue(
      approvedTemplate("appointment_reminder_24h", "HX_TEST_24H")
    );
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    mockMessageCount.mockResolvedValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("mock: תור בחלון → שורת MOCK אחת (create + שליחה ביומן), בלי claim ובלי חותמת", async () => {
    mockFindMany.mockResolvedValue([makeAppointment()]);

    const result = await sendReminders24h();

    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockAppointmentUpdateMany).not.toHaveBeenCalled();
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 0, mocked: 1, canceled: 0 });
  });

  it("mock: ריצה שנייה — כבר קיימת שורה לתור/תבנית → דילוג, בלי שורה נוספת", async () => {
    mockFindMany.mockResolvedValue([makeAppointment()]);
    mockMessageFindFirst.mockResolvedValue({ id: "msg-existing" });

    const result = await sendReminders24h();

    expect(mockMessageFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sourceType: "appointment",
          sourceId: "appt-1",
          templateId: "appointment_reminder_24h",
          status: { notIn: ["CANCELED", "RESTORED"] }, // 21.4
        },
      })
    );
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
  });

  it("mock: 10 ריצות על אותו תור (שורה נשמרת אחרי הראשונה) → שורת MOCK אחת בלבד", async () => {
    mockFindMany.mockResolvedValue([makeAppointment()]);
    let rows = 0;
    mockMessageFindFirst.mockImplementation(async () => (rows > 0 ? { id: "msg-1" } : null));
    mockMessageCreate.mockImplementation(async () => {
      rows++;
      return FAKE_MESSAGE;
    });

    for (let i = 0; i < 10; i++) {
      await sendReminders24h();
    }

    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
    expect(mockAppointmentUpdateMany).not.toHaveBeenCalled();
  });

  it("mock: אין שורות FAILED ואין קריאה ל-hasReachedFailedCap (message.count)", async () => {
    mockFindMany.mockResolvedValue([makeAppointment()]);

    await sendReminders24h();

    expect(mockMessageCount).not.toHaveBeenCalled();
    const failedCreates = mockMessageCreate.mock.calls.filter(
      ([arg]) => arg?.data?.status === "FAILED"
    );
    expect(failedCreates).toHaveLength(0);
  });

  it("mock: כתובת מרפאה חסרה → בלי create ובלי FAILED (דילוג בלבד)", async () => {
    vi.stubEnv("CLINIC_ADDRESS", "");
    mockFindMany.mockResolvedValue([makeAppointment()]);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await sendReminders24h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain("+972");
    warnSpy.mockRestore();
  });

  it("mock: שעות שקט → דילוג בלי יצירת שורה", async () => {
    mockIsQuietHour.mockReturnValue(true);
    mockFindMany.mockResolvedValue([makeAppointment()]);

    const result = await sendReminders3h();

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, skipped: 1, mocked: 0, canceled: 0 });
  });

  it("mock → real (רגרסיה מרכזית): שורת MOCK קיימת לא חוסמת — התזכורת נתפסת (claim) ונשלחת", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    mockFindMany.mockResolvedValue([makeAppointment()]);
    // שורת MOCK ישנה לאותו תור/תבנית (נוצרה במצב mock)
    mockMessageFindFirst.mockResolvedValue({ id: "msg-mock-old", status: "MOCK" });

    const result = await sendReminders24h();

    expect(mockAppointmentUpdateMany).toHaveBeenCalledWith({
      where: { id: "appt-1", reminder24hSentAt: null },
      data: { reminder24hSentAt: expect.any(Date) },
    });
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(result).toEqual({ sent: 1, skipped: 0, mocked: 0, canceled: 0 });
  });
});
