/**
 * lib/whatsapp/__tests__/send-with-template.test.ts
 * Task 14.6 — בדיקות ל-sendTemplatedMessage (עזר השליחה המאוחד לשולחי UTILITY).
 *
 * Prisma ו-whatsappService ממוקים — אין גישה אמיתית ל-DB או לרשת (אין Twilio אמיתי).
 *
 * בודק:
 *  1. תבנית APPROVED + contentSid → שליחה דרך Content API עם contentVariables (ללא undefined)
 *  2. ערך חסר/ריק → לא נקראת שירות השליחה; Message FAILED (invalid_template_values); לא זורק
 *  3. לא מאושרת + מחוץ לחלון → לא נקראת שירות השליחה; FAILED (no_approved_template)
 *  4. לא מאושרת + בתוך חלון → טקסט חופשי (freeTextBody) בלי contentSid
 *  5. תבנית לא מוגדרת + fallbackBody + בתוך חלון → הטקסט מ-fallbackBody
 *  6. תבנית לא מוגדרת ללא fallbackBody + בתוך חלון → FAILED (אין גוף לשליחה)
 *  7. מצב Mock (WHATSAPP_MODE לא real) → שכבת הכללים לא נאכפת; השירות נקרא כמו היום
 *  8. שגיאת שירות השליחה → לא זורק; מחזיר ok:false; ה-Message לא נדרס אם כבר FAILED (updateMany עם סטטוס)
 *  9. כשל בעדכון DB → לא זורק
 * 10. ערכי PII לא נכנסים ל-errorMessage
 * 11. getClinicAddress — חסר/רווחים בלבד → null; ערך → הערך
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/send-with-template.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const {
  mockTemplateFindUnique,
  mockMessageFindFirst,
  mockMessageUpdateMany,
  mockSendTemplate,
} = vi.hoisted(() => ({
  mockTemplateFindUnique: vi.fn(),
  mockMessageFindFirst: vi.fn(),
  mockMessageUpdateMany: vi.fn(),
  mockSendTemplate: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    whatsAppTemplate: {
      findUnique: mockTemplateFindUnique,
    },
    message: {
      findFirst: mockMessageFindFirst,
      updateMany: mockMessageUpdateMany,
    },
  },
}));

vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: {
    sendTemplate: mockSendTemplate,
    parseWebhookEvent: vi.fn().mockReturnValue(null),
  },
}));

import {
  getClinicAddress,
  sendTemplatedMessage,
  type SendTemplatedParams,
} from "@/lib/whatsapp/send-with-template";

const ADDRESS = "כתובת בדיקה, עיר בדיקה";

const VALUES = {
  firstName: "שרה",
  treatment: "פנים",
  date: "רביעי 25/11",
  time: "10:00",
  address: ADDRESS,
};

function baseParams(overrides: Partial<SendTemplatedParams> = {}): SendTemplatedParams {
  return {
    to: "+972501234567",
    templateName: "appointment_reminder_24h",
    values: VALUES,
    messageId: "msg-1",
    clientId: "client-1",
    ...overrides,
  };
}

describe("sendTemplatedMessage (14.6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.WHATSAPP_MODE;
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "APPROVED",
      contentSid: "HX_TEST_24H",
    });
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockResolvedValue({ externalId: "SM_TEST_1" });
  });

  afterEach(() => {
    delete process.env.WHATSAPP_MODE;
  });

  // 1 ─────────────────────────────────────────────────────────────
  it("1. תבנית APPROVED + contentSid — שליחה עם contentSid ו-contentVariables לפי variableMap", async () => {
    process.env.WHATSAPP_MODE = "real";

    const result = await sendTemplatedMessage(baseParams());

    expect(result).toEqual({ ok: true, path: "content", externalId: "SM_TEST_1" });
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBe("HX_TEST_24H");
    expect(arg.contentVariables).toEqual({
      "1": "שרה",
      "2": "פנים",
      "3": "רביעי 25/11",
      "4": "10:00",
      "5": ADDRESS,
    });
    expect(arg.freeTextBody).toBeUndefined();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("1b. סטטוס PENDING (לא APPROVED) עם contentSid — לא נשלחת תבנית מאושרת", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "PENDING",
      contentSid: "HX_TEST_24H",
    });
    mockMessageFindFirst.mockResolvedValue(null);

    const result = await sendTemplatedMessage(baseParams());

    expect(result.ok).toBe(false);
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  // 2 ─────────────────────────────────────────────────────────────
  it("2. ערך חסר/ריק למשתנה — לא נקראת שירות השליחה, Message FAILED, ולא זורק", async () => {
    process.env.WHATSAPP_MODE = "real";

    const result = await sendTemplatedMessage(
      baseParams({ values: { ...VALUES, treatment: "   " } })
    );

    expect(result.ok).toBe(false);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "msg-1" }),
        data: expect.objectContaining({ status: "FAILED", errorCode: "invalid_template_values" }),
      })
    );
  });

  // 3 ─────────────────────────────────────────────────────────────
  it("3. לא מאושרת + מחוץ לחלון — Twilio/שירות לא נקרא, Message FAILED (no_approved_template)", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue(null);

    const result = await sendTemplatedMessage(baseParams());

    expect(result).toEqual({
      ok: false,
      errorCode: "no_approved_template",
      errorMessage: "אין תבנית מאושרת והלקוח/ה מחוץ לחלון 24 שעות",
    });
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "msg-1", status: { in: ["PENDING", "SENDING"] } }),
        data: {
          status: "FAILED",
          errorCode: "no_approved_template",
          errorMessage: "אין תבנית מאושרת והלקוח/ה מחוץ לחלון 24 שעות",
        },
      })
    );
  });

  // 4 ─────────────────────────────────────────────────────────────
  it("4. לא מאושרת + בתוך חלון 24 שעות — טקסט חופשי מגוף התבנית, בלי contentSid", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue({ id: "inbound-1" });

    const result = await sendTemplatedMessage(baseParams());

    expect(result).toEqual({ ok: true, path: "free_text", externalId: "SM_TEST_1" });
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBeUndefined();
    expect(arg.freeTextBody).toContain("שלום שרה");
    expect(arg.freeTextBody).toContain("לטיפול פנים");
    expect(arg.freeTextBody).toContain(ADDRESS);
    expect(arg.freeTextBody).not.toMatch(/\{\{|undefined|null/);
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  // 5 ─────────────────────────────────────────────────────────────
  it("5. תבנית לא מוגדרת + fallbackBody + בתוך חלון — נשלח fallbackBody", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue(null);
    mockMessageFindFirst.mockResolvedValue({ id: "inbound-1" });

    // שם ללא הגדרה ב-TEMPLATE_DEFINITIONS (appointment_confirmation כבר מוגדר — 16.1)
    const result = await sendTemplatedMessage(
      baseParams({
        templateName: "undefined_fallback_template",
        fallbackBody: "טקסט חלופי לבדיקה",
      })
    );

    expect(result.ok).toBe(true);
    expect(mockSendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        freeTextBody: "טקסט חלופי לבדיקה",
        templateName: "undefined_fallback_template",
      })
    );
  });

  // 6 ─────────────────────────────────────────────────────────────
  it("6. תבנית לא מוגדרת ללא fallbackBody + בתוך חלון — FAILED (אין גוף לשליחה)", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue(null);
    mockMessageFindFirst.mockResolvedValue({ id: "inbound-1" });

    const result = await sendTemplatedMessage(baseParams({ templateName: "unknown_template" }));

    expect(result.ok).toBe(false);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED", errorCode: "no_approved_template" }),
      })
    );
  });

  // 7 ─────────────────────────────────────────────────────────────
  it("7. מצב Mock (WHATSAPP_MODE לא real) — לא נאכפים אישור/חלון; השירות נקרא כמו היום", async () => {
    // WHATSAPP_MODE לא מוגדר
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue(null);

    const result = await sendTemplatedMessage(baseParams());

    expect(result.ok).toBe(true);
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockMessageFindFirst).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("7b. מצב Mock + תבנית מאושרת — עדיין נשלחת דרך contentSid (כמו בפרודקשן)", async () => {
    process.env.WHATSAPP_MODE = "mock";

    const result = await sendTemplatedMessage(baseParams());

    expect(result.ok).toBe(true);
    expect(mockSendTemplate.mock.calls[0][0].contentSid).toBe("HX_TEST_24H");
  });

  // 8 ─────────────────────────────────────────────────────────────
  it("8. שגיאת שירות השליחה (Twilio) — לא זורק; ok:false; עדכון FAILED מותנה בסטטוס (לא דורס SENT/FAILED)", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockSendTemplate.mockRejectedValue(Object.assign(new Error("raw +972501234567"), { code: 21211 }));

    const result = await sendTemplatedMessage(baseParams());

    expect(result).toEqual({
      ok: false,
      errorCode: "send_error",
      errorMessage: "שגיאה בלתי צפויה בשליחת ההודעה",
    });
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: ["PENDING", "SENDING"] } }),
      })
    );
  });

  // 9 ─────────────────────────────────────────────────────────────
  it("9. כשל בעדכון DB בזמן סימון FAILED — לא זורק", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockRejectedValue(new Error("db down"));

    await expect(sendTemplatedMessage(baseParams())).resolves.toMatchObject({
      ok: false,
      errorCode: "no_approved_template",
    });
  });

  // 10 ────────────────────────────────────────────────────────────
  it("10. ערכי PII (שם לקוחה, כתובת) לא נכנסים ל-errorMessage", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "appointment_reminder_24h",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockMessageFindFirst.mockResolvedValue(null);

    const result = await sendTemplatedMessage(baseParams());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorMessage).not.toContain("שרה");
      expect(result.errorMessage).not.toContain(ADDRESS);
    }
  });

  // 11 ────────────────────────────────────────────────────────────
  it("11. getClinicAddress — חסר או רווחים בלבד → null; ערך → הערך (נקרא בזמן ריצה)", () => {
    delete process.env.CLINIC_ADDRESS;
    expect(getClinicAddress()).toBeNull();

    process.env.CLINIC_ADDRESS = "   ";
    expect(getClinicAddress()).toBeNull();

    process.env.CLINIC_ADDRESS = ADDRESS;
    expect(getClinicAddress()).toBe(ADDRESS);

    delete process.env.CLINIC_ADDRESS;
  });
});

// 15.3 ───────────────────────────────────────────────────────────
describe("sendTemplatedMessage — ללא clientId (15.3, נמען ללא לקוח/ה)", () => {
  function noClientParams(overrides: Partial<SendTemplatedParams> = {}): SendTemplatedParams {
    const { clientId: _omit, ...rest } = baseParams(overrides);
    return rest as SendTemplatedParams;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.WHATSAPP_MODE;
    mockMessageFindFirst.mockResolvedValue(null);
    mockMessageUpdateMany.mockResolvedValue({ count: 1 });
    mockSendTemplate.mockResolvedValue({ externalId: "SM_ADMIN_1" });
  });

  afterEach(() => {
    delete process.env.WHATSAPP_MODE;
  });

  it("15.3a. ללא clientId + תבנית APPROVED — שליחה עם contentSid ו-contentVariables", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "admin_daily_followups",
      approvalStatus: "APPROVED",
      contentSid: "HX_ADMIN_DAILY",
    });

    const result = await sendTemplatedMessage(
      noClientParams({
        templateName: "admin_daily_followups",
        values: { openTaskCount: "3" },
      })
    );

    expect(result).toEqual({ ok: true, path: "content", externalId: "SM_ADMIN_1" });
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    const arg = mockSendTemplate.mock.calls[0][0];
    expect(arg.contentSid).toBe("HX_ADMIN_DAILY");
    expect(arg.contentVariables).toEqual({ "1": "3" });
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("15.3b. ללא clientId + לא מאושרת + real — Twilio לא נקרא, חלון לא נבדק, FAILED (no_approved_template)", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue({
      name: "admin_daily_followups",
      approvalStatus: "PENDING",
      contentSid: null,
    });

    const result = await sendTemplatedMessage(
      noClientParams({
        templateName: "admin_daily_followups",
        values: { openTaskCount: "3" },
      })
    );

    expect(result).toEqual({
      ok: false,
      errorCode: "no_approved_template",
      errorMessage: "אין תבנית מאושרת והלקוח/ה מחוץ לחלון 24 שעות",
    });
    expect(mockSendTemplate).not.toHaveBeenCalled();
    // אין clientId → isInCustomerServiceWindow לא נקרא (שאילתת message.findFirst לא מבוצעת)
    expect(mockMessageFindFirst).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "msg-1" }),
        data: expect.objectContaining({ status: "FAILED", errorCode: "no_approved_template" }),
      })
    );
  });

  it("15.3c. ללא clientId + לא מוגדרת + fallbackBody + real — FAILED (אין תבנית מאושרת/חלון)", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue(null);

    const result = await sendTemplatedMessage(
      noClientParams({ templateName: "unknown_template", fallbackBody: "טקסט" })
    );

    expect(result.ok).toBe(false);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageFindFirst).not.toHaveBeenCalled();
  });

  it("15.3d. ללא clientId + לא מאושרת + mock — השירות נקרא (ok:true), ללא בדיקת חלון", async () => {
    mockTemplateFindUnique.mockResolvedValue({
      name: "admin_daily_followups",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });

    const result = await sendTemplatedMessage(
      noClientParams({
        templateName: "admin_daily_followups",
        values: { openTaskCount: "3" },
      })
    );

    expect(result).toEqual({ ok: true, path: "free_text", externalId: "SM_ADMIN_1" });
    expect(mockSendTemplate).toHaveBeenCalledOnce();
    expect(mockMessageFindFirst).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("15.3e. clientId: null (כמו ללא clientId) + real + לא מאושרת — FAILED בלי Twilio", async () => {
    process.env.WHATSAPP_MODE = "real";
    mockTemplateFindUnique.mockResolvedValue(null);

    const result = await sendTemplatedMessage(
      noClientParams({ templateName: "unknown_template", fallbackBody: "טקסט", clientId: null })
    );

    expect(result).toMatchObject({ ok: false, errorCode: "no_approved_template" });
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageFindFirst).not.toHaveBeenCalled();
  });
});
