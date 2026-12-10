/**
 * Task 21.8 — GET /api/pending-messages: אימות, no-store, 500 גנרי בלי PII.
 * כל התלויות ממוקות; אין DB ואין רשת.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockAuth, mockGetPending, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockGetPending: vi.fn(),
  mockPrisma: {
    appointment: { findMany: vi.fn() },
    message: { findMany: vi.fn() },
    followUp: { findMany: vi.fn() },
    campaign: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/pending-messages/list", () => ({ getPendingMessages: mockGetPending }));

import { GET } from "@/app/api/pending-messages/route";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/pending-messages", () => {
  it("ללא session → 401 'נדרשת התחברות', no-store, ללא גישה ל-prisma או לבונה הרשימה", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("נדרשת התחברות");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockGetPending).not.toHaveBeenCalled();
    for (const model of Object.values(mockPrisma)) {
      expect(model.findMany).not.toHaveBeenCalled();
    }
  });

  it("עם session → 200, מחזיר את תוצאת getPendingMessages, Cache-Control: no-store", async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: "u1" } });
    const payload = { rows: [], mode: "mock", truncated: false };
    mockGetPending.mockResolvedValueOnce(payload);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(payload);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockGetPending).toHaveBeenCalledTimes(1);
  });

  it("שגיאת שרת → 500 גנרי בעברית ללא message/PII, ולוג ללא message", async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: "u1" } });
    mockGetPending.mockRejectedValueOnce(new Error("failed for phone 0501234567 דנה כהן"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await GET();
    const text = JSON.stringify(await res.json());

    expect(res.status).toBe(500);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(text).toContain("שגיאה");
    expect(text).not.toContain("0501234567");
    expect(text).not.toContain("דנה");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("0501234567");
    spy.mockRestore();
  });
});
