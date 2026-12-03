/**
 * בדיקות קצה ל-PATCH /api/clients/:id — הסכמה לשיווק (משימה 18.5). ממוק; נתוני דמה.
 *
 * הרצה: `npx vitest run app/api/clients/[id]/__tests__/patch-consent-edge.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockClientUpdate, mockGetClientById } = vi.hoisted(() => ({
  mockClientUpdate: vi.fn(),
  mockGetClientById: vi.fn(),
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "admin", email: "admin@test" } }),
}));
vi.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: { client: { update: mockClientUpdate } } }));
vi.mock("@/lib/db/clients", () => ({ getClientById: mockGetClientById }));

import { PATCH } from "@/app/api/clients/[id]/route";

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/clients/c1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "c1" }) }
  );
}

describe("PATCH /api/clients/:id — הסכמה, קצה (18.5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetClientById.mockResolvedValue({
      id: "c1",
      marketingConsentChannel: "whatsapp",
      marketingConsentAt: new Date("2026-01-15T10:00:00.000Z"),
    });
    mockClientUpdate.mockImplementation(async ({ data }: { data: unknown }) => ({ id: "c1", ...(data as object) }));
  });

  it("ערוץ לא חוקי → 400 ואין update", async () => {
    const res = await patch({ marketingConsentChannel: "pigeon" });
    expect(res.status).toBe(400);
    expect(mockClientUpdate).not.toHaveBeenCalled();
  });

  it("whatsapp → none: חותמת null מפורשת ב-data", async () => {
    await patch({ marketingConsentChannel: "none" });
    const data = mockClientUpdate.mock.calls[0][0].data;
    expect(data.marketingConsentChannel).toBe("none");
    expect(data.marketingConsentAt).toBeNull();
  });

  it("ערוץ זהה + שדה אחר בלבד → data לא כולל מפתחות הסכמה כלל", async () => {
    await patch({ marketingConsentChannel: "whatsapp", note: "x" });
    const data = mockClientUpdate.mock.calls[0][0].data;
    expect(Object.keys(data).filter((k) => k.startsWith("marketingConsent"))).toEqual([]);
  });
});
