/**
 * בדיקות ל-PATCH /api/clients/:id — `marketingConsentAt` מתעדכן רק כשהערוץ
 * באמת משתנה (משימה 18.5).
 *
 * כל הקריאות ל-Prisma ול-getClientById ממוקות; הוולידציה האמיתית בשימוש.
 * הנתונים מומצאים (ללא PII).
 *
 * הרצה: `npx vitest run app/api/clients/[id]/__tests__/patch-marketing-consent.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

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

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    client: {
      update: mockClientUpdate,
    },
  },
}));

vi.mock("@/lib/db/clients", () => ({
  getClientById: mockGetClientById,
}));

import { PATCH } from "@/app/api/clients/[id]/route";

const CONSENT_AT = new Date("2026-01-15T10:00:00.000Z");

function existingClient(channel: string, consentAt: Date | null) {
  return {
    id: "client-1",
    firstName: "בדיקה",
    lastName: "פטץ",
    phone: "0501110097",
    status: "active",
    archivedAt: null,
    marketingConsentChannel: channel,
    marketingConsentAt: consentAt,
  };
}

function callPatch(body: unknown) {
  const req = new Request("http://localhost/api/clients/client-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(req, { params: Promise.resolve({ id: "client-1" }) });
}

/** ה-data שנשלח ל-prisma.client.update בקריאה האחרונה. */
function lastUpdateData(): Record<string, unknown> {
  const calls = mockClientUpdate.mock.calls;
  return calls[calls.length - 1][0].data;
}

describe("PATCH /api/clients/:id — marketingConsentAt (משימה 18.5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "client-1",
      ...data,
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ערוץ זהה (whatsapp → whatsapp) → לא נכתבים לא הערוץ ולא החותמת", async () => {
    mockGetClientById.mockResolvedValue(existingClient("whatsapp", CONSENT_AT));

    const res = await callPatch({ marketingConsentChannel: "whatsapp", city: "חיפה" });

    expect(res.status).toBe(200);
    const data = lastUpdateData();
    expect(data).not.toHaveProperty("marketingConsentChannel");
    expect(data).not.toHaveProperty("marketingConsentAt");
    expect(data.city).toBe("חיפה");
  });

  it("ערוץ זהה 'none' → לא נוגעים בחותמת", async () => {
    mockGetClientById.mockResolvedValue(existingClient("none", null));

    await callPatch({ marketingConsentChannel: "none" });

    const data = lastUpdateData();
    expect(data).not.toHaveProperty("marketingConsentChannel");
    expect(data).not.toHaveProperty("marketingConsentAt");
  });

  it("none → whatsapp → ערוץ וחותמת תאריך חדשה", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T08:30:00.000Z"));
    mockGetClientById.mockResolvedValue(existingClient("none", null));

    await callPatch({ marketingConsentChannel: "whatsapp" });

    const data = lastUpdateData();
    expect(data.marketingConsentChannel).toBe("whatsapp");
    expect(data.marketingConsentAt).toEqual(new Date("2026-12-03T08:30:00.000Z"));
  });

  it("whatsapp → none → ערוץ none וחותמת null", async () => {
    mockGetClientById.mockResolvedValue(existingClient("whatsapp", CONSENT_AT));

    await callPatch({ marketingConsentChannel: "none" });

    const data = lastUpdateData();
    expect(data.marketingConsentChannel).toBe("none");
    expect(data.marketingConsentAt).toBeNull();
  });

  it("whatsapp → sms (שינוי בין שני ערוצים לא-none) → חותמת חדשה", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T09:00:00.000Z"));
    mockGetClientById.mockResolvedValue(existingClient("whatsapp", CONSENT_AT));

    await callPatch({ marketingConsentChannel: "sms" });

    const data = lastUpdateData();
    expect(data.marketingConsentChannel).toBe("sms");
    expect(data.marketingConsentAt).toEqual(new Date("2026-12-03T09:00:00.000Z"));
  });

  it("PATCH בלי marketingConsentChannel → אין שינוי בערוץ ובחותמת", async () => {
    mockGetClientById.mockResolvedValue(existingClient("whatsapp", CONSENT_AT));

    const res = await callPatch({ firstName: "חדש" });

    expect(res.status).toBe(200);
    const data = lastUpdateData();
    expect(data.firstName).toBe("חדש");
    expect(data).not.toHaveProperty("marketingConsentChannel");
    expect(data).not.toHaveProperty("marketingConsentAt");
  });
});
