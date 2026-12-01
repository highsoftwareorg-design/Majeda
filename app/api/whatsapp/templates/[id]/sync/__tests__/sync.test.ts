/**
 * app/api/whatsapp/templates/[id]/sync/__tests__/sync.test.ts
 * Task 14.3 — בדיקות ל-POST /api/whatsapp/templates/:id/sync. כל התלויות ממוקות; אין רשת ואין DB.
 *
 * בודק:
 *  1. ללא session → 401, ללא גישה ל-DB / Twilio
 *  2. תבנית לא קיימת → 404
 *  3. תבנית ללא contentSid → 409 (ללא קריאה ל-Twilio)
 *  4. סנכרון תקין → קורא ל-syncApprovalStatus בלבד עם ה-contentSid
 *  5. כשל Twilio → 502 עם הודעה גנרית (ללא פרטי שגיאה)
 *  6. סטטי: קובץ ה-route לא מייבא את פונקציות ההגשה
 *
 * הרצה: `npx vitest run app/api/whatsapp/templates/[id]/sync/__tests__/sync.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

const { mockAuth, mockGetTemplateById, mockSyncApprovalStatus } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockGetTemplateById: vi.fn(),
  mockSyncApprovalStatus: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: mockAuth,
}));

vi.mock("@/lib/whatsapp/template-lookup", () => ({
  getTemplateById: mockGetTemplateById,
}));

vi.mock("@/lib/whatsapp/content-api", () => ({
  syncApprovalStatus: mockSyncApprovalStatus,
}));

import { POST } from "@/app/api/whatsapp/templates/[id]/sync/route";

const SID = "HXtest0000000000000000000000000002";

function ctx(id = "tpl-1") {
  return { params: Promise.resolve({ id }) };
}

const request = () => new Request("http://localhost/api/whatsapp/templates/tpl-1/sync", { method: "POST" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "admin", email: "admin@test" } });
  mockGetTemplateById.mockResolvedValue({
    id: "tpl-1",
    name: "promo_general",
    contentSid: SID,
  });
  mockSyncApprovalStatus.mockResolvedValue({
    approvalStatus: "APPROVED",
    rejectionReason: null,
    updatedCount: 1,
  });
});

describe("POST /api/whatsapp/templates/:id/sync", () => {
  it("ללא session: 401 ואין גישה ל-DB או ל-Twilio", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await POST(request(), ctx());
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("נדרשת התחברות");
    expect(mockGetTemplateById).not.toHaveBeenCalled();
    expect(mockSyncApprovalStatus).not.toHaveBeenCalled();
  });

  it("תבנית לא קיימת: 404", async () => {
    mockGetTemplateById.mockResolvedValueOnce(null);
    const res = await POST(request(), ctx("missing"));
    expect(res.status).toBe(404);
    expect(mockSyncApprovalStatus).not.toHaveBeenCalled();
  });

  it("תבנית ללא contentSid: 409 ללא קריאה ל-Twilio", async () => {
    mockGetTemplateById.mockResolvedValueOnce({ id: "tpl-1", name: "x", contentSid: null });
    const res = await POST(request(), ctx());
    expect(res.status).toBe(409);
    expect(mockSyncApprovalStatus).not.toHaveBeenCalled();
  });

  it("סנכרון תקין: מחזיר סטטוס וקורא ל-syncApprovalStatus עם ה-contentSid", async () => {
    const res = await POST(request(), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      approvalStatus: "APPROVED",
      rejectionReason: null,
      updatedCount: 1,
    });
    expect(mockSyncApprovalStatus).toHaveBeenCalledTimes(1);
    expect(mockSyncApprovalStatus).toHaveBeenCalledWith(SID);
  });

  it("כשל Twilio: 502 עם הודעה גנרית בלבד", async () => {
    mockSyncApprovalStatus.mockRejectedValueOnce(new Error("secret +972501234567 details"));
    const res = await POST(request(), ctx());
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("972501234567");
    expect(body.error).toBe("סנכרון סטטוס האישור מול Twilio נכשל");
  });
});

describe("route sync: סטטי", () => {
  const ROUTE = path.resolve(__dirname, "..", "route.ts");
  const src = fs.readFileSync(ROUTE, "utf8");

  it("מייבא auth מ-@/lib/auth/auth ומבצע await auth() כקריאה הראשונה ב-POST", () => {
    expect(src).toMatch(/import\s*\{\s*auth\s*\}\s*from\s*["']@\/lib\/auth\/auth["']/);
    const body = src.slice(src.indexOf("export async function POST"));
    expect(body.indexOf("await auth()")).toBeGreaterThan(-1);
    expect(body.indexOf("await auth()")).toBeLessThan(body.indexOf("getTemplateById"));
  });

  it("לא מייבא ולא קורא לפונקציות הגשה לאישור Meta", () => {
    expect(src).not.toMatch(/submitForApproval|submitStoredTemplateForApproval/);
    expect(src).not.toMatch(/createContentTemplate|createAndStoreContentTemplate/);
  });
});
