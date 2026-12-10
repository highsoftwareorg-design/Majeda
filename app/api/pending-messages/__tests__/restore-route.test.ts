/**
 * Task 21.13/21.14 — POST /api/pending-messages/restore ו-GET /api/pending-messages/canceled.
 * כל התלויות ממוקות; אין DB ואין רשת.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const { mockAuth, mockRestoreReminder, mockRestoreConfirmation, mockRestoreFollowUp, mockGetCanceled } =
  vi.hoisted(() => ({
    mockAuth: vi.fn(),
    mockRestoreReminder: vi.fn(),
    mockRestoreConfirmation: vi.fn(),
    mockRestoreFollowUp: vi.fn(),
    mockGetCanceled: vi.fn(),
  }));

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/pending-messages/cancellation", () => ({
  restoreReminder: mockRestoreReminder,
  restorePendingConfirmation: mockRestoreConfirmation,
  restoreFollowUp: mockRestoreFollowUp,
}));
vi.mock("@/lib/pending-messages/canceled", () => ({ getCanceledMessages: mockGetCanceled }));

import { POST } from "@/app/api/pending-messages/restore/route";
import { GET } from "@/app/api/pending-messages/canceled/route";

function req(body: unknown, raw = false): Request {
  return new Request("http://localhost/api/pending-messages/restore", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

const allRestoreFns = () => [mockRestoreReminder, mockRestoreConfirmation, mockRestoreFollowUp];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "user-1", email: "owner@example.com" } });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/pending-messages/restore — אימות", () => {
  it("ללא session → 401, no-store, ללא קריאה לפונקציות שחזור", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("נדרשת התחברות");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    for (const fn of allRestoreFns()) expect(fn).not.toHaveBeenCalled();
  });

  it("session ללא id/email → 401", async () => {
    mockAuth.mockResolvedValueOnce({ user: {} });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(401);
    for (const fn of allRestoreFns()) expect(fn).not.toHaveBeenCalled();
  });

  it("session עם email בלבד → actorId = email", async () => {
    mockAuth.mockResolvedValueOnce({ user: { email: "owner@example.com" } });
    mockRestoreFollowUp.mockResolvedValue({ outcome: "restored", restoredCount: 1 });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(200);
    expect(mockRestoreFollowUp).toHaveBeenCalledWith("f1", "owner@example.com");
  });
});

describe("POST /api/pending-messages/restore — ולידציה (400)", () => {
  it("JSON לא תקין → 400", async () => {
    const res = await POST(req("{not json", true));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/JSON/);
    for (const fn of allRestoreFns()) expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    ["חסר key", {}],
    ["key לא מחרוזת", { key: 5 }],
    ["גוף null", null],
    ["סוג לא מוכר", { key: "bogus:abc" }],
    ["id ריק", { key: "followup:" }],
    ["id לא בטוח", { key: "followup:a b;drop" }],
    ["ללא נקודתיים", { key: "followup" }],
  ])("%s → 400", async (_label, body) => {
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    for (const fn of allRestoreFns()) expect(fn).not.toHaveBeenCalled();
  });

  it("מפתח campaign → 400 ללא קריאה לשחזור", async () => {
    const res = await POST(req({ key: "campaign:c1" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/קמפיין/);
    for (const fn of allRestoreFns()) expect(fn).not.toHaveBeenCalled();
  });
});

describe("POST /api/pending-messages/restore — dispatch ומיפוי תוצאות", () => {
  it("reminder_24h / reminder_3h → restoreReminder(id, kind, actorId)", async () => {
    mockRestoreReminder.mockResolvedValue({ outcome: "restored", restoredCount: 1 });
    expect((await POST(req({ key: "reminder_24h:a1" }))).status).toBe(200);
    expect(mockRestoreReminder).toHaveBeenLastCalledWith("a1", "reminder_24h", "user-1");
    expect((await POST(req({ key: "reminder_3h:a2" }))).status).toBe(200);
    expect(mockRestoreReminder).toHaveBeenLastCalledWith("a2", "reminder_3h", "user-1");
  });

  it("confirmation → restorePendingConfirmation(id, actorId)", async () => {
    mockRestoreConfirmation.mockResolvedValue({ outcome: "restored", restoredCount: 1 });
    expect((await POST(req({ key: "confirmation:m1" }))).status).toBe(200);
    expect(mockRestoreConfirmation).toHaveBeenCalledWith("m1", "user-1");
  });

  it("followup → restoreFollowUp(id, actorId)", async () => {
    mockRestoreFollowUp.mockResolvedValue({ outcome: "restored", restoredCount: 1 });
    expect((await POST(req({ key: "followup:f1" }))).status).toBe(200);
    expect(mockRestoreFollowUp).toHaveBeenCalledWith("f1", "user-1");
  });

  it("restored → 200 { success, outcome } ו-no-store", async () => {
    mockRestoreFollowUp.mockResolvedValue({ outcome: "restored", restoredCount: 1 });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, outcome: "restored" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("already_restored → 200 (אידמפוטנטי)", async () => {
    mockRestoreFollowUp.mockResolvedValue({ outcome: "already_restored" });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, outcome: "already_restored" });
  });

  it("not_found → 404 בעברית", async () => {
    mockRestoreFollowUp.mockResolvedValue({ outcome: "not_found" });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("ההודעה לא נמצאה");
  });

  it.each([
    "no_active_cancel",
    "stale_cancel",
    "already_sent",
    "appointment_not_eligible",
    "confirmation_expired",
    "followup_not_system_cancel",
    "followup_overdue",
  ])("not_restorable (%s) → 409 עם הודעה בעברית", async (reason) => {
    mockRestoreFollowUp.mockResolvedValue({ outcome: "not_restorable", reason });
    const res = await POST(req({ key: "followup:f1" }));
    expect(res.status).toBe(409);
    const { error } = await res.json();
    expect(error).toMatch(/[֐-׿]/);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("חריגה → 500 גנרי בעברית; בלי message/stack בתשובה ובלוג (רק שם השגיאה)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRestoreReminder.mockRejectedValue(new Error("PII 0501234567 דנה כהן"));
    const res = await POST(req({ key: "reminder_24h:a1" }));
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).not.toMatch(/0501234567|דנה/);
    expect(text).toMatch(/שגיאה/);
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toMatch(/0501234567|דנה/);
    expect(logged).toContain("Error");
  });
});

describe("GET /api/pending-messages/canceled", () => {
  it("ללא session → 401, no-store, בלי גישה ל-DB", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockGetCanceled).not.toHaveBeenCalled();
  });

  it("הצלחה → 200 עם התוצאה כפי שהיא", async () => {
    const payload = { rows: [{ key: "followup:f1", canRestore: true }], truncated: false };
    mockGetCanceled.mockResolvedValue(payload);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(payload);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("חריגה → 500 גנרי בעברית ללא פרטי השגיאה", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockGetCanceled.mockRejectedValue(new Error("secret 0501234567"));
    const res = await GET();
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).not.toMatch(/secret|0501234567/);
    expect(text).toMatch(/[֐-׿]/);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|0501234567/);
  });
});
