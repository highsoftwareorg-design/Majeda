/**
 * Task 21.6 — GET /api/clients/[id]/messages: content אינו נשלף (§11), 401 ללא session.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockAuth, mockFindMany } = vi.hoisted(() => ({ mockAuth: vi.fn(), mockFindMany: vi.fn() }));

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { message: { findMany: mockFindMany } } }));

import { GET } from "@/app/api/clients/[id]/messages/route";

const ctx = { params: Promise.resolve({ id: "c1" }) };
const request = () => new Request("http://localhost/api/clients/c1/messages") as never;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/clients/[id]/messages", () => {
  it("ללא session → 401 ואינו קורא ל-DB", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await GET(request(), ctx);
    expect(res.status).toBe(401);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("ה-select אינו כולל content ואינו כולל phone", async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: "u1" } });
    mockFindMany.mockResolvedValueOnce([]);
    await GET(request(), ctx);
    const args = mockFindMany.mock.calls[0][0];
    expect(args.select).not.toHaveProperty("content");
    expect(args.select).not.toHaveProperty("phone");
    expect(args.select).toMatchObject({ id: true, status: true, templateId: true, createdAt: true });
    expect(args.where).toEqual({ clientId: "c1" });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
  });

  it("מחזיר את ההודעות כפי שהוחזרו, כולל סטטוס CANCELED/RESTORED", async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: "u1" } });
    const rows = [
      { id: "m1", status: "CANCELED" },
      { id: "m2", status: "RESTORED" },
    ];
    mockFindMany.mockResolvedValueOnce(rows);
    const res = await GET(request(), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(rows);
  });
});
