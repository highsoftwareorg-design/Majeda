/**
 * app/api/cron/__tests__/run-route.test.ts
 * Task 15.5 — בדיקות GET /api/cron/run (תזכורת יומית לבעלים ב-WhatsApp).
 *
 * כל תתי-ה-handlers, ה-DB ושליחת ה-WhatsApp ממוקים. אין שליחה אמיתית ואין קריאה ל-Twilio/Meta.
 *
 * בודק:
 * 1. ללא Authorization / סוד שגוי → 401 ואין שליחה.
 * 2. open=0 → השולח לא נקרא; התוצאה { sent:false, reason:"no_tasks" }.
 * 3. open=2 → השולח נקרא עם 2 (ספירת הפתוחות, לא adminTasksCreated).
 * 4. השולח זורק → ok:true, results.campaigns ממשיך להתמלא, results.followUps שלם,
 *    ו-adminDailyWhatsApp = { error:"send_failed" } בלי טקסט שגיאה גולמי.
 * 5. לוגים: אף קריאת console לא מכילה את הטקסט הגולמי של השגיאה או מספר טלפון.
 *
 * הרצה: `npx vitest run app/api/cron/__tests__/run-route.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// --- Mocks (vi.hoisted חייב לפני ה-imports) ---

const {
  mockSendReminders24h,
  mockSendReminders3h,
  mockProcessFollowUps,
  mockProcessCampaigns,
  mockCountOpenAdminTasks,
  mockSendDailyAdminWhatsApp,
  mockSendPendingConfirmations,
} = vi.hoisted(() => ({
  mockSendReminders24h: vi.fn(),
  mockSendReminders3h: vi.fn(),
  mockProcessFollowUps: vi.fn(),
  mockProcessCampaigns: vi.fn(),
  mockCountOpenAdminTasks: vi.fn(),
  mockSendDailyAdminWhatsApp: vi.fn(),
  mockSendPendingConfirmations: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

vi.mock("@/lib/whatsapp/reminders", () => ({
  sendReminders24h: mockSendReminders24h,
  sendReminders3h: mockSendReminders3h,
}));

vi.mock("@/lib/followups/scheduler", () => ({
  processFollowUps: mockProcessFollowUps,
}));

vi.mock("@/lib/campaigns/sender", () => ({
  processCampaigns: mockProcessCampaigns,
}));

vi.mock("@/lib/db/admin-tasks", () => ({
  countOpenAdminTasks: mockCountOpenAdminTasks,
}));

vi.mock("@/lib/followups/admin-whatsapp", () => ({
  sendDailyAdminWhatsApp: mockSendDailyAdminWhatsApp,
}));

vi.mock("@/lib/whatsapp/confirmations", () => ({
  sendPendingAppointmentConfirmations: mockSendPendingConfirmations,
}));

// --- Import אחרי ה-mocks ---
import { GET } from "@/app/api/cron/run/route";

const TEST_SECRET = "test-cron-secret";

function makeRequest(authorization: string | null) {
  const headers = new Headers();
  if (authorization !== null) headers.set("authorization", authorization);
  return { headers } as unknown as Parameters<typeof GET>[0];
}

/** `null` = בלי כותרת Authorization בכלל. */
async function callCron(authorization: string | null = `Bearer ${TEST_SECRET}`) {
  const res = (await GET(makeRequest(authorization))) as unknown as {
    status: number;
    json: () => Promise<Record<string, any>>;
  };
  return { status: res.status, body: await res.json() };
}

describe("GET /api/cron/run — אימות CRON_SECRET (16.7b, fail closed)", () => {
  let originalSecret: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    originalSecret = process.env.CRON_SECRET;
    mockCountOpenAdminTasks.mockResolvedValue(0);
    mockSendDailyAdminWhatsApp.mockResolvedValue({ sent: false, reason: "no_tasks" });
    mockSendPendingConfirmations.mockResolvedValue({ sent: 0, skipped: 0 });
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("CRON_SECRET לא מוגדר → 401 גם עם Bearer undefined (ללא שליחה)", async () => {
    delete process.env.CRON_SECRET;

    const { status } = await callCron("Bearer undefined");

    expect(status).toBe(401);
    expect(mockProcessFollowUps).not.toHaveBeenCalled();
    expect(mockProcessCampaigns).not.toHaveBeenCalled();
    expect(mockSendReminders24h).not.toHaveBeenCalled();
  });

  it("CRON_SECRET ריק → 401 גם עם Bearer ריק (ללא שליחה)", async () => {
    process.env.CRON_SECRET = "";

    const withEmpty = await callCron("Bearer ");
    const withNothing = await callCron("Bearer ");
    const withoutHeader = await callCron(null);

    expect(withEmpty.status).toBe(401);
    expect(withNothing.status).toBe(401);
    expect(withoutHeader.status).toBe(401);
    expect(mockProcessCampaigns).not.toHaveBeenCalled();
    expect(mockSendDailyAdminWhatsApp).not.toHaveBeenCalled();
  });

  it("CRON_SECRET לא מוגדר ו-Authorization ריק → 401", async () => {
    delete process.env.CRON_SECRET;

    const { status } = await callCron("");

    expect(status).toBe(401);
    expect(mockProcessCampaigns).not.toHaveBeenCalled();
  });

  it("CRON_SECRET מוגדר וההדר תואם → 200 (ההרצה ממשיכה כרגיל)", async () => {
    process.env.CRON_SECRET = TEST_SECRET;

    const { status, body } = await callCron(`Bearer ${TEST_SECRET}`);

    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(mockProcessCampaigns).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/cron/run — תזכורת יומית לבעלים ב-WhatsApp (15.5)", () => {
  let originalSecret: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    originalSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = TEST_SECRET;

    mockSendReminders24h.mockResolvedValue({ sent: 0 });
    mockSendReminders3h.mockResolvedValue({ sent: 0 });
    mockProcessFollowUps.mockResolvedValue({ adminTasksCreated: 0, processed: 0 });
    mockProcessCampaigns.mockResolvedValue({ processed: 0 });
    mockCountOpenAdminTasks.mockResolvedValue(0);
    mockSendDailyAdminWhatsApp.mockResolvedValue({ sent: false, reason: "no_tasks" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("בלי Authorization → 401 ואין שליחה", async () => {
    const { status } = await callCron(null);

    expect(status).toBe(401);
    expect(mockCountOpenAdminTasks).not.toHaveBeenCalled();
    expect(mockSendDailyAdminWhatsApp).not.toHaveBeenCalled();
    expect(mockProcessFollowUps).not.toHaveBeenCalled();
  });

  it("סוד שגוי → 401 ואין שליחה", async () => {
    const { status } = await callCron("Bearer wrong-secret");

    expect(status).toBe(401);
    expect(mockSendDailyAdminWhatsApp).not.toHaveBeenCalled();
  });

  it("open=0 → השולח לא נקרא והתוצאה היא no_tasks", async () => {
    mockCountOpenAdminTasks.mockResolvedValue(0);

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(mockSendDailyAdminWhatsApp).not.toHaveBeenCalled();
    expect(body.results.adminDailyWhatsApp).toEqual({ sent: false, reason: "no_tasks" });
  });

  it("open=2 → השולח נקרא עם 2 (ספירת הפתוחות) גם כש-adminTasksCreated=0", async () => {
    mockCountOpenAdminTasks.mockResolvedValue(2);
    mockProcessFollowUps.mockResolvedValue({ adminTasksCreated: 0, processed: 0 });
    mockSendDailyAdminWhatsApp.mockResolvedValue({ sent: true });

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(mockSendDailyAdminWhatsApp).toHaveBeenCalledTimes(1);
    expect(mockSendDailyAdminWhatsApp).toHaveBeenCalledWith(2);
    expect(body.results.adminDailyWhatsApp).toEqual({ sent: true });
  });

  it("השולח זורק → ok:true, campaigns ו-followUps נשארים תקינים, בלי טקסט שגיאה גולמי", async () => {
    const rawError = "Twilio failed for +972501234567 with secret detail";
    mockCountOpenAdminTasks.mockResolvedValue(3);
    mockProcessFollowUps.mockResolvedValue({ adminTasksCreated: 1, processed: 4 });
    mockProcessCampaigns.mockResolvedValue({ sent: 5 });
    mockSendDailyAdminWhatsApp.mockRejectedValue(new Error(rawError));

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.results.followUps).toEqual({ adminTasksCreated: 1, processed: 4 });
    expect(body.results.campaigns).toEqual({ sent: 5 });
    expect(body.results.adminDailyWhatsApp).toEqual({ error: "send_failed" });
    expect(JSON.stringify(body)).not.toContain(rawError);
    expect(JSON.stringify(body)).not.toContain("972501234567");
  });

  it("countOpenAdminTasks זורק → לא שובר את followUps/campaigns", async () => {
    mockCountOpenAdminTasks.mockRejectedValue(new Error("db down"));
    mockProcessCampaigns.mockResolvedValue({ sent: 1 });

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(body.results.followUps).toEqual({ adminTasksCreated: 0, processed: 0 });
    expect(body.results.campaigns).toEqual({ sent: 1 });
    expect(body.results.adminDailyWhatsApp).toEqual({ error: "send_failed" });
  });

  it("processFollowUps זורק → results.followUps.error, והתזכורת היומית עדיין נבדקת", async () => {
    mockProcessFollowUps.mockRejectedValue(new Error("scheduler boom"));
    mockCountOpenAdminTasks.mockResolvedValue(1);
    mockSendDailyAdminWhatsApp.mockResolvedValue({ sent: true });

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(body.results.followUps).toHaveProperty("error");
    expect(mockSendDailyAdminWhatsApp).toHaveBeenCalledWith(1);
    expect(body.results.adminDailyWhatsApp).toEqual({ sent: true });
  });

  it("לוגים: אף קריאת console לא מכילה את טקסט השגיאה הגולמי או מספר טלפון", async () => {
    const rawError = "Twilio failed for +972501234567";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    mockCountOpenAdminTasks.mockResolvedValue(2);
    mockSendDailyAdminWhatsApp.mockRejectedValue(new Error(rawError));

    await callCron();

    const allLogged = JSON.stringify([
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
      ...logSpy.mock.calls,
    ]);
    expect(allLogged).not.toContain(rawError);
    expect(allLogged).not.toContain("972501234567");
    expect(warnSpy).toHaveBeenCalled();
  });

  // ── 17.5 (D2): שלב אישורי תורים ממתינים ──────────────────────────────────────

  it("17.5: השלב נקרא ומוחזר תחת results.pendingConfirmations", async () => {
    mockSendPendingConfirmations.mockResolvedValue({ sent: 2, skipped: 1 });

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(mockSendPendingConfirmations).toHaveBeenCalledOnce();
    expect(body.results.pendingConfirmations).toEqual({ sent: 2, skipped: 1 });
  });

  it("17.5: שעות שקט/שבת → results.pendingConfirmations = not_allowed_now", async () => {
    mockSendPendingConfirmations.mockResolvedValue({ sent: 0, skipped: "not_allowed_now" });

    const { body } = await callCron();

    expect(body.results.pendingConfirmations).toEqual({ sent: 0, skipped: "not_allowed_now" });
  });

  it("17.5: שלב האישורים זורק → error בלי טקסט גולמי, ושאר השלבים ממשיכים", async () => {
    const rawError = "db down for +972501234567";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockSendPendingConfirmations.mockRejectedValue(new Error(rawError));
    mockCountOpenAdminTasks.mockResolvedValue(1);
    mockSendDailyAdminWhatsApp.mockResolvedValue({ sent: true });

    const { status, body } = await callCron();

    expect(status).toBe(200);
    expect(body.results.pendingConfirmations).toEqual({ error: "send_failed" });
    expect(mockProcessFollowUps).toHaveBeenCalled();
    expect(mockProcessCampaigns).toHaveBeenCalled();
    expect(body.results.adminDailyWhatsApp).toEqual({ sent: true });
    const allLogged = JSON.stringify(warnSpy.mock.calls);
    expect(allLogged).not.toContain("972501234567");
    expect(allLogged).not.toContain(rawError);
    warnSpy.mockRestore();
  });
});
