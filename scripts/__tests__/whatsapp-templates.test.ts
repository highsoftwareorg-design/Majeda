/**
 * scripts/__tests__/whatsapp-templates.test.ts
 * Task 14.3 — בדיקות ל-CLI scripts/whatsapp-templates.ts. כל התלויות ממוקות (Twilio/Prisma/lookup).
 * הסקריפט רץ בעת import, לכן כל בדיקה טוענת אותו מחדש עם process.argv מדומה.
 *
 * בודק:
 *  1. submit בלי --confirm-submit: מדפיס "הגשה ל-Meta מחייבת אישור בעלים", לא קורא לשום פונקציה, exitCode=1
 *  2. submit עם הדגל: קורא ל-submitStoredTemplateForApproval עם ownerConfirmed=true
 *  3. create ללא שם: יוצר את שמונה התבניות (מ-TEMPLATE_DEFINITIONS), ואינו מגיש
 *  4. sync: קורא רק ל-syncApprovalStatus לכל שמונה התבניות, לעולם לא מגיש
 *  5. פקודה לא מוכרת: usage, ללא קריאות
 *  6. submit בלי --confirm-submit לשתי התבניות החדשות (16.4): אין קריאה ל-approvalCreate/הגשה
 *
 * הרצה: `npx vitest run scripts/__tests__/whatsapp-templates.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { TEMPLATE_DEFINITIONS } from "@/lib/whatsapp/template-definitions";

const ALL_TEMPLATE_NAMES = [
  "appointment_reminder_24h",
  "appointment_reminder_3h",
  "post_treatment_followup",
  "promo_general",
  "admin_daily_followups",
  "consent_signing_link",
  "appointment_confirmation",
  "admin_new_lead",
];

const {
  mockCreateAndStore,
  mockSubmitStored,
  mockSync,
  mockGetTemplateByName,
  mockListWithContentSid,
  mockDisconnect,
} = vi.hoisted(() => ({
  mockCreateAndStore: vi.fn(),
  mockSubmitStored: vi.fn(),
  mockSync: vi.fn(),
  mockGetTemplateByName: vi.fn(),
  mockListWithContentSid: vi.fn(),
  mockDisconnect: vi.fn(),
}));

vi.mock("@/lib/whatsapp/content-api", () => ({
  createAndStoreContentTemplate: mockCreateAndStore,
  submitStoredTemplateForApproval: mockSubmitStored,
  syncApprovalStatus: mockSync,
}));

vi.mock("@/lib/whatsapp/template-lookup", () => ({
  getTemplateByName: mockGetTemplateByName,
  listTemplatesWithContentSid: mockListWithContentSid,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: { $disconnect: mockDisconnect },
}));

const ORIGINAL_ARGV = process.argv;

async function runCli(args: string[]) {
  process.argv = ["node", "scripts/whatsapp-templates.ts", ...args];
  vi.resetModules();
  await import("@/scripts/whatsapp-templates");
  await vi.waitFor(() => expect(mockDisconnect).toHaveBeenCalled());
  // ממתין לסיום ה-promise של main (exitCode נקבע בסוף)
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("scripts/whatsapp-templates: CLI", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDisconnect.mockResolvedValue(undefined);
    mockCreateAndStore.mockResolvedValue({ contentSid: "HXtest" });
    mockSubmitStored.mockResolvedValue({ approvalStatus: "PENDING" });
    mockSync.mockResolvedValue({ approvalStatus: "APPROVED", rejectionReason: null, updatedCount: 1 });
    mockGetTemplateByName.mockResolvedValue(null);
    mockListWithContentSid.mockResolvedValue([]);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.argv = ORIGINAL_ARGV;
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  it("submit בלי --confirm-submit: מודפס אישור בעלים, אין שום קריאה, exitCode=1", async () => {
    await runCli(["submit", "appointment_reminder_24h"]);
    const out = logSpy.mock.calls.flat().join(" ");
    expect(out).toContain("הגשה ל-Meta מחייבת אישור בעלים");
    expect(mockSubmitStored).not.toHaveBeenCalled();
    expect(mockGetTemplateByName).not.toHaveBeenCalled();
    expect(mockCreateAndStore).not.toHaveBeenCalled();
    expect(mockSync).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("submit עם --confirm-submit: קורא להגשה עם ownerConfirmed=true", async () => {
    await runCli(["submit", "appointment_reminder_24h", "--confirm-submit"]);
    expect(mockSubmitStored).toHaveBeenCalledTimes(1);
    expect(mockSubmitStored).toHaveBeenCalledWith("appointment_reminder_24h", {
      ownerConfirmed: true,
    });
    expect(mockCreateAndStore).not.toHaveBeenCalled();
  });

  it("submit עם הדגל אך בלי שם תבנית: אין הגשה", async () => {
    await runCli(["submit", "--confirm-submit"]);
    expect(mockSubmitStored).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("submit בלי --confirm-submit לשתי התבניות החדשות (16.4): אין הגשה ואין קריאה", async () => {
    for (const name of ["consent_signing_link", "appointment_confirmation"]) {
      vi.clearAllMocks();
      process.exitCode = undefined;
      await runCli(["submit", name]);
      const out = logSpy.mock.calls.flat().join(" ");
      expect(out).toContain("הגשה ל-Meta מחייבת אישור בעלים");
      expect(mockSubmitStored).not.toHaveBeenCalled();
      expect(mockGetTemplateByName).not.toHaveBeenCalled();
      expect(mockCreateAndStore).not.toHaveBeenCalled();
      expect(mockSync).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    }
  });

  it("הרשימה המוגדרת ב-TEMPLATE_DEFINITIONS היא שמונה התבניות הצפויות (כולל admin_new_lead)", () => {
    expect(TEMPLATE_DEFINITIONS.map((d) => d.name)).toEqual(ALL_TEMPLATE_NAMES);
    expect(ALL_TEMPLATE_NAMES).toHaveLength(8);
  });

  it("create בלי שם: יוצר את שמונה התבניות ואינו מגיש", async () => {
    await runCli(["create"]);
    expect(mockCreateAndStore).toHaveBeenCalledTimes(8);
    const names = mockCreateAndStore.mock.calls.map((c) => c[0].name);
    expect(names).toEqual(ALL_TEMPLATE_NAMES);
    expect(mockSubmitStored).not.toHaveBeenCalled();
  });

  it("create עם שם לא מוגדר: שגיאה ללא יצירה", async () => {
    await runCli(["create", "no_such_template"]);
    expect(mockCreateAndStore).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("sync בלי שם: קורא רק ל-syncApprovalStatus לכל contentSid, לעולם לא מגיש", async () => {
    mockListWithContentSid.mockResolvedValueOnce([
      { name: "appointment_reminder_24h", contentSid: "HXa" },
      { name: "promo_general", contentSid: "HXb" },
    ]);
    await runCli(["sync"]);
    expect(mockSync).toHaveBeenCalledTimes(2);
    expect(mockSync).toHaveBeenNthCalledWith(1, "HXa");
    expect(mockSync).toHaveBeenNthCalledWith(2, "HXb");
    expect(mockSubmitStored).not.toHaveBeenCalled();
    expect(mockCreateAndStore).not.toHaveBeenCalled();
  });

  it("sync בלי שם מכסה את שמונה התבניות (16.4, 19.13): syncApprovalStatus לכל contentSid, ללא הגשה", async () => {
    mockListWithContentSid.mockResolvedValueOnce(
      ALL_TEMPLATE_NAMES.map((name, i) => ({ name, contentSid: `HX${i}` }))
    );
    await runCli(["sync"]);
    expect(mockSync).toHaveBeenCalledTimes(8);
    expect(mockSync.mock.calls.map((c) => c[0])).toEqual(
      ALL_TEMPLATE_NAMES.map((_, i) => `HX${i}`)
    );
    expect(mockSubmitStored).not.toHaveBeenCalled();
    expect(mockCreateAndStore).not.toHaveBeenCalled();
  });

  it("פקודה לא מוכרת: usage ללא קריאות", async () => {
    await runCli(["explode"]);
    expect(mockSubmitStored).not.toHaveBeenCalled();
    expect(mockCreateAndStore).not.toHaveBeenCalled();
    expect(mockSync).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});
