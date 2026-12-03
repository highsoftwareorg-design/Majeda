/**
 * בדיקות קצה ל-mergeClients — הסכמה לשיווק (משימה 18.5). Prisma ממוק; נתוני דמה.
 *
 * הרצה: `npx vitest run lib/db/__tests__/merge-clients-consent-edge.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockTx, mockTransaction } = vi.hoisted(() => ({
  mockTx: {
    client: { findUnique: vi.fn(), update: vi.fn() },
    clientTag: { deleteMany: vi.fn() },
  },
  mockTransaction: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mockTransaction } }));

import { mergeClients } from "@/lib/db/merge-clients";
import type { CreateClientInput } from "@/lib/validations/clients";

const S = "survivor-e";
const D = "duplicate-e";
const AT = new Date("2026-01-15T10:00:00.000Z");

function setup(channel: string, at: Date | null) {
  mockTx.client.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
    if (where.id === S)
      return { id: S, marketingConsentChannel: channel, marketingConsentAt: at, tags: [] };
    if (where.id === D)
      return { id: D, marketingConsentChannel: "none", marketingConsentAt: null, tags: [] };
    return null;
  });
}

function resolved(extra: Record<string, unknown> = {}): CreateClientInput {
  return { firstName: "א", lastName: "ב", phone: "0501110098", ...extra } as CreateClientInput;
}

function survivorData(): Record<string, unknown> {
  const call = mockTx.client.update.mock.calls.find((c) => c[0].where.id === S);
  expect(call).toBeDefined();
  return call![0].data;
}

describe("mergeClients — הסכמה לשיווק, קצה (18.5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransaction.mockImplementation(async (fn: (tx: typeof mockTx) => unknown) => fn(mockTx));
    mockTx.clientTag.deleteMany.mockResolvedValue({ count: 0 });
  });

  it("none → none (זהה, ללא חותמת) → לא נוגעים", async () => {
    setup("none", null);
    await mergeClients(S, D, resolved({ marketingConsentChannel: "none" }));
    const data = survivorData();
    expect(data).not.toHaveProperty("marketingConsentChannel");
    expect(data).not.toHaveProperty("marketingConsentAt");
  });

  it("marketingConsentChannel=null ב-resolved → כמו חסר, אין שינוי", async () => {
    setup("whatsapp", AT);
    await mergeClients(S, D, resolved({ marketingConsentChannel: null }));
    const data = survivorData();
    expect(data).not.toHaveProperty("marketingConsentChannel");
    expect(data).not.toHaveProperty("marketingConsentAt");
  });

  it("survivor בערוץ whatsapp ו-resolved none → חותמת null מפורשת (לא undefined)", async () => {
    setup("whatsapp", AT);
    await mergeClients(S, D, resolved({ marketingConsentChannel: "none" }));
    const data = survivorData();
    expect(Object.prototype.hasOwnProperty.call(data, "marketingConsentAt")).toBe(true);
    expect(data.marketingConsentAt).toBeNull();
  });

  it("הערוץ של הכפול אינו משפיע על ההחלטה (רק השורד)", async () => {
    setup("sms", AT);
    await mergeClients(S, D, resolved({ marketingConsentChannel: "sms" }));
    expect(survivorData()).not.toHaveProperty("marketingConsentAt");
  });
});
