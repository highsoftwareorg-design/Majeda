/**
 * Task 21.9 — cancelCampaign (lib/campaigns/cancel.ts) + רגרסיה ל-DELETE /api/campaigns/:id אחרי הרפקטור.
 * Prisma ממוק; אין DB.
 *
 * PLAN.md 24.2: ביטול הוא עדכון מותנה אטומי (`updateMany` עם תנאי סטטוס). קריאה נוספת (`findUnique`)
 * מתבצעת רק כשלא עודכנה שורה, כדי לסווג את הסיבה.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockAuth, mockFindUnique, mockUpdate, mockUpdateMany } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockUpdateMany: vi.fn(),
}));

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    campaign: {
      findUnique: mockFindUnique,
      update: mockUpdate,
      updateMany: mockUpdateMany,
    },
  },
}));

import { cancelCampaign, CAMPAIGN_CANCELLABLE_STATUSES } from "@/lib/campaigns/cancel";
import { DELETE } from "@/app/api/campaigns/[id]/route";

beforeEach(() => {
  vi.resetAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "u1" } });
});

describe("cancelCampaign", () => {
  it("סטטוסים מותרים: DRAFT ו-SCHEDULED בלבד", () => {
    expect([...CAMPAIGN_CANCELLABLE_STATUSES]).toEqual(["DRAFT", "SCHEDULED"]);
  });

  it("העדכון מותנה אטומית: updateMany עם תנאי הסטטוסים המותרים ו-data CANCELLED", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 1 });
    await cancelCampaign("k1");
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: "k1", status: { in: ["DRAFT", "SCHEDULED"] } },
      data: { status: "CANCELLED" },
    });
    // עדכון מוצלח — אין צורך בקריאה נוספת
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "SCHEDULED"])("%s → canceled כשהעדכון המותנה פגע בשורה אחת", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 1 });
    expect(await cancelCampaign("k1")).toEqual({ outcome: "canceled" });
  });

  it("מירוץ: הקמפיין עבר ל-SENDING אחרי הקריאה הראשונה → updateMany מחזיר 0 → not_cancelable ולא canceled", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({ id: "k1", status: "SENDING" });
    expect(await cancelCampaign("k1")).toEqual({ outcome: "not_cancelable" });
    expect(mockFindUnique).toHaveBeenCalledTimes(1);
  });

  it.each(["SENDING", "SENT"])("%s → not_cancelable", async (status) => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({ id: "k1", status });
    expect(await cancelCampaign("k1")).toEqual({ outcome: "not_cancelable" });
  });

  it("ביטול חוזר: כבר CANCELLED → updateMany 0 → already_canceled", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({ id: "k1", status: "CANCELLED" });
    expect(await cancelCampaign("k1")).toEqual({ outcome: "already_canceled" });
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("לא קיים: updateMany 0 ו-findUnique null → not_found", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce(null);
    expect(await cancelCampaign("x")).toEqual({ outcome: "not_found" });
  });

  it("שגיאת DB ב-updateMany → failed (ללא חריגה)", async () => {
    mockUpdateMany.mockRejectedValueOnce(new Error("db down"));
    expect(await cancelCampaign("k1")).toEqual({ outcome: "failed" });
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("שגיאת DB בקריאת הסיווג → failed (ללא חריגה)", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockRejectedValueOnce(new Error("db down"));
    expect(await cancelCampaign("k1")).toEqual({ outcome: "failed" });
  });
});

describe("DELETE /api/campaigns/:id — רגרסיה אחרי רפקטור", () => {
  const call = () =>
    DELETE(new Request("http://localhost/api/campaigns/k1", { method: "DELETE" }), {
      params: Promise.resolve({ id: "k1" }),
    });

  it("ללא session → 401 ו-DB לא נוגע", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect(mockUpdateMany).not.toHaveBeenCalled();
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("DRAFT → 200 {success, status:'CANCELLED'}", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 1 });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, status: "CANCELLED" });
  });

  it("כבר CANCELLED → 200 אידמפוטנטי", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({ id: "k1", status: "CANCELLED" });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, status: "CANCELLED" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("לא קיים → 404 'קמפיין לא נמצא'", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce(null);
    const res = await call();
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("קמפיין לא נמצא");
  });

  it("SENT → 409 עם ההודעה המקורית", async () => {
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({ id: "k1", status: "SENT" });
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("לא ניתן לבטל קמפיין שנמצא בשליחה או שכבר נשלח");
  });

  it("שגיאת עדכון → 500 'אירעה שגיאה בביטול הקמפיין'", async () => {
    mockUpdateMany.mockRejectedValueOnce(new Error("db"));
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("אירעה שגיאה בביטול הקמפיין");
  });
});
