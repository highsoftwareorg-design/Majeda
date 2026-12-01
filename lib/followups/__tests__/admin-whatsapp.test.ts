/**
 * lib/followups/__tests__/admin-whatsapp.test.ts
 * Task 15.4 — בדיקות ל-sendDailyAdminWhatsApp (התזכורת היומית לבעלים ב-WhatsApp).
 * Task 16.5 — הגנת "פעם ביום" (ריצות חוזרות, מקביליות, גבול יום ישראלי, מגבלת FAILED).
 *
 * הכל מול מוקים: prisma (store בזיכרון עם findMany/create/updateMany), getAdminWhatsAppRecipient,
 * sendTemplatedMessage. אין שליחה אמיתית ואין Twilio.
 *
 * הרצה: `npx vitest run lib/followups/__tests__/admin-whatsapp.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const {
  mockMessageCreate,
  mockMessageFindMany,
  mockMessageUpdateMany,
  mockGetRecipient,
  mockSendTemplated,
} = vi.hoisted(() => ({
  mockMessageCreate: vi.fn(),
  mockMessageFindMany: vi.fn(),
  mockMessageUpdateMany: vi.fn(),
  mockGetRecipient: vi.fn(),
  mockSendTemplated: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: {
      create: mockMessageCreate,
      findMany: mockMessageFindMany,
      updateMany: mockMessageUpdateMany,
    },
  },
}));

vi.mock("@/lib/followups/admin-recipient", () => ({
  getAdminWhatsAppRecipient: mockGetRecipient,
}));

vi.mock("@/lib/whatsapp/send-with-template", () => ({
  sendTemplatedMessage: mockSendTemplated,
}));

import { sendDailyAdminWhatsApp, israelDayKey } from "@/lib/followups/admin-whatsapp";

// מספר פיקטיבי (לא מספר אמיתי) — משמש לבדיקת אי-דליפה ללוגים
const RECIPIENT = "+972521234567";
const RECIPIENT_DIGITS = "972521234567";
const RECIPIENT_LOCAL = "0521234567";

// ── store בזיכרון שמדמה את ה-Message של prisma ──────────────────────────────
type Row = {
  id: string;
  sourceType: string | null;
  sourceId: string | null;
  status: string;
  createdAt: Date;
  errorCode?: string | null;
};
let store: Row[] = [];
let seq = 0;

function resetStore() {
  store = [];
  seq = 0;
}

function installFakeDb() {
  mockMessageFindMany.mockImplementation(async ({ where }: { where: Partial<Row> }) =>
    store
      .filter((r) => r.sourceType === where.sourceType && r.sourceId === where.sourceId)
      .map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt }))
  );
  mockMessageCreate.mockImplementation(async ({ data }: { data: Partial<Row> }) => {
    seq += 1;
    const row: Row = {
      id: `msg_${seq}`,
      sourceType: data.sourceType ?? null,
      sourceId: data.sourceId ?? null,
      status: data.status ?? "PENDING",
      createdAt: new Date(),
    };
    store.push(row);
    return { id: row.id };
  });
  mockMessageUpdateMany.mockImplementation(
    async ({ where, data }: { where: { id: string; status?: string }; data: Partial<Row> }) => {
      let count = 0;
      for (const r of store) {
        if (r.id === where.id && (where.status === undefined || r.status === where.status)) {
          Object.assign(r, data);
          count += 1;
        }
      }
      return { count };
    }
  );
}

/**
 * מדמה את `sendTemplatedMessage` בכשל: כמו במציאות, ה-Message מסומן FAILED לפני שחוזרים ok:false.
 */
function failLikeRealSender(errorCode: string) {
  return async ({ messageId }: { messageId: string }) => {
    const row = store.find((r) => r.id === messageId);
    if (row) {
      row.status = "FAILED";
      row.errorCode = errorCode;
    }
    return { ok: false, errorCode, errorMessage: "שגיאה מדומה (ללא PII)" };
  };
}

/** מוסיף הודעת תזכורת קיימת (לדמיון ריצות קודמות). */
function seedRow(status: string, sourceId: string) {
  seq += 1;
  store.push({
    id: `msg_${seq}`,
    sourceType: "admin_daily_followups",
    sourceId,
    status,
    createdAt: new Date(),
  });
}

const consoleMethods = ["log", "info", "warn", "error", "debug"] as const;
type ConsoleSpies = Record<(typeof consoleMethods)[number], ReturnType<typeof vi.spyOn>>;
let spies: ConsoleSpies;

beforeEach(() => {
  vi.clearAllMocks();
  resetStore();
  installFakeDb();
  spies = {} as ConsoleSpies;
  for (const m of consoleMethods) {
    spies[m] = vi.spyOn(console, m).mockImplementation(() => {});
  }
  mockGetRecipient.mockReturnValue(RECIPIENT);
  mockSendTemplated.mockResolvedValue({ ok: true, path: "content", externalId: "SM_test" });
  // יום קבוע באמצע היום (12:00 ישראל, 1 בדצמבר 2026 = חורף UTC+2)
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  for (const m of consoleMethods) spies[m].mockRestore();
});

/** כל הטקסט שנכתב לקונסול (כולל ארגומנטים שאינם מחרוזת). */
function allConsoleOutput(): string {
  return consoleMethods
    .flatMap((m) => spies[m].mock.calls as unknown[][])
    .map((args: unknown[]) =>
      args.map((a: unknown) => (typeof a === "string" ? a : JSON.stringify(a) ?? "")).join(" ")
    )
    .join("\n");
}

describe("sendDailyAdminWhatsApp — ללא משימות פתוחות", () => {
  it.each([0, -1])("openTaskCount=%i → sent:false, reason no_tasks, בלי DB ובלי שליחה", async (n) => {
    const result = await sendDailyAdminWhatsApp(n);

    expect(result).toEqual({ sent: false, reason: "no_tasks" });
    expect(mockMessageFindMany).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplated).not.toHaveBeenCalled();
    expect(mockGetRecipient).not.toHaveBeenCalled();
  });

  it("NaN → sent:false, reason no_tasks (לא נשלח)", async () => {
    const result = await sendDailyAdminWhatsApp(Number.NaN);

    expect(result).toEqual({ sent: false, reason: "no_tasks" });
    expect(mockSendTemplated).not.toHaveBeenCalled();
  });
});

describe("sendDailyAdminWhatsApp — שליחה תקינה", () => {
  it("3 משימות → Message ללא clientId/טלפון עם sourceId של היום, ושליחה עם התבנית והערך הנכונים", async () => {
    const result = await sendDailyAdminWhatsApp(3);

    expect(result).toEqual({ sent: true });

    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
    const { data } = mockMessageCreate.mock.calls[0][0];
    expect(data).toMatchObject({
      clientId: null,
      channel: "whatsapp",
      templateId: null,
      direction: "outbound",
      status: "PENDING",
      sourceType: "admin_daily_followups",
      sourceId: "2026-12-01",
      content: { openTaskCount: 3 },
    });
    // content אינו מכיל מספר טלפון
    expect(JSON.stringify(data.content)).not.toContain(RECIPIENT_DIGITS);

    expect(mockSendTemplated).toHaveBeenCalledTimes(1);
    const params = mockSendTemplated.mock.calls[0][0];
    expect(params).toEqual({
      to: RECIPIENT,
      templateName: "admin_daily_followups",
      values: { openTaskCount: "3" },
      messageId: "msg_1",
    });
    // לבעלים אין clientId
    expect(params).not.toHaveProperty("clientId");
  });

  it("הנמען נלקח מ-getAdminWhatsAppRecipient (נקרא בזמן ריצה)", async () => {
    await sendDailyAdminWhatsApp(1);

    expect(mockGetRecipient).toHaveBeenCalledTimes(1);
    expect(mockSendTemplated.mock.calls[0][0].to).toBe(RECIPIENT);
  });
});

describe("sendDailyAdminWhatsApp — אין נמען", () => {
  it("getAdminWhatsAppRecipient מחזיר null → sent:false, reason no_recipient, בלי Message ובלי שליחה", async () => {
    mockGetRecipient.mockReturnValue(null);

    const result = await sendDailyAdminWhatsApp(2);

    expect(result).toEqual({ sent: false, reason: "no_recipient" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplated).not.toHaveBeenCalled();
  });
});

describe("sendDailyAdminWhatsApp — הגנת פעם ביום (16.5)", () => {
  it("12 קריאות רצופות באותו יום → נשלחת פעם אחת בלבד", async () => {
    const results = [];
    for (let i = 0; i < 12; i++) {
      results.push(await sendDailyAdminWhatsApp(2));
    }

    expect(results[0]).toEqual({ sent: true });
    for (const r of results.slice(1)) {
      expect(r).toEqual({ sent: false, reason: "already_sent_today" });
    }
    expect(mockSendTemplated).toHaveBeenCalledTimes(1);
    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
  });

  it("ריצה שנייה באותו יום אחרי שהראשונה נשלחה (סטטוס SENT) → already_sent_today בלי Twilio", async () => {
    await sendDailyAdminWhatsApp(2);
    store[0].status = "SENT";

    const result = await sendDailyAdminWhatsApp(5);

    expect(result).toEqual({ sent: false, reason: "already_sent_today" });
    expect(mockSendTemplated).toHaveBeenCalledTimes(1);
  });

  it("הודעה קיימת של היום בסטטוס PENDING (ריצה אחרת בתהליך) → already_sent_today", async () => {
    seedRow("PENDING", "2026-12-01");

    const result = await sendDailyAdminWhatsApp(2);

    expect(result).toEqual({ sent: false, reason: "already_sent_today" });
    expect(mockSendTemplated).not.toHaveBeenCalled();
  });

  it("גבול יום ישראלי (חורף): 23:59 ישראל ב-1.12 → מפתח 2026-12-01; 00:00 ישראל ב-2.12 → נשלחת שוב", async () => {
    vi.setSystemTime(new Date("2026-12-01T21:59:00Z")); // 23:59 בישראל, 1.12
    expect(israelDayKey()).toBe("2026-12-01");
    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: true });

    vi.setSystemTime(new Date("2026-12-01T22:00:00Z")); // 00:00 בישראל, 2.12
    expect(israelDayKey()).toBe("2026-12-02");
    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: true });

    expect(mockSendTemplated).toHaveBeenCalledTimes(2);
    expect(store.map((r) => r.sourceId)).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("גבול 23:30 UTC (= 01:30 ישראל ב-2.12): מפתח יום חדש ונשלחת הודעה נוספת", async () => {
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: true });

    vi.setSystemTime(new Date("2026-12-01T23:30:00Z")); // 01:30 בישראל, 2.12
    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: true });
    expect(mockSendTemplated).toHaveBeenCalledTimes(2);
  });

  it("שעון קיץ: 23:30 ישראל ב-1.7.2026 (UTC+3) → 2026-07-01; 00:00 ב-2.7 → 2026-07-02", () => {
    expect(israelDayKey(new Date("2026-07-01T20:30:00Z"))).toBe("2026-07-01");
    expect(israelDayKey(new Date("2026-07-01T20:59:59Z"))).toBe("2026-07-01");
    expect(israelDayKey(new Date("2026-07-01T21:00:00Z"))).toBe("2026-07-02");
  });

  it("הודעה FAILED אחת מהיום → ניסיון חוזר מותר (נשלחת)", async () => {
    seedRow("FAILED", "2026-12-01");

    const result = await sendDailyAdminWhatsApp(2);

    expect(result).toEqual({ sent: true });
    expect(mockSendTemplated).toHaveBeenCalledTimes(1);
  });

  it("3 הודעות FAILED מהיום → retry_limit בלי יצירה ובלי שליחה", async () => {
    seedRow("FAILED", "2026-12-01");
    seedRow("FAILED", "2026-12-01");
    seedRow("FAILED", "2026-12-01");

    const result = await sendDailyAdminWhatsApp(2);

    expect(result).toEqual({ sent: false, reason: "retry_limit" });
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplated).not.toHaveBeenCalled();
  });

  it("כשל שליחה → ההודעה FAILED, הקריאה הבאה מנסה שוב, ואחרי 3 כשלונות נעצרים", async () => {
    mockSendTemplated.mockImplementation(failLikeRealSender("no_approved_template"));

    const r1 = await sendDailyAdminWhatsApp(2);
    const r2 = await sendDailyAdminWhatsApp(2);
    const r3 = await sendDailyAdminWhatsApp(2);
    const r4 = await sendDailyAdminWhatsApp(2);

    expect(r1).toEqual({ sent: false, reason: "no_approved_template" });
    expect(r2).toEqual({ sent: false, reason: "no_approved_template" });
    expect(r3).toEqual({ sent: false, reason: "no_approved_template" });
    expect(r4).toEqual({ sent: false, reason: "retry_limit" });
    expect(mockSendTemplated).toHaveBeenCalledTimes(3);
    expect(store.every((r) => r.status === "FAILED")).toBe(true);
  });

  it("כשל ואז הצלחה באותו יום → נשלחה פעם אחת מוצלחת, והצלחה חוסמת את הבאות", async () => {
    mockSendTemplated.mockImplementationOnce(failLikeRealSender("send_error"));

    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: false, reason: "send_error" });
    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: true });
    expect(await sendDailyAdminWhatsApp(2)).toEqual({ sent: false, reason: "already_sent_today" });
    expect(mockSendTemplated).toHaveBeenCalledTimes(2);
  });

  it("שתי קריאות במקביל (Promise.all) → שליחה אחת; השנייה מסומנת duplicate_run", async () => {
    const [a, b] = await Promise.all([sendDailyAdminWhatsApp(2), sendDailyAdminWhatsApp(2)]);

    const results = [a, b];
    expect(results.filter((r) => r.sent)).toHaveLength(1);
    expect(results.filter((r) => r.reason === "duplicate_run")).toHaveLength(1);
    expect(mockSendTemplated).toHaveBeenCalledTimes(1);

    // השורה של הקריאה שהפסידה סומנה FAILED עם duplicate_run (לא נספרת כשליחה)
    expect(mockMessageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED", errorCode: "duplicate_run" }),
      })
    );
  });

  it("שלוש קריאות במקביל עם הודעה מוקדמת FAILED → שליחה אחת בלבד", async () => {
    seedRow("FAILED", "2026-12-01");

    const results = await Promise.all([
      sendDailyAdminWhatsApp(1),
      sendDailyAdminWhatsApp(1),
      sendDailyAdminWhatsApp(1),
    ]);

    expect(results.filter((r) => r.sent)).toHaveLength(1);
    expect(mockSendTemplated).toHaveBeenCalledTimes(1);
  });
});

describe("sendDailyAdminWhatsApp — כשלים (לא זורק)", () => {
  it("sendTemplatedMessage מחזיר ok:false → { sent:false, reason: errorCode }", async () => {
    mockSendTemplated.mockResolvedValue({
      ok: false,
      errorCode: "no_approved_template",
      errorMessage: "אין תבנית מאושרת והלקוח/ה מחוץ לחלון 24 שעות",
    });

    const result = await sendDailyAdminWhatsApp(2);

    expect(result).toEqual({ sent: false, reason: "no_approved_template" });
  });

  it("message.create זורק → לא זורק, מחזיר send_failed", async () => {
    mockMessageCreate.mockRejectedValue(new Error(`DB down for ${RECIPIENT}`));

    await expect(sendDailyAdminWhatsApp(2)).resolves.toEqual({ sent: false, reason: "send_failed" });
    expect(mockSendTemplated).not.toHaveBeenCalled();
  });

  it("message.findMany זורק → לא זורק, מחזיר send_failed ולא שולח", async () => {
    mockMessageFindMany.mockRejectedValue(new Error(`query failed for ${RECIPIENT}`));

    await expect(sendDailyAdminWhatsApp(2)).resolves.toEqual({ sent: false, reason: "send_failed" });
    expect(mockSendTemplated).not.toHaveBeenCalled();
  });

  it("sendTemplatedMessage זורק → לא זורק, מחזיר send_failed", async () => {
    mockSendTemplated.mockRejectedValue(new Error(`network error to ${RECIPIENT}`));

    await expect(sendDailyAdminWhatsApp(2)).resolves.toEqual({ sent: false, reason: "send_failed" });
  });

  it("getAdminWhatsAppRecipient זורק → לא זורק, מחזיר send_failed", async () => {
    mockGetRecipient.mockImplementation(() => {
      throw new Error("unexpected");
    });

    await expect(sendDailyAdminWhatsApp(2)).resolves.toEqual({ sent: false, reason: "send_failed" });
  });
});

describe("sendDailyAdminWhatsApp — פרטיות בלוגים", () => {
  it("כשלון ב-sendTemplatedMessage: אף קריאת console לא מכילה את מספר הנמען", async () => {
    mockSendTemplated.mockResolvedValue({
      ok: false,
      errorCode: "send_error",
      errorMessage: "שגיאה בלתי צפויה בשליחת ההודעה",
    });

    await sendDailyAdminWhatsApp(4);

    const output = allConsoleOutput();
    expect(output).not.toContain(RECIPIENT);
    expect(output).not.toContain(RECIPIENT_DIGITS);
    expect(output).not.toContain(RECIPIENT_LOCAL);
  });

  it("שגיאה גולמית שמכילה מספר טלפון → לא מודפסת ללוג", async () => {
    mockSendTemplated.mockRejectedValue(new Error(`boom ${RECIPIENT} ${RECIPIENT_LOCAL}`));

    await sendDailyAdminWhatsApp(4);

    const output = allConsoleOutput();
    expect(output).not.toContain(RECIPIENT);
    expect(output).not.toContain(RECIPIENT_DIGITS);
    expect(output).not.toContain(RECIPIENT_LOCAL);
  });

  it("שגיאת DB עם מספר טלפון → לא מודפסת ללוג", async () => {
    mockMessageCreate.mockRejectedValue(new Error(`constraint failed for ${RECIPIENT}`));

    await sendDailyAdminWhatsApp(4);

    const output = allConsoleOutput();
    expect(output).not.toContain(RECIPIENT);
    expect(output).not.toContain(RECIPIENT_DIGITS);
  });

  it("הצלחה ו-duplicate_run: אין קריאת console עם מספר הנמען", async () => {
    await Promise.all([sendDailyAdminWhatsApp(5), sendDailyAdminWhatsApp(5)]);

    expect(allConsoleOutput()).not.toContain(RECIPIENT_DIGITS);
  });
});
