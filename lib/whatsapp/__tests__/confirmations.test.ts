/**
 * lib/whatsapp/__tests__/confirmations.test.ts
 * Task 17.5 (D2) — בדיקות ל-sendPendingAppointmentConfirmations (lib/whatsapp/confirmations.ts).
 *
 * כל הקריאות ל-Prisma, לשליחה (sendTemplatedMessage), לכתובת המרפאה ולשעות השקט ממוקות.
 * אין גישה אמיתית ל-DB או לרשת, ואין שליחה אמיתית (WHATSAPP_MODE לא נבדק כאן — מוקים בלבד).
 * מספרי הטלפון והשמות בבדיקות פיקטיביים.
 *
 * בודק:
 *  1. שעות שקט / שבת → אין שאילתות ואין שליחה (not_allowed_now).
 *  2. PENDING + תור SCHEDULED עתידי → claim, שליחה אחת עם messageId/clientId ו-sent=1.
 *  3. תור CANCELLED / התחיל / ללא טלפון / חסר → FAILED appointment_not_eligible, בלי שליחה.
 *  4. Message מעל 24 שעות → FAILED confirmation_expired (סגירה בלי שליחה, בלי לשאול אותו כמועמד).
 *  5. claim count=0 → דילוג בלי שליחה (ריצה מקבילה).
 *  6. שתי ריצות מקבילות (Promise.all) על אותו Message → שליחה אחת.
 *  7. ריצה שנייה אחרי הצלחה → לא נשלח שוב (הסטטוס כבר לא PENDING).
 *  8. כתובת מרפאה חסרה → עדכון אותו Message ל-FAILED missing_clinic_address, בלי create ובלי שליחה.
 *  9. sendTemplatedMessage מחזיר ok=false → skipped, בלי החזרה ל-PENDING (בלי ניסיון חוזר).
 * 10. sendTemplatedMessage זורק → FAILED send_error, אין PII בלוגים.
 * 11. שאילתת המועמדים: סינון sourceType/templateId/direction/status, createdAt מ-24 השעות, take=50.
 * 12. ערכי התבנית נבנו כמו sendAppointmentConfirmation (שם, תאריך, שעה, כתובת, טיפול).
 * 13. לעולם לא נוצרת שורת Message חדשה (message.create לא נקרא).
 *
 * 17.8 (D5 + סגירת מירוץ 17.5):
 * 14. מצב mock → mock_mode, בלי שום שאילתה/עדכון/שליחה (PENDING לא נגעים).
 * 15. מועמד צעיר מ-5 דקות (בשליחה פעילה ב-after) לא נבחר; בן 5 דקות ומעלה כן (בדיקה על חלון אמיתי).
 * 16. מעבר mock→real: PENDING שנוצר בשעות שקט נשלח בריצה real הראשונה המותרת.
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/confirmations.test.ts` (מ-PowerShell בלבד, ראו הערות הפרויקט)
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// --- מוקים (vi.hoisted חייב לפני ה-imports) ---

const {
  mockAppointmentFindMany,
  mockMessageFindMany,
  mockMessageUpdateMany,
  mockMessageCreate,
  mockSendTemplatedMessage,
  mockGetClinicAddress,
  mockIsQuietHour,
  mockIsShabbat,
} = vi.hoisted(() => ({
  mockAppointmentFindMany: vi.fn(),
  mockMessageFindMany: vi.fn(),
  mockMessageUpdateMany: vi.fn(),
  mockMessageCreate: vi.fn(),
  mockSendTemplatedMessage: vi.fn(),
  mockGetClinicAddress: vi.fn(),
  mockIsQuietHour: vi.fn().mockReturnValue(false),
  mockIsShabbat: vi.fn().mockReturnValue(false),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { findMany: mockAppointmentFindMany },
    message: {
      findMany: mockMessageFindMany,
      updateMany: mockMessageUpdateMany,
      create: mockMessageCreate,
    },
  },
}));

vi.mock("@/lib/whatsapp/quiet-hours", () => ({
  isQuietHour: mockIsQuietHour,
  isShabbat: mockIsShabbat,
}));

vi.mock("@/lib/whatsapp/send-with-template", () => ({
  getClinicAddress: mockGetClinicAddress,
  sendTemplatedMessage: mockSendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE: "missing_clinic_address",
  MISSING_CLINIC_ADDRESS_MESSAGE: "כתובת המרפאה (CLINIC_ADDRESS) חסרה — ההודעה לא נשלחה",
}));

// --- imports אחרי המוקים ---

import {
  sendPendingAppointmentConfirmations,
  APPOINTMENT_NOT_ELIGIBLE_CODE,
  CONFIRMATION_EXPIRED_CODE,
  MIN_MESSAGE_AGE_MS,
} from "@/lib/whatsapp/confirmations";

// --- נתוני בדיקה ---

/** זמן ריצה קבוע: 2026-01-15 14:00 בישראל (חורף, יום חמישי, בתוך שעות המותרות). */
const NOW = new Date("2026-01-15T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const TEST_CLINIC_ADDRESS = "כתובת בדיקה, עיר בדיקה";

/** Message ממתין לאישור תור (נוצר לפני שעה). */
function makeMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: "msg-1",
    clientId: "client-1",
    channel: "whatsapp",
    templateId: "appointment_confirmation",
    content: { appointmentId: "appt-1" },
    direction: "outbound",
    status: "PENDING",
    sourceType: "appointment",
    sourceId: "appt-1",
    createdAt: new Date(NOW.getTime() - HOUR),
    ...overrides,
  };
}

/** תור עתידי (בעוד 2 ימים) עם לקוח/ה וטיפול. */
function makeAppointment(overrides: Record<string, unknown> = {}) {
  return {
    id: "appt-1",
    status: "SCHEDULED",
    startTime: new Date(NOW.getTime() + 48 * HOUR),
    therapist: "מג'ידה",
    client: {
      id: "client-1",
      firstName: "שרה",
      lastName: "לוי",
      phone: "+972501234567",
    },
    treatment: { name: "טיפול פנים" },
    ...overrides,
  };
}

/** מדמה את ה-DB עבור claim: updateMany עם data.status="SENDING" נתפס פעם אחת לכל הודעה. */
function installClaimSimulation() {
  const claimed = new Set<string>();
  mockMessageUpdateMany.mockImplementation(
    async ({ where, data }: { where: { id?: string }; data: { status?: string } }) => {
      if (data.status === "SENDING" && where.id) {
        if (claimed.has(where.id)) return { count: 0 };
        claimed.add(where.id);
        return { count: 1 };
      }
      return { count: 0 };
    },
  );
}

// --- בדיקות ---

describe("sendPendingAppointmentConfirmations (17.5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 17.8: מצב real כברירת מחדל לבדיקות השלב (במצב mock השלב יוצא בלי DB — ראו בלוק 14)
    vi.stubEnv("WHATSAPP_MODE", "real");
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockGetClinicAddress.mockReturnValue(TEST_CLINIC_ADDRESS);
    mockMessageFindMany.mockResolvedValue([makeMessage()]);
    mockAppointmentFindMany.mockResolvedValue([makeAppointment()]);
    mockSendTemplatedMessage.mockResolvedValue({ ok: true, path: "free_text", externalId: "MOCK_1" });
    installClaimSimulation();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  // 1. שעות שקט / שבת — בלי DB
  it("1a. שעות שקט → not_allowed_now, בלי שאילתות ובלי שליחה", async () => {
    mockIsQuietHour.mockReturnValue(true);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: "not_allowed_now" });
    expect(mockMessageFindMany).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
    expect(mockAppointmentFindMany).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("1b. שבת → not_allowed_now, בלי שאילתות ובלי שליחה", async () => {
    mockIsShabbat.mockReturnValue(true);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: "not_allowed_now" });
    expect(mockMessageFindMany).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  // 2. מקרה תקין
  it("2. PENDING + תור SCHEDULED עתידי → claim ושליחה אחת עם messageId ו-clientId", async () => {
    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 1, skipped: 0 });
    expect(mockSendTemplatedMessage).toHaveBeenCalledTimes(1);
    const arg = mockSendTemplatedMessage.mock.calls[0][0];
    expect(arg.templateName).toBe("appointment_confirmation");
    expect(arg.messageId).toBe("msg-1");
    expect(arg.clientId).toBe("client-1");
    expect(arg.to).toBe("+972501234567");
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "PENDING" },
      data: { status: "SENDING" },
    });
  });

  it("2b. CONFIRMED נחשב זכאי לשליחה", async () => {
    mockAppointmentFindMany.mockResolvedValue([makeAppointment({ status: "CONFIRMED" })]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result.sent).toBe(1);
  });

  // 3. תור לא זכאי
  it("3a. תור CANCELLED → FAILED appointment_not_eligible, בלי שליחה", async () => {
    mockAppointmentFindMany.mockResolvedValue([makeAppointment({ status: "CANCELLED" })]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 1 });
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "PENDING" },
      data: expect.objectContaining({ status: "FAILED", errorCode: APPOINTMENT_NOT_ELIGIBLE_CODE }),
    });
  });

  it("3b. תור שהתחיל (startTime <= now) → FAILED appointment_not_eligible, בלי שליחה", async () => {
    mockAppointmentFindMany.mockResolvedValue([makeAppointment({ startTime: new Date(NOW.getTime() - HOUR) })]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result.sent).toBe(0);
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "PENDING" },
      data: expect.objectContaining({ status: "FAILED", errorCode: APPOINTMENT_NOT_ELIGIBLE_CODE }),
    });
  });

  it("3c. תור בלי טלפון ללקוח/ה → FAILED appointment_not_eligible, בלי שליחה", async () => {
    mockAppointmentFindMany.mockResolvedValue([
      makeAppointment({ client: { id: "client-1", firstName: "שרה", lastName: "לוי", phone: null } }),
    ]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result.sent).toBe(0);
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "PENDING" },
      data: expect.objectContaining({ status: "FAILED", errorCode: APPOINTMENT_NOT_ELIGIBLE_CODE }),
    });
  });

  it("3d. התור לא נמצא (אין שורה לפי sourceId) → FAILED appointment_not_eligible", async () => {
    mockAppointmentFindMany.mockResolvedValue([]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result.sent).toBe(0);
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "PENDING" },
      data: expect.objectContaining({ status: "FAILED", errorCode: APPOINTMENT_NOT_ELIGIBLE_CODE }),
    });
  });

  // 4. פג תוקף
  it("4. Message בן 25 שעות → FAILED confirmation_expired (סגירה בלי שליחה)", async () => {
    const cutoff = new Date(NOW.getTime() - 24 * HOUR);
    // ההודעה הישנה אינה במועמדים (createdAt מחוץ לחלון 24 שעות)
    mockMessageFindMany.mockResolvedValue([]);
    mockMessageUpdateMany.mockImplementation(async () => ({ count: 1 }));

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: {
        sourceType: "appointment",
        templateId: "appointment_confirmation",
        direction: "outbound",
        status: "PENDING",
        createdAt: { lt: cutoff },
      },
      data: expect.objectContaining({ status: "FAILED", errorCode: CONFIRMATION_EXPIRED_CODE }),
    });
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
    // ספירת הפגי-תוקף נספרת כ-skipped
    expect(result).toEqual({ sent: 0, skipped: 1 });
  });

  // 5. claim נכשל (ריצה מקבילה תפסה)
  it("5. claim count=0 → דילוג בלי שליחה", async () => {
    mockMessageUpdateMany.mockImplementation(async () => ({ count: 0 }));

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 1 });
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  // 6. שתי ריצות מקבילות
  it("6. שתי ריצות מקבילות על אותו Message → שליחה אחת", async () => {
    const [a, b] = await Promise.all([
      sendPendingAppointmentConfirmations(NOW),
      sendPendingAppointmentConfirmations(NOW),
    ]);

    expect(mockSendTemplatedMessage).toHaveBeenCalledTimes(1);
    expect(a.sent + b.sent).toBe(1);
  });

  // 7. ריצה שנייה אחרי הצלחה
  it("7. ריצה שנייה אחרי הצלחה → לא נשלח שוב (הסטטוס כבר לא PENDING)", async () => {
    await sendPendingAppointmentConfirmations(NOW);

    // ב-DB ההודעה כבר SENT/MOCK — המועמדים של הריצה השנייה ריקים
    mockMessageFindMany.mockResolvedValue([]);
    const second = await sendPendingAppointmentConfirmations(NOW);

    expect(second).toEqual({ sent: 0, skipped: 0 });
    expect(mockSendTemplatedMessage).toHaveBeenCalledTimes(1);
  });

  // 8. כתובת מרפאה חסרה
  it("8. CLINIC_ADDRESS חסר → עדכון אותו Message ל-FAILED missing_clinic_address, בלי create ובלי שליחה", async () => {
    mockGetClinicAddress.mockReturnValue(null);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 1 });
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "SENDING" },
      data: expect.objectContaining({ status: "FAILED", errorCode: "missing_clinic_address" }),
    });
  });

  // 9. כשל שליחה (ok=false) — ללא ניסיון חוזר
  it("9. sendTemplatedMessage מחזיר ok=false → skipped, בלי החזרה ל-PENDING", async () => {
    mockSendTemplatedMessage.mockResolvedValue({
      ok: false,
      errorCode: "no_approved_template",
      errorMessage: "אין תבנית מאושרת",
    });

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 1 });
    expect(mockSendTemplatedMessage).toHaveBeenCalledTimes(1);
    const revertedToPending = mockMessageUpdateMany.mock.calls.some(
      ([arg]) => arg.data?.status === "PENDING",
    );
    expect(revertedToPending).toBe(false);
  });

  // 10. חריגה בלתי צפויה — FAILED send_error, בלי PII בלוג
  it("10. sendTemplatedMessage זורק → FAILED send_error, בלי טקסט גולמי/טלפון בלוג", async () => {
    const rawError = "socket hang up for +972501234567";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockSendTemplatedMessage.mockRejectedValue(new Error(rawError));

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 1 });
    expect(mockMessageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", status: "SENDING" },
      data: expect.objectContaining({ status: "FAILED", errorCode: "send_error" }),
    });
    const logged = JSON.stringify([...warnSpy.mock.calls, ...errorSpy.mock.calls]);
    expect(logged).not.toContain("972501234567");
    expect(logged).not.toContain(rawError);
  });

  // 11. שאילתת המועמדים
  it("11. שאילתת המועמדים: סינון לפי מקור/תבנית/כיוון/סטטוס, 24 שעות אחרונות, take=50, asc", async () => {
    await sendPendingAppointmentConfirmations(NOW);

    expect(mockMessageFindMany).toHaveBeenCalledWith({
      where: {
        sourceType: "appointment",
        templateId: "appointment_confirmation",
        direction: "outbound",
        status: "PENDING",
        createdAt: {
          gte: new Date(NOW.getTime() - 24 * HOUR),
          lte: new Date(NOW.getTime() - MIN_MESSAGE_AGE_MS),
        },
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
  });

  // 12. ערכי התבנית
  it("12. ערכי התבנית נבנו כמו באישור רגיל (שם, תאריך, שעה, כתובת, טיפול)", async () => {
    await sendPendingAppointmentConfirmations(NOW);

    const values = mockSendTemplatedMessage.mock.calls[0][0].values;
    expect(values.address).toBe(TEST_CLINIC_ADDRESS);
    expect(values.treatment).toContain("פנים");
    expect(values.firstName).toBe("שרה");
    // תאריך בפורמט התזכורות (למשל "שבת 17/01") — כמו formatReminderDate
    expect(values.date).toMatch(/\d{2}\/\d{2}/);
    expect(values.time).toMatch(/^\d{2}:\d{2}$/);
  });

  // 13. בלי הודעה חדשה
  it("13. לעולם לא נוצרת שורת Message חדשה", async () => {
    mockMessageUpdateMany.mockImplementation(async () => ({ count: 0 }));
    mockAppointmentFindMany.mockResolvedValue([makeAppointment({ status: "CANCELLED" })]);

    await sendPendingAppointmentConfirmations(NOW);

    expect(mockMessageCreate).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════════════════════════
// 17.8 — מצב mock (D5), סגירת מירוץ 17.5 (גיל מינימלי) ומעבר mock→real
// ════════════════════════════════════════════════════════════════════════════════

describe("17.8 — sendPendingAppointmentConfirmations במצב mock ו-race", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsQuietHour.mockReturnValue(false);
    mockIsShabbat.mockReturnValue(false);
    mockGetClinicAddress.mockReturnValue(TEST_CLINIC_ADDRESS);
    mockMessageFindMany.mockResolvedValue([makeMessage()]);
    mockAppointmentFindMany.mockResolvedValue([makeAppointment()]);
    mockSendTemplatedMessage.mockResolvedValue({ ok: true, path: "free_text", externalId: "MOCK_1" });
    installClaimSimulation();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  /** מדמה את where של Prisma על status/createdAt (מסנן אמיתי). שורות עם sourceId לשאילתת התורים. */
  function installInMemoryCandidates(rows: Array<{ id: string; createdAt: Date; status: string; sourceId: string }>) {
    mockMessageFindMany.mockImplementation(async ({ where }: { where: any }) =>
      rows.filter(
        (r) =>
          r.status === where.status &&
          r.createdAt.getTime() >= where.createdAt.gte.getTime() &&
          (where.createdAt.lte === undefined || r.createdAt.getTime() <= where.createdAt.lte.getTime()),
      ),
    );
    mockAppointmentFindMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map((id) => makeAppointment({ id })),
    );
  }

  it("14. מצב mock (WHATSAPP_MODE לא real) → mock_mode, בלי שאילתות/עדכונים/שליחה", async () => {
    vi.stubEnv("WHATSAPP_MODE", "mock");

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: "mock_mode" });
    expect(mockMessageFindMany).not.toHaveBeenCalled();
    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
    expect(mockAppointmentFindMany).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("14b. מצב mock — PENDING ישן (מעל 24 שעות) לא נסגר כפג-תוקף", async () => {
    vi.stubEnv("WHATSAPP_MODE", "mock");

    await sendPendingAppointmentConfirmations(NOW);

    expect(mockMessageUpdateMany).not.toHaveBeenCalled();
  });

  it("15. מירוץ 17.5: PENDING בן דקה (שה-after עדיין שולח) לא נבחר; בן 5 דקות כן נבחר", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    installInMemoryCandidates([
      { id: "msg-young", createdAt: new Date(NOW.getTime() - 60 * 1000), status: "PENDING", sourceId: "appt-young" },
      {
        id: "msg-boundary",
        createdAt: new Date(NOW.getTime() - MIN_MESSAGE_AGE_MS),
        status: "PENDING",
        sourceId: "appt-boundary",
      },
    ]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(MIN_MESSAGE_AGE_MS).toBe(5 * 60 * 1000);
    expect(mockSendTemplatedMessage).toHaveBeenCalledTimes(1);
    expect(mockSendTemplatedMessage.mock.calls[0][0].messageId).toBe("msg-boundary");
    expect(result).toEqual({ sent: 1, skipped: 0 });
  });

  it("15b. מועמד בן 4 דקות לא נשלף (מסנן lte על createdAt)", async () => {
    vi.stubEnv("WHATSAPP_MODE", "real");
    installInMemoryCandidates([
      { id: "msg-4min", createdAt: new Date(NOW.getTime() - 4 * 60 * 1000), status: "PENDING", sourceId: "appt-1" },
    ]);

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 0 });
    expect(mockAppointmentFindMany).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("16. מעבר mock→real: PENDING שנוצר בשעות שקט נשלח בריצה real הראשונה המותרת", async () => {
    // ריצה במצב mock: לא נוגעים
    vi.stubEnv("WHATSAPP_MODE", "mock");
    await sendPendingAppointmentConfirmations(NOW);
    expect(mockMessageFindMany).not.toHaveBeenCalled();

    // ריצה במצב real באותו זמן: המועמד (בן שעה, מעבר ל-5 דקות) נשלח
    vi.stubEnv("WHATSAPP_MODE", "real");
    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 1, skipped: 0 });
    expect(mockSendTemplatedMessage).toHaveBeenCalledTimes(1);
  });
});
