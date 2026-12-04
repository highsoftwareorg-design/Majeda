/**
 * lib/whatsapp/__tests__/whatsapp.test.ts
 * Task 6.1 — בדיקות ל-WhatsApp service (Mock ו-Twilio).
 *
 * כל הקריאות ל-Prisma ול-Twilio ממוקות — אין גישה אמיתית ל-DB או לרשת.
 *
 * בדיקות:
 *  1. MockWhatsAppService.sendTemplate — מחזיר externalId שמתחיל ב-MOCK_
 *  2. MockWhatsAppService.sendTemplate — קורא ל-prisma.message.update עם status: 'MOCK'
 *  3. MockWhatsAppService.parseWebhookEvent — מחזיר null תמיד
 *  4. TwilioWhatsAppService — יכול להיווצר ללא שגיאות
 *  5. TwilioWhatsAppService.parseWebhookEvent — מחזיר null כאשר אין שדות רלוונטיים
 *  6. TwilioWhatsAppService.parseWebhookEvent — מחזיר status_update כאשר יש MessageStatus ו-MessageSid
 *  7. TwilioWhatsAppService.parseWebhookEvent — מחזיר inbound_message כאשר יש Body ו-From
 *  8. index.ts — מייצא MockWhatsAppService כאשר WHATSAPP_MODE לא מוגדר
 *  9. index.ts — מייצא TwilioWhatsAppService כאשר WHATSAPP_MODE=real
 *
 * הרצה: `npx vitest run lib/whatsapp`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// --- מוקים (חייבים להיות לפני ה-imports) ---

const { mockPrismaMessageUpdate, mockTwilioCreate, mockValidateRequest } = vi.hoisted(() => ({
  mockPrismaMessageUpdate: vi.fn(),
  mockTwilioCreate: vi.fn().mockResolvedValue({ sid: "TWILIO_SID_123" }),
  mockValidateRequest: vi.fn().mockReturnValue(true),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: {
      update: mockPrismaMessageUpdate,
    },
  },
}));

// מוק לחבילת twilio — מונע קריאות רשת אמיתיות
vi.mock("twilio", () => {
  const mockTwilioFn = vi.fn(() => ({
    messages: { create: mockTwilioCreate },
  })) as ReturnType<typeof vi.fn> & {
    validateRequest: ReturnType<typeof vi.fn>;
  };
  mockTwilioFn.validateRequest = mockValidateRequest;
  return { default: mockTwilioFn };
});

// --- Imports אחרי המוקים ---

import { MockWhatsAppService } from "@/lib/whatsapp/mock";
import {
  TwilioWhatsAppService,
  buildContentVariables,
  ContentVariablesError,
  describeTwilioError,
  toWhatsAppE164,
} from "@/lib/whatsapp/twilio";

// --- בדיקות MockWhatsAppService ---

describe("MockWhatsAppService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("sendTemplate", () => {
    it("מחזיר externalId שמתחיל ב-MOCK_", async () => {
      mockPrismaMessageUpdate.mockResolvedValue({ id: "msg-1", status: "MOCK" });

      const service = new MockWhatsAppService();
      const result = await service.sendTemplate({
        to: "+972501234567",
        templateName: "reminder_template",
        variables: { name: "לקוח בדיקה", date: "15/01/2025" },
        messageId: "msg-1",
      });

      expect(result).toHaveProperty("externalId");
      expect(result.externalId).toMatch(/^MOCK_/);
    });

    it("קורא ל-prisma.message.update עם status: 'MOCK' וה-messageId הנכון", async () => {
      mockPrismaMessageUpdate.mockResolvedValue({ id: "msg-42", status: "MOCK" });

      const service = new MockWhatsAppService();
      await service.sendTemplate({
        to: "+972509876543",
        templateName: "follow_up",
        variables: { treatment: "פנים" },
        messageId: "msg-42",
      });

      expect(mockPrismaMessageUpdate).toHaveBeenCalledOnce();
      expect(mockPrismaMessageUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "msg-42" },
          data: expect.objectContaining({ status: "MOCK" }),
        })
      );
    });

    it("ה-externalId הנמצא ב-DB update זהה לזה שמוחזר", async () => {
      let capturedExternalId: string | undefined;

      mockPrismaMessageUpdate.mockImplementation(
        (args: { data: { externalId?: string } }) => {
          capturedExternalId = args.data.externalId;
          return Promise.resolve({ id: "msg-99", status: "MOCK" });
        }
      );

      const service = new MockWhatsAppService();
      const result = await service.sendTemplate({
        to: "+972501234567",
        templateName: "test",
        variables: {},
        messageId: "msg-99",
      });

      expect(capturedExternalId).toBe(result.externalId);
    });
  });

  describe("17.8 — פרטיות בלוג (mock)", () => {
    it("לא מדפיס מספר טלפון, גוף הודעה או משתנים — רק שם תבנית, MockSID ומזהה Message", async () => {
      mockPrismaMessageUpdate.mockResolvedValue({ id: "msg-pii", status: "MOCK" });
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      const service = new MockWhatsAppService();
      await service.sendTemplate({
        to: "+972501234567",
        templateName: "appointment_reminder_24h",
        variables: { firstName: "שרה-בדיקה", address: "רחוב בדיקה 1" },
        messageId: "msg-pii",
        freeTextBody: "שלום שרה-בדיקה, מחכות לך ברחוב בדיקה 1",
      });

      const logged = JSON.stringify(infoSpy.mock.calls);
      expect(logged).toContain("appointment_reminder_24h");
      expect(logged).toContain("msg-pii");
      expect(logged).toContain("MOCK_");
      expect(logged).not.toContain("972501234567");
      expect(logged).not.toContain("שרה-בדיקה");
      expect(logged).not.toContain("רחוב בדיקה");
      expect(logged).not.toContain("Body:");
      infoSpy.mockRestore();
    });
  });

  describe("parseWebhookEvent", () => {
    it("מחזיר null תמיד (אין webhook אמיתי במצב Mock)", () => {
      const service = new MockWhatsAppService();
      const result = service.parseWebhookEvent({}, "some-signature");
      expect(result).toBeNull();
    });

    it("מחזיר null גם עם payload לא ריק", () => {
      const service = new MockWhatsAppService();
      const result = service.parseWebhookEvent(
        { MessageStatus: "delivered", MessageSid: "SM123" },
        "sig"
      );
      expect(result).toBeNull();
    });
  });
});

// --- בדיקות TwilioWhatsAppService ---

describe("TwilioWhatsAppService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("יכול להיווצר ללא שגיאות (גם עם credentials ריקים)", () => {
    // הקונסטרקטור אינו קורא ל-getTwilioClient — הוא נקרא רק ב-sendTemplate
    expect(() => new TwilioWhatsAppService()).not.toThrow();
  });

  describe("parseWebhookEvent", () => {
    it("מחזיר null כאשר הגוף אינו מכיל שדות רלוונטיים", () => {
      const service = new TwilioWhatsAppService();
      // twilio.validateRequest ממוק ומחזיר true, אך הגוף ריק
      const result = service.parseWebhookEvent({}, "valid-sig");
      expect(result).toBeNull();
    });

    it("מחזיר status_update כאשר יש MessageStatus ו-MessageSid", () => {
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { MessageStatus: "delivered", MessageSid: "SM_ABC123", Timestamp: "2025-01-01T12:00:00Z" },
        "valid-sig"
      );

      expect(result).toMatchObject({
        type: "status_update",
        messageId: "SM_ABC123",
        status: "delivered",
        timestamp: "2025-01-01T12:00:00Z",
      });
    });

    // Task 17.3 (ד) — ErrorCode של Twilio: רק ערך מספרי 3–6 ספרות נשמר
    it.each([
      ["63016", "63016"],
      ["30007", "30007"],
      ["123", "123"],
      ["1234567", undefined],
      ["63016x", undefined],
      ["abc", undefined],
      ["", undefined],
    ])("status_update עם ErrorCode=%j → errorCode=%j", (raw, expected) => {
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { MessageStatus: "failed", MessageSid: "SM_ERR", ErrorCode: raw },
        "valid-sig"
      );

      expect(result).toMatchObject({ type: "status_update", status: "failed" });
      expect(result?.errorCode).toBe(expected);
    });

    it("status_update ללא ErrorCode → errorCode undefined", () => {
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { MessageStatus: "delivered", MessageSid: "SM_OK" },
        "valid-sig"
      );

      expect(result?.errorCode).toBeUndefined();
    });

    it("מחזיר inbound_message כאשר יש Body ו-From", () => {
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { Body: "שלום, אני רוצה לקבוע תור", From: "+972501234567", DateSent: "2025-01-01" },
        "valid-sig"
      );

      expect(result).toMatchObject({
        type: "inbound_message",
        from: "+972501234567",
        body: "שלום, אני רוצה לקבוע תור",
        timestamp: "2025-01-01",
      });
    });

    it("מחזיר inbound_message עם buttonPayload כאשר נלחץ כפתור Quick Reply (ללא Body)", () => {
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { ButtonPayload: "appt_confirm", ButtonText: "מאשרת", From: "whatsapp:+972501234567", DateSent: "2025-01-01" },
        "valid-sig"
      );

      expect(result).toMatchObject({
        type: "inbound_message",
        from: "whatsapp:+972501234567",
        body: "מאשרת",
        buttonPayload: "appt_confirm",
      });
    });

    it("מחזיר buttonPayload=undefined לטקסט חופשי רגיל", () => {
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { Body: "מאשרת", From: "whatsapp:+972501234567" },
        "valid-sig"
      );

      expect(result?.buttonPayload).toBeUndefined();
      expect(result?.body).toBe("מאשרת");
    });

    it("מחזיר null כאשר אימות החתימה נכשל", () => {
      // הגדר את המוק להחזיר false לאימות חתימה עבור קריאה אחת
      mockValidateRequest.mockReturnValueOnce(false);

      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(
        { MessageStatus: "delivered", MessageSid: "SM_XYZ" },
        "invalid-sig"
      );

      expect(result).toBeNull();
    });

    it("validateRequest=false → null גם עם payload תקין של inbound_message (Body + From)", () => {
      mockValidateRequest.mockReturnValueOnce(false);

      const body = { Body: "מאשרת", From: "whatsapp:+972501234567", DateSent: "2025-01-01" };
      const service = new TwilioWhatsAppService();
      const result = service.parseWebhookEvent(body, "invalid-sig");

      expect(mockValidateRequest).toHaveBeenCalledWith(
        expect.any(String),
        "invalid-sig",
        expect.any(String),
        body
      );
      expect(result).toBeNull();
    });
  });
});

// --- Task 17.3 (ד) — תיאור שגיאות Twilio בעברית (ללא PII) ---

describe("describeTwilioError", () => {
  it("קוד מוכר (63016) → הודעה קצרה מוגדרת מראש", () => {
    expect(describeTwilioError("63016")).toBe("מחוץ לחלון 24 שעות — נדרשת תבנית מאושרת");
  });

  it("קוד לא מוכר → 'שגיאת Twilio (קוד N)'", () => {
    expect(describeTwilioError("30007")).toBe("שגיאת Twilio (קוד 30007)");
  });
});

// --- בדיקות index.ts (בחירת מימוש לפי WHATSAPP_MODE) ---

describe("whatsappService (בחירת מימוש לפי WHATSAPP_MODE)", () => {
  it("מייצא MockWhatsAppService כאשר WHATSAPP_MODE לא מוגדר", async () => {
    vi.resetModules();
    const originalMode = process.env.WHATSAPP_MODE;
    delete process.env.WHATSAPP_MODE;

    const { whatsappService } = await import("@/lib/whatsapp/index");
    const { MockWhatsAppService: MockCls } = await import("@/lib/whatsapp/mock");

    expect(whatsappService).toBeInstanceOf(MockCls);

    // שחזר את הסביבה המקורית
    if (originalMode !== undefined) {
      process.env.WHATSAPP_MODE = originalMode;
    }
  });

  it("מייצא MockWhatsAppService כאשר WHATSAPP_MODE=mock", async () => {
    vi.resetModules();
    process.env.WHATSAPP_MODE = "mock";

    const { whatsappService } = await import("@/lib/whatsapp/index");
    const { MockWhatsAppService: MockCls } = await import("@/lib/whatsapp/mock");

    expect(whatsappService).toBeInstanceOf(MockCls);

    delete process.env.WHATSAPP_MODE;
  });

  it("מייצא TwilioWhatsAppService כאשר WHATSAPP_MODE=real", async () => {
    vi.resetModules();
    process.env.WHATSAPP_MODE = "real";

    const { whatsappService } = await import("@/lib/whatsapp/index");
    const { TwilioWhatsAppService: TwilioCls } = await import("@/lib/whatsapp/twilio");

    expect(whatsappService).toBeInstanceOf(TwilioCls);

    delete process.env.WHATSAPP_MODE;
  });
});

// --- Task 14.4: ממשק השליחה — contentSid / contentVariables / freeTextBody ---

const TWILIO_ENV_KEYS = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"] as const;

/** מחזיר את הנתונים של קריאת ה-update האחרונה ל-Message (לבדיקת הסטטוס הסופי). */
function lastMessageUpdateData(): Record<string, unknown> {
  const calls = mockPrismaMessageUpdate.mock.calls;
  return (calls[calls.length - 1][0] as { data: Record<string, unknown> }).data;
}

describe("TwilioWhatsAppService — Content API (14.4)", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrismaMessageUpdate.mockResolvedValue({ id: "msg-c" });
    mockTwilioCreate.mockResolvedValue({ sid: "SM_CONTENT_1" });
    for (const key of TWILIO_ENV_KEYS) savedEnv[key] = process.env[key];
    process.env.TWILIO_ACCOUNT_SID = "AC_test_sid";
    process.env.TWILIO_AUTH_TOKEN = "test_token";
    process.env.TWILIO_WHATSAPP_FROM = "whatsapp:+14155238886";
  });

  afterEach(() => {
    for (const key of TWILIO_ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  it("(1) עם contentSid — messages.create נקרא עם contentSid ו-contentVariables כ-JSON string, ללא body", async () => {
    const service = new TwilioWhatsAppService();
    const result = await service.sendTemplate({
      to: "+972501234567",
      templateName: "appointment_reminder_24h",
      variables: { firstName: "דנה" },
      messageId: "msg-c",
      contentSid: "HX1234567890abcdef",
      contentVariables: { "1": "דנה", "2": "פילינג כימי" },
    });

    expect(mockTwilioCreate).toHaveBeenCalledTimes(1);
    const arg = mockTwilioCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(arg).toMatchObject({
      contentSid: "HX1234567890abcdef",
      contentVariables: JSON.stringify({ "1": "דנה", "2": "פילינג כימי" }),
    });
    expect(typeof arg.contentVariables).toBe("string");
    expect(arg).not.toHaveProperty("body");
    expect(result.externalId).toBe("SM_CONTENT_1");
  });

  it("רגרסיה (פרודקשן, Twilio 21211): טלפון מקומי 05X נשלח ל-Twilio כ-E.164", async () => {
    const service = new TwilioWhatsAppService();
    await service.sendTemplate({
      to: "0501234567",
      templateName: "appointment_confirmation",
      variables: { "1": "דנה" },
      messageId: "msg-c",
      contentSid: "HX1234567890abcdef",
      contentVariables: { "1": "דנה" },
    });
    const arg = mockTwilioCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.to).toBe("whatsapp:+972501234567");
  });

  it("toWhatsAppE164: כל הפורמטים הישראליים מומרים; E.164 לא משתנה (idempotent)", () => {
    expect(toWhatsAppE164("0501234567")).toBe("+972501234567");
    expect(toWhatsAppE164("050-123-4567")).toBe("+972501234567");
    expect(toWhatsAppE164("972501234567")).toBe("+972501234567");
    expect(toWhatsAppE164("00972501234567")).toBe("+972501234567");
    expect(toWhatsAppE164("+972501234567")).toBe("+972501234567");
    expect(toWhatsAppE164("whatsapp:+972501234567")).toBe("+972501234567");
    expect(toWhatsAppE164("+1 415 523 8886")).toBe("+14155238886");
  });

  it("רגרסיה (פרודקשן): variables עם מפתחות מספריים \"1\"..\"n\" כמו ב-send-with-template — לא זורק SyntaxError", async () => {
    // new RegExp("{1}") זרק "Nothing to repeat" ושבר כל שליחה דרך תבנית (send_error בפרודקשן).
    const service = new TwilioWhatsAppService();
    const vars = { "1": "דנה", "2": "פילינג כימי", "3": "רביעי 25/11", "4": "10:30", "5": "כתובת" };
    const result = await service.sendTemplate({
      to: "+972501234567",
      templateName: "appointment_confirmation",
      variables: vars,
      messageId: "msg-c",
      contentSid: "HX1234567890abcdef",
      contentVariables: vars,
    });

    expect(mockTwilioCreate).toHaveBeenCalledTimes(1);
    expect(result.externalId).toBe("SM_CONTENT_1");
  });

  it("רגרסיה: mock עם variables מספריים \"1\"..\"n\" (ללא freeTextBody) — לא זורק", async () => {
    const service = new MockWhatsAppService();
    const result = await service.sendTemplate({
      to: "+972501234567",
      templateName: "appointment_confirmation",
      variables: { "1": "דנה", "2": "טיפול" },
      messageId: "msg-c",
      contentSid: "HX1234567890abcdef",
      contentVariables: { "1": "דנה", "2": "טיפול" },
    });
    expect(result.externalId).toMatch(/^MOCK_/);
  });

  it("(2) ללא contentSid — התנהגות קיימת: body בלבד, ללא contentSid/contentVariables", async () => {
    const service = new TwilioWhatsAppService();
    await service.sendTemplate({
      to: "+972501234567",
      templateName: "follow_up_{treatment}",
      variables: { treatment: "פנים" },
      messageId: "msg-c",
    });

    const arg = mockTwilioCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.body).toBe("follow_up_פנים");
    expect(arg).not.toHaveProperty("contentSid");
    expect(arg).not.toHaveProperty("contentVariables");
    expect(arg.from).toBe("whatsapp:+14155238886");
    expect(arg.to).toBe("whatsapp:+972501234567");
  });

  it("freeTextBody ללא contentSid — נשלח כ-body במקום הרכבת שם התבנית", async () => {
    const service = new TwilioWhatsAppService();
    await service.sendTemplate({
      to: "+972501234567",
      templateName: "ignored",
      variables: {},
      messageId: "msg-c",
      freeTextBody: "שלום, מחכות לך",
    });

    const arg = mockTwilioCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.body).toBe("שלום, מחכות לך");
  });

  it("ערכי contentVariables עוברים ניקוי (\\n, \\t, 4+ רווחים) לפני השליחה", async () => {
    const service = new TwilioWhatsAppService();
    await service.sendTemplate({
      to: "+972501234567",
      templateName: "t",
      variables: {},
      messageId: "msg-c",
      contentSid: "HX_CLEAN",
      contentVariables: { "1": "  שלום\nלך\tכאן      חברה  " },
    });

    const arg = mockTwilioCreate.mock.calls[0][0] as { contentVariables: string };
    expect(JSON.parse(arg.contentVariables)).toEqual({ "1": "שלום לך כאן חברה" });
  });

  it("(3) buildContentVariables ממפה ל-\"1\"..\"n\" ו-JSON שלו לעולם לא מכיל undefined/null", () => {
    const result = buildContentVariables(["firstName", "treatment"], {
      firstName: "דנה",
      treatment: "פילינג",
      unused: "x",
    });

    expect(result).toEqual({ "1": "דנה", "2": "פילינג" });
    const json = JSON.stringify(result);
    expect(json).not.toContain("undefined");
    expect(json).not.toContain("null");
  });

  it("(3) buildContentVariables זורקת על undefined, null, מחרוזת ריקה וכן רווחים בלבד", () => {
    const map = ["firstName", "treatment"] as const;

    expect(() => buildContentVariables(map, { treatment: "פילינג" })).toThrow(ContentVariablesError);
    expect(() => buildContentVariables(map, { firstName: null, treatment: "פילינג" })).toThrow(
      ContentVariablesError
    );
    expect(() => buildContentVariables(map, { firstName: "", treatment: "פילינג" })).toThrow(
      ContentVariablesError
    );
    expect(() => buildContentVariables(map, { firstName: "דנה", treatment: "   \n\t  " })).toThrow(
      ContentVariablesError
    );
  });

  it("(3) buildContentVariables — הודעת השגיאה מציינת את שם המשתנה ולא את הערך", () => {
    expect.assertions(2);
    try {
      buildContentVariables(["firstName"], { firstName: "" });
    } catch (err) {
      expect(err).toBeInstanceOf(ContentVariablesError);
      expect((err as Error).message).toContain("firstName");
    }
  });

  it("(3) sendTemplate עם ערך ריק ב-contentVariables — לא קורא ל-Twilio, Message = FAILED עם errorMessage", async () => {
    const service = new TwilioWhatsAppService();
    await expect(
      service.sendTemplate({
        to: "+972501234567",
        templateName: "t",
        variables: {},
        messageId: "msg-c",
        contentSid: "HX_EMPTY",
        contentVariables: { "1": "" },
      })
    ).rejects.toBeInstanceOf(ContentVariablesError);

    expect(mockTwilioCreate).not.toHaveBeenCalled();
    const data = lastMessageUpdateData();
    expect(data.status).toBe("FAILED");
    expect(typeof data.errorMessage).toBe("string");
  });

  it("(4) שגיאת Twilio 63016 → Message=FAILED עם errorCode 63016 והודעה בעברית", async () => {
    mockTwilioCreate.mockRejectedValueOnce(Object.assign(new Error("outside window"), { code: 63016 }));

    const service = new TwilioWhatsAppService();
    await expect(
      service.sendTemplate({
        to: "+972501234567",
        templateName: "t",
        variables: {},
        messageId: "msg-c",
        contentSid: "HX_1",
        contentVariables: { "1": "דנה" },
      })
    ).rejects.toThrow();

    expect(lastMessageUpdateData()).toMatchObject({
      status: "FAILED",
      errorCode: "63016",
      errorMessage: "מחוץ לחלון 24 שעות — נדרשת תבנית מאושרת",
    });
  });

  it("(4) שגיאת Twilio 21656 → Message=FAILED עם errorCode 21656 והודעה בעברית", async () => {
    mockTwilioCreate.mockRejectedValueOnce(Object.assign(new Error("bad vars"), { code: 21656 }));

    const service = new TwilioWhatsAppService();
    await expect(
      service.sendTemplate({
        to: "+972501234567",
        templateName: "t",
        variables: {},
        messageId: "msg-c",
        contentSid: "HX_2",
        contentVariables: { "1": "דנה" },
      })
    ).rejects.toThrow();

    expect(lastMessageUpdateData()).toMatchObject({
      status: "FAILED",
      errorCode: "21656",
      errorMessage: "משתני תבנית לא תקינים",
    });
  });

  it("(4) שגיאת Twilio אחרת — נשמר קוד בלבד, בלי הודעה גולמית שעלולה להכיל מספר טלפון", async () => {
    mockTwilioCreate.mockRejectedValueOnce(
      Object.assign(new Error("To number +972501234567 is invalid"), { code: 21211 })
    );

    const service = new TwilioWhatsAppService();
    await expect(
      service.sendTemplate({ to: "+972501234567", templateName: "t", variables: {}, messageId: "msg-c" })
    ).rejects.toThrow();

    const data = lastMessageUpdateData();
    expect(data.status).toBe("FAILED");
    expect(data.errorCode).toBe("21211");
    expect(String(data.errorMessage)).not.toContain("+972");
  });

  it("(5) mock mode שומר contentSid / contentVariables / composedBody ב-Message.content", async () => {
    const mock = new MockWhatsAppService();
    await mock.sendTemplate({
      to: "+972501234567",
      templateName: "appointment_reminder_3h",
      variables: {},
      messageId: "msg-m",
      contentSid: "HX_MOCK",
      contentVariables: { "1": "דנה", "2": "10:30" },
      freeTextBody: "שלום דנה, התור בשעה 10:30",
    });

    expect(mockPrismaMessageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "MOCK",
          content: expect.objectContaining({
            contentSid: "HX_MOCK",
            contentVariables: { "1": "דנה", "2": "10:30" },
            composedBody: "שלום דנה, התור בשעה 10:30",
          }),
        }),
      })
    );
  });

  it("(5) mock mode ללא freeTextBody — composedBody מורכב מהמשתנים (התנהגות קיימת)", async () => {
    const mock = new MockWhatsAppService();
    await mock.sendTemplate({
      to: "+972501234567",
      templateName: "follow_up",
      variables: { treatment: "פנים" },
      messageId: "msg-m2",
    });

    expect(mockPrismaMessageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: expect.objectContaining({ composedBody: "[תבנית: follow_up]" }),
        }),
      })
    );
  });
});
