/**
 * Task 21.9 — POST /api/pending-messages/cancel: אימות, ולידציה, dispatch לפי סוג, מיפוי תוצאות ל-HTTP.
 * כל התלויות ממוקות; אין DB ואין רשת.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockAuth, mockCancelReminder, mockCancelConfirmation, mockCancelFollowUp, mockCancelCampaign } =
  vi.hoisted(() => ({
    mockAuth: vi.fn(),
    mockCancelReminder: vi.fn(),
    mockCancelConfirmation: vi.fn(),
    mockCancelFollowUp: vi.fn(),
    mockCancelCampaign: vi.fn(),
  }));

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/pending-messages/cancellation", () => ({
  cancelReminder: mockCancelReminder,
  cancelPendingConfirmation: mockCancelConfirmation,
  cancelFollowUp: mockCancelFollowUp,
}));
vi.mock("@/lib/campaigns/cancel", () => ({ cancelCampaign: mockCancelCampaign }));

import { POST } from "@/app/api/pending-messages/cancel/route";

function req(body: unknown, raw = false): Request {
  return new Request("http://localhost/api/pending-messages/cancel", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

const allCancelFns = () => [mockCancelReminder, mockCancelConfirmation, mockCancelFollowUp, mockCancelCampaign];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "user-1", email: "owner@example.com" } });
});

describe("POST /api/pending-messages/cancel — אימות", () => {
  it("ללא session → 401, no-store, ללא קריאה לפונקציות ביטול", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("נדרשת התחברות");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    for (const fn of allCancelFns()) expect(fn).not.toHaveBeenCalled();
  });

  it("session ללא id/email → 401", async () => {
    mockAuth.mockResolvedValueOnce({ user: {} });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(401);
    for (const fn of allCancelFns()) expect(fn).not.toHaveBeenCalled();
  });
});

describe("POST /api/pending-messages/cancel — ולידציה", () => {
  it("JSON לא תקין → 400", async () => {
    const res = await POST(req("{not json", true));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/JSON/);
    for (const fn of allCancelFns()) expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    ["חסר key", {}],
    ["key לא מחרוזת", { key: 5 }],
    ["סוג לא מוכר", { key: "bogus:abc" }],
    ["חסר id", { key: "followup:" }],
    ["ללא נקודתיים", { key: "followup" }],
    ["id עם תווים לא בטוחים", { key: "followup:a b/../x" }],
    ["body null", null],
    ["body מערך", []],
  ])("%s → 400", async (_name, body) => {
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("מפתח ההודעה אינו תקין");
    for (const fn of allCancelFns()) expect(fn).not.toHaveBeenCalled();
  });
});

describe("POST /api/pending-messages/cancel — dispatch לפי סוג", () => {
  it("reminder_24h → cancelReminder(id, 'reminder_24h', actorId)", async () => {
    mockCancelReminder.mockResolvedValueOnce({ outcome: "canceled", recordId: "r1" });
    const res = await POST(req({ key: "reminder_24h:apt1" }));
    expect(res.status).toBe(200);
    expect(mockCancelReminder).toHaveBeenCalledWith("apt1", "reminder_24h", "user-1");
  });

  it("reminder_3h → cancelReminder(id, 'reminder_3h', actorId)", async () => {
    mockCancelReminder.mockResolvedValueOnce({ outcome: "canceled", recordId: "r1" });
    await POST(req({ key: "reminder_3h:apt1" }));
    expect(mockCancelReminder).toHaveBeenCalledWith("apt1", "reminder_3h", "user-1");
  });

  it("confirmation → cancelPendingConfirmation(id, actorId)", async () => {
    mockCancelConfirmation.mockResolvedValueOnce({ outcome: "canceled", recordId: "m1" });
    const res = await POST(req({ key: "confirmation:m1" }));
    expect(res.status).toBe(200);
    expect(mockCancelConfirmation).toHaveBeenCalledWith("m1", "user-1");
  });

  it("followup → cancelFollowUp(id, actorId)", async () => {
    mockCancelFollowUp.mockResolvedValueOnce({ outcome: "canceled", recordId: "m1" });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(200);
    expect(mockCancelFollowUp).toHaveBeenCalledWith("f1", "user-1");
  });

  it("campaign → cancelCampaign(id) בלבד", async () => {
    mockCancelCampaign.mockResolvedValueOnce({ outcome: "canceled" });
    const res = await POST(req({ key: "campaign:k1" }));
    expect(res.status).toBe(200);
    expect(mockCancelCampaign).toHaveBeenCalledWith("k1");
    expect(mockCancelReminder).not.toHaveBeenCalled();
    expect(mockCancelFollowUp).not.toHaveBeenCalled();
  });

  it("סוג אחד בלבד נקרא בכל בקשה", async () => {
    mockCancelFollowUp.mockResolvedValueOnce({ outcome: "canceled", recordId: "m1" });
    await POST(req({ key: "followup:f1" }));
    expect(mockCancelReminder).not.toHaveBeenCalled();
    expect(mockCancelConfirmation).not.toHaveBeenCalled();
    expect(mockCancelCampaign).not.toHaveBeenCalled();
  });

  it("actorId: אם אין user.id משתמשים ב-email", async () => {
    mockAuth.mockResolvedValueOnce({ user: { email: "owner@example.com" } });
    mockCancelFollowUp.mockResolvedValueOnce({ outcome: "canceled", recordId: "m1" });
    await POST(req({ key: "followup:f1" }));
    expect(mockCancelFollowUp).toHaveBeenCalledWith("f1", "owner@example.com");
  });
});

describe("POST /api/pending-messages/cancel — מיפוי תוצאות", () => {
  it("canceled → 200 {success, outcome}", async () => {
    mockCancelFollowUp.mockResolvedValueOnce({ outcome: "canceled", recordId: "m1" });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, outcome: "canceled" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("already_canceled → 200 (אידמפוטנטי)", async () => {
    mockCancelFollowUp.mockResolvedValueOnce({ outcome: "already_canceled" });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, outcome: "already_canceled" });
  });

  it("not_found → 404", async () => {
    mockCancelReminder.mockResolvedValueOnce({ outcome: "not_found" });
    const res = await POST(req({ key: "reminder_24h:apt1" }));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("ההודעה לא נמצאה");
  });

  it("not_cancelable → 409 עם הודעת הודעה", async () => {
    mockCancelConfirmation.mockResolvedValueOnce({ outcome: "not_cancelable" });
    const res = await POST(req({ key: "confirmation:m1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("ההודעה כבר נשלחה או נמצאת בשליחה");
  });

  it("קמפיין not_cancelable → 409 עם הודעת קמפיין", async () => {
    mockCancelCampaign.mockResolvedValueOnce({ outcome: "not_cancelable" });
    const res = await POST(req({ key: "campaign:k1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("לא ניתן לבטל קמפיין שנמצא בשליחה או שכבר נשלח");
  });

  it("קמפיין failed → 500 גנרי", async () => {
    mockCancelCampaign.mockResolvedValueOnce({ outcome: "failed" });
    const res = await POST(req({ key: "campaign:k1" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("שגיאה בביטול ההודעה — נסה שוב");
  });

  it("חריגה → 500 גנרי בלי PII ולוג בלי message", async () => {
    mockCancelFollowUp.mockRejectedValueOnce(new Error("phone 0501234567 דנה כהן"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req({ key: "followup:f1" }));
    const text = JSON.stringify(await res.json());
    expect(res.status).toBe(500);
    expect(text).not.toContain("0501234567");
    expect(text).not.toContain("דנה");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("0501234567");
    spy.mockRestore();
  });
});
