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

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// --- מוקים (חייבים להיות לפני ה-imports) ---

const {
  mockFindMany,
  mockMessageCreate,
  mockMessageFindFirst,
  mockMessageUpdateMany,
  mockTemplateFindUnique,
  mockAppointmentUpdate,
  mockAppointmentUpdateMany,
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
      updateMany: mockMessageUpdateMany,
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

vi.mock("@/lib/whatsapp/quiet-hours", () => ({
  isQuietHour: mockIsQuietHour,
  isShabbat: mockIsShabbat,
}));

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

import { sendReminders24h, sendReminders3h } from "@/lib/whatsapp/reminders";

// --- נתוני עזר ---

function makeAppointment(overrides: Record<string, unknown> = {}) {
  return {
    id: "appt-1",
    clientId: "client-1",
    startTime: new Date(),
    endTime: new Date(),
    status: "SCHEDULED",
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    treatmentId: "treatment-1",
    therapist: "מג׳ידה",
    room: "חדר 1",
    notes: null,
    createdAt: new Date(),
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
  });

  afterEach(() => {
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
    // 2026-11-25 08:00 UTC = רביעי 25/11, 10:00 שעון ישראל
    mockFindMany.mockResolvedValue([
      makeAppointment({ startTime: new Date("2026-11-25T08:00:00Z") }),
    ]);

    const result = await sendReminders24h();

    expect(result.sent).toBe(1);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBe("HX_TEST_24H");
    expect(arg.contentVariables).toEqual({
      "1": "שרה",
      "2": "פנים", // "טיפול פנים" → הקידומת "טיפול" הוסרה (הנוסח כבר כולל "לטיפול")
      "3": "רביעי 25/11",
      "4": "10:00",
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
      makeAppointment({ startTime: new Date("2026-11-25T08:00:00Z") }),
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
    // החלון: windowStart ≈ now+23h50m, windowEnd ≈ now+24h10m
    const now = Date.now();
    const windowStart = callArgs.where.startTime.gte.getTime();
    const windowEnd = callArgs.where.startTime.lte.getTime();
    // windowStart צריך להיות סביב 23:50 מעכשיו (בין 23:40 ל-24:00)
    expect(windowStart).toBeGreaterThan(now + (24 * 60 - 20) * 60 * 1000);
    expect(windowStart).toBeLessThan(now + 24 * 60 * 60 * 1000);
    // windowEnd צריך להיות סביב 24:10 מעכשיו
    expect(windowEnd).toBeGreaterThan(now + 24 * 60 * 60 * 1000);
    expect(windowEnd).toBeLessThan(now + (24 * 60 + 20) * 60 * 1000);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// sendReminders3h
// ════════════════════════════════════════════════════════════════════════════════

describe("sendReminders3h", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    delete process.env.WHATSAPP_MODE;
    delete process.env.CLINIC_ADDRESS;
  });

  it("14.6-3h-a. תבנית 3h מאושרת — contentVariables עם 4 משתנים לפי variableMap (ללא תאריך)", async () => {
    mockFindMany.mockResolvedValue([
      makeAppointment({ status: "SCHEDULED", reminder3hSentAt: null, startTime: new Date("2026-11-25T08:00:00Z") }),
    ]);

    const result = await sendReminders3h();

    expect(result.sent).toBe(1);
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBe("HX_TEST_3H");
    expect(arg.contentVariables).toEqual({
      "1": "שרה",
      "2": "פנים",
      "3": "10:00",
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
    // החלון: windowStart ≈ now+2:50, windowEnd ≈ now+3:10
    const now = Date.now();
    const windowStart = callArgs.where.startTime.gte.getTime();
    const windowEnd = callArgs.where.startTime.lte.getTime();
    expect(windowStart).toBeGreaterThan(now + (3 * 60 - 20) * 60 * 1000);
    expect(windowStart).toBeLessThan(now + 3 * 60 * 60 * 1000);
    expect(windowEnd).toBeGreaterThan(now + 3 * 60 * 60 * 1000);
    expect(windowEnd).toBeLessThan(now + (3 * 60 + 20) * 60 * 1000);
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
    vi.useRealTimers();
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
    expect(result).toEqual({ sent: 0, skipped: 1 });
  });

  it("כשל שליחה (ok:false/שגיאה) — שחרור החותמת, והריצה הבאה בחלון שולחת שוב", async () => {
    mockSendTemplate.mockRejectedValueOnce(new Error("boom"));

    const first = await sendReminders24h();
    expect(first).toEqual({ sent: 0, skipped: 1 });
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
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T08:00:00Z"));

    const runs = [];
    for (let i = 0; i < 3; i++) {
      runs.push(await sendReminders24h());
      vi.setSystemTime(new Date(Date.now() + 5 * 60 * 1000));
    }

    expect(runs.map((r) => r.sent)).toEqual([1, 0, 0]);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(stamp?.toISOString()).toBe("2026-11-25T08:00:00.000Z");
  });
});
