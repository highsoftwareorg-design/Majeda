/**
 * lib/whatsapp/__tests__/content-api.test.ts
 * Task 14.3 — בדיקות ל-content-api.ts. Twilio ו-Prisma ממוקים; אין רשת ואין DB אמיתי.
 *
 * בודק:
 *  1. createContentTemplate: payload נכון (variables לכל {{n}}, he, quick-reply/text)
 *  2. createContentTemplate: הגדרה לא תקינה נזרקת לפני קריאה ל-Twilio
 *  3. submitForApproval: נחסמת בלי ownerConfirmed ולא קוראת ל-Twilio
 *  4. submitForApproval: עם הדגל קוראת ל-approvalCreate עם name/category
 *  5. mapMetaApprovalStatus: מיפוי סטטוסים
 *  6. syncApprovalStatus: GET בלבד, מעדכן DB לפי הסטטוס, approvedByMeta, ללא עדכון בסטטוס לא מוכר
 *  7. לוגים: ללא PII (אין שם לקוחה/ערכי משתנים/מספר טלפון)
 *  8. סטטי: submitForApproval / submitStoredTemplateForApproval לא מיובאות מחוץ ל-CLI
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/content-api.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";

const {
  mockContentCreate,
  mockApprovalCreate,
  mockApprovalFetch,
  mockFindUnique,
  mockUpdate,
  mockUpdateMany,
  mockUpsert,
} = vi.hoisted(() => ({
  mockContentCreate: vi.fn(),
  mockApprovalCreate: vi.fn(),
  mockApprovalFetch: vi.fn(),
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockUpdateMany: vi.fn(),
  mockUpsert: vi.fn(),
}));

vi.mock("twilio", () => {
  const contentsFn = Object.assign(
    vi.fn((_sid: string) => ({
      approvalCreate: { create: mockApprovalCreate },
      approvalFetch: () => ({ fetch: mockApprovalFetch }),
    })),
    { create: mockContentCreate },
  );
  const client = { content: { v1: { contents: contentsFn } } };
  return { default: vi.fn(() => client) };
});

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    whatsAppTemplate: {
      findUnique: mockFindUnique,
      update: mockUpdate,
      updateMany: mockUpdateMany,
      upsert: mockUpsert,
    },
  },
}));

import {
  buildContentPayload,
  createContentTemplate,
  createAndStoreContentTemplate,
  mapMetaApprovalStatus,
  submitForApproval,
  submitStoredTemplateForApproval,
  syncApprovalStatus,
  twilioErrorCode,
} from "@/lib/whatsapp/content-api";
import {
  getTemplateDefinition,
  type TemplateDefinition,
} from "@/lib/whatsapp/template-definitions";

const SID = "HXtest0000000000000000000000000001";
const PII_NAME = "דנה";
const PII_PHONE = "+972501234567";

const def24h = getTemplateDefinition("appointment_reminder_24h")!;
const def3h = getTemplateDefinition("appointment_reminder_3h")!;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.TWILIO_ACCOUNT_SID = "AC_test_placeholder";
  process.env.TWILIO_AUTH_TOKEN = "test_placeholder";
  mockContentCreate.mockResolvedValue({ sid: SID });
  mockApprovalCreate.mockResolvedValue({ status: "received" });
  mockApprovalFetch.mockResolvedValue({ whatsapp: { status: "approved" } });
  mockFindUnique.mockResolvedValue(null);
  mockUpdateMany.mockResolvedValue({ count: 1 });
  mockUpdate.mockResolvedValue({});
  mockUpsert.mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildContentPayload / createContentTemplate", () => {
  it("24h: quick-reply עם body וכפתורים, variables לכל {{n}}, שפה he", () => {
    const payload = buildContentPayload(def24h);
    expect(payload.friendly_name).toBe("appointment_reminder_24h");
    expect(payload.language).toBe("he");
    expect(Object.keys(payload.variables).sort()).toEqual(["1", "2", "3", "4", "5"]);
    expect(payload.types).toEqual({
      "twilio/quick-reply": {
        body: def24h.body,
        actions: [
          { title: "מאשרת", id: "appt_confirm" },
          { title: "צריכה לשנות", id: "appt_change" },
        ],
      },
    });
  });

  it("3h: twilio/text בלבד, ללא actions", () => {
    const payload = buildContentPayload(def3h);
    expect(Object.keys(payload.types)).toEqual(["twilio/text"]);
    expect(payload.types["twilio/text"]).toEqual({ body: def3h.body });
    expect(Object.keys(payload.variables)).toHaveLength(4);
  });

  it("createContentTemplate שולח ל-contents.create את ה-payload ומחזיר contentSid", async () => {
    const result = await createContentTemplate(def24h);
    expect(result).toEqual({ contentSid: SID });
    expect(mockContentCreate).toHaveBeenCalledTimes(1);
    const sent = mockContentCreate.mock.calls[0][0];
    expect(sent.language).toBe("he");
    expect(sent.friendly_name).toBe("appointment_reminder_24h");
    expect(sent.types["twilio/quick-reply"].body).toBe(def24h.body);
  });

  it("createContentTemplate: הגדרה לא תקינה נזרקת ללא קריאה ל-Twilio", async () => {
    const broken: TemplateDefinition = { ...def3h, examples: { "1": "דנה" } };
    await expect(createContentTemplate(broken)).rejects.toThrow(/אינה תקינה/);
    expect(mockContentCreate).not.toHaveBeenCalled();
  });

  it("שגיאת Twilio: הודעה מוחזרת עם קוד בלבד ולא עם הודעה גולמית", async () => {
    mockContentCreate.mockRejectedValueOnce(
      Object.assign(new Error(`bad request for ${PII_PHONE}`), { code: 20001 }),
    );
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(createContentTemplate(def3h)).rejects.toThrow("קוד 20001");
    const logged = errSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain(PII_PHONE);
  });
});

describe("submitForApproval: הגנת אישור בעלים", () => {
  it("בלי ownerConfirmed נזרקת שגיאה ו-approvalCreate לא נקרא", async () => {
    await expect(
      submitForApproval(SID, "appointment_reminder_24h", "UTILITY", {} as unknown as { ownerConfirmed: true }),
    ).rejects.toThrow("הגשה ל-Meta מחייבת אישור בעלים");
    expect(mockApprovalCreate).not.toHaveBeenCalled();
  });

  it("עם ownerConfirmed: true נקרא approvalCreate עם name ו-category", async () => {
    const result = await submitForApproval(SID, "appointment_reminder_24h", "UTILITY", {
      ownerConfirmed: true,
    });
    expect(result).toEqual({ status: "received" });
    expect(mockApprovalCreate).toHaveBeenCalledWith({
      name: "appointment_reminder_24h",
      category: "UTILITY",
    });
  });

  it("submitStoredTemplateForApproval: תבנית ללא contentSid נדחית בלי קריאה ל-Twilio", async () => {
    mockFindUnique.mockResolvedValueOnce({
      name: "promo_general",
      contentSid: null,
      category: "MARKETING",
      approvalStatus: "NOT_SUBMITTED",
      approvedByMeta: false,
    });
    await expect(
      submitStoredTemplateForApproval("promo_general", { ownerConfirmed: true }),
    ).rejects.toThrow(/אין contentSid/);
    expect(mockApprovalCreate).not.toHaveBeenCalled();
  });

  it("submitStoredTemplateForApproval: תבנית מוגשת/מאושרת נדחית", async () => {
    mockFindUnique.mockResolvedValueOnce({
      name: "promo_general",
      contentSid: SID,
      category: "MARKETING",
      approvalStatus: "PENDING",
      approvedByMeta: false,
    });
    await expect(
      submitStoredTemplateForApproval("promo_general", { ownerConfirmed: true }),
    ).rejects.toThrow(/אינה במצב NOT_SUBMITTED/);
    expect(mockApprovalCreate).not.toHaveBeenCalled();
  });

  it("submitStoredTemplateForApproval: הגשה תקינה מעדכנת ל-PENDING", async () => {
    mockFindUnique.mockResolvedValueOnce({
      name: "promo_general",
      contentSid: SID,
      category: "MARKETING",
      approvalStatus: "NOT_SUBMITTED",
      approvedByMeta: false,
    });
    const result = await submitStoredTemplateForApproval("promo_general", { ownerConfirmed: true });
    expect(result).toEqual({ approvalStatus: "PENDING" });
    expect(mockApprovalCreate).toHaveBeenCalledWith({ name: "promo_general", category: "MARKETING" });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: "promo_general" },
        data: expect.objectContaining({ approvalStatus: "PENDING" }),
      }),
    );
  });
});

describe("createAndStoreContentTemplate", () => {
  it("תבנית חדשה: נוצרת ב-Twilio ונשמרת ב-upsert עם NOT_SUBMITTED", async () => {
    const result = await createAndStoreContentTemplate(def24h);
    expect(result).toEqual({ contentSid: SID });
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: "appointment_reminder_24h" },
        create: expect.objectContaining({
          contentSid: SID,
          approvalStatus: "NOT_SUBMITTED",
          approvedByMeta: false,
          buttons: ["מאשרת", "צריכה לשנות"],
        }),
      }),
    );
  });

  it("תבנית מאושרת/קיימת עם contentSid: נדחית בלי ליצור Content חדש", async () => {
    mockFindUnique.mockResolvedValueOnce({
      name: "appointment_reminder_24h",
      contentSid: SID,
      approvalStatus: "APPROVED",
      approvedByMeta: true,
    });
    await expect(createAndStoreContentTemplate(def24h)).rejects.toThrow(/אינה ניתנת לעריכה|כבר קיימת/);
    expect(mockContentCreate).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});

describe("mapMetaApprovalStatus (מיפוי סטטוסים)", () => {
  it.each([
    ["approved", "APPROVED", null],
    ["rejected", "REJECTED", "סיבה"],
    ["pending", "PENDING", null],
    ["received", "PENDING", null],
    ["paused", "PAUSED", null],
    ["disabled", "DISABLED", null],
    ["unsubmitted", "NOT_SUBMITTED", null],
    ["APPROVED", "APPROVED", null],
  ])("%s → %s", (input, approvalStatus, reason) => {
    expect(mapMetaApprovalStatus(input, reason === "סיבה" ? "סיבה" : null)).toEqual({
      approvalStatus,
      rejectionReason: reason === "סיבה" ? "סיבה" : null,
    });
  });

  it("סטטוס לא מוכר או חסר → null", () => {
    expect(mapMetaApprovalStatus("weird")).toBeNull();
    expect(mapMetaApprovalStatus(undefined)).toBeNull();
  });
});

describe("syncApprovalStatus: GET בלבד", () => {
  it("approved → מעדכן APPROVED, approvedByMeta=true, approvalSyncedAt", async () => {
    mockApprovalFetch.mockResolvedValueOnce({ whatsapp: { status: "approved" } });
    const result = await syncApprovalStatus(SID);
    expect(result).toEqual({ approvalStatus: "APPROVED", rejectionReason: null, updatedCount: 1 });
    const call = mockUpdateMany.mock.calls[0][0];
    expect(call.where).toEqual({ contentSid: SID });
    expect(call.data.approvalStatus).toBe("APPROVED");
    expect(call.data.approvedByMeta).toBe(true);
    expect(call.data.approvalSyncedAt).toBeInstanceOf(Date);
  });

  it("rejected → REJECTED עם rejection_reason, approvedByMeta=false", async () => {
    mockApprovalFetch.mockResolvedValueOnce({
      whatsapp: { status: "rejected", rejection_reason: "ניסוח לא מתאים" },
    });
    await syncApprovalStatus(SID);
    const data = mockUpdateMany.mock.calls[0][0].data;
    expect(data.approvalStatus).toBe("REJECTED");
    expect(data.rejectionReason).toBe("ניסוח לא מתאים");
    expect(data.approvedByMeta).toBe(false);
  });

  it("pending / received → PENDING", async () => {
    for (const status of ["pending", "received"]) {
      mockUpdateMany.mockClear();
      mockApprovalFetch.mockResolvedValueOnce({ whatsapp: { status } });
      await syncApprovalStatus(SID);
      expect(mockUpdateMany.mock.calls[0][0].data.approvalStatus).toBe("PENDING");
    }
  });

  it("סטטוס לא מוכר → אין עדכון DB", async () => {
    mockApprovalFetch.mockResolvedValueOnce({ whatsapp: { status: "something_new" } });
    const result = await syncApprovalStatus(SID);
    expect(result.approvalStatus).toBeNull();
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("סנכרון לעולם לא קורא ל-approvalCreate (אין הגשה)", async () => {
    mockApprovalFetch.mockResolvedValueOnce({ whatsapp: { status: "pending" } });
    await syncApprovalStatus(SID);
    expect(mockApprovalCreate).not.toHaveBeenCalled();
    expect(mockContentCreate).not.toHaveBeenCalled();
  });
});

describe("twilioErrorCode", () => {
  it("מחזיר קוד בלבד, לא הודעה", () => {
    expect(twilioErrorCode(Object.assign(new Error("secret text"), { code: 21656 }))).toBe("21656");
    expect(twilioErrorCode(Object.assign(new Error("x"), { status: 500 }))).toBe("HTTP_500");
    expect(twilioErrorCode(new Error("plain"))).toBe("UNKNOWN");
  });
});

describe("לוגים ללא PII", () => {
  it("הצלחת יצירה והגשה לא מדפיסות שם לקוחה, טלפון או ערכי משתנים", async () => {
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await createContentTemplate({ ...def24h, examples: { ...def24h.examples, "1": PII_NAME } });
    await submitForApproval(SID, "appointment_reminder_24h", "UTILITY", { ownerConfirmed: true });
    mockApprovalFetch.mockResolvedValueOnce({ whatsapp: { status: "approved" } });
    await syncApprovalStatus(SID);

    const all = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errSpy.mock.calls]
      .flat()
      .join(" ");
    expect(all).not.toContain(PII_NAME);
    expect(all).not.toContain(PII_PHONE);
    expect(all).not.toContain("רחוב הדוגמה");
  });
});

describe("סטטי: submitForApproval נגישה רק מה-CLI", () => {
  const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
  const SCAN_ROOTS = ["app", "lib", "scripts", "prisma"];
  const FORBIDDEN = /\b(submitForApproval|submitStoredTemplateForApproval)\b/;
  const ALLOWED_FILES = new Set([
    "lib/whatsapp/content-api.ts",
    "scripts/whatsapp-templates.ts",
  ]);

  function walk(dir: string, out: string[]) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "__tests__") continue;
        walk(full, out);
      } else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
        out.push(full);
      }
    }
  }

  it("רק content-api.ts (הגדרה) ו-scripts/whatsapp-templates.ts (CLI) מזכירים את הפונקציות הרגישות", () => {
    const files: string[] = [];
    for (const root of SCAN_ROOTS) walk(path.join(REPO_ROOT, root), files);
    const offenders = files
      .map((f) => path.relative(REPO_ROOT, f).split(path.sep).join("/"))
      .filter((rel) => !ALLOWED_FILES.has(rel))
      .filter((rel) => FORBIDDEN.test(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("קובץ ה-CLI הוא היחיד (מלבד הגדרה) שמייבא את הפונקציה", () => {
    const cli = fs.readFileSync(path.join(REPO_ROOT, "scripts/whatsapp-templates.ts"), "utf8");
    expect(cli).toMatch(/submitStoredTemplateForApproval/);
    expect(cli).toMatch(/--confirm-submit/);
  });
});
