/**
 * בדיקות יחידה ל-mergeClients — `marketingConsentAt` בשורד מתעדכן רק כשהערוץ
 * הסופי נבחר במפורש ושונה מזה של השורד (משימה 18.5).
 *
 * באג שתוקן: מיזוג בלי `marketingConsentChannel` איפס את החותמת ל-null, ומיזוג
 * עם ערוץ זהה קבע חותמת חדשה. Prisma ממוק (טרנזקציה מדומה); הנתונים מומצאים.
 *
 * הרצה: `npx vitest run lib/db/__tests__/merge-clients-marketing-consent.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const { mockTx, mockTransaction } = vi.hoisted(() => {
  const tx = {
    client: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    clientTag: {
      deleteMany: vi.fn(),
    },
  };
  return {
    mockTx: tx,
    mockTransaction: vi.fn(),
  };
});

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: mockTransaction,
  },
}));

import { mergeClients } from "@/lib/db/merge-clients";
import type { CreateClientInput } from "@/lib/validations/clients";

const SURVIVOR_ID = "survivor-1";
const DUPLICATE_ID = "duplicate-1";
const CONSENT_AT = new Date("2026-01-15T10:00:00.000Z");

function client(id: string, channel: string, consentAt: Date | null) {
  return {
    id,
    marketingConsentChannel: channel,
    marketingConsentAt: consentAt,
    tags: [],
  };
}

function baseResolved(extra: Partial<CreateClientInput> = {}): CreateClientInput {
  return {
    firstName: "שם",
    lastName: "משפחה",
    phone: "0501110096",
    ...extra,
  };
}

/** ה-data שנשלח ל-update של השורד (הקריאה שבה where.id === SURVIVOR_ID). */
function survivorUpdateData(): Record<string, unknown> {
  const call = mockTx.client.update.mock.calls.find(
    (c) => c[0].where.id === SURVIVOR_ID
  );
  expect(call).toBeDefined();
  return call![0].data;
}

function setSurvivor(channel: string, consentAt: Date | null) {
  mockTx.client.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
    if (where.id === SURVIVOR_ID) return client(SURVIVOR_ID, channel, consentAt);
    if (where.id === DUPLICATE_ID) return client(DUPLICATE_ID, "none", null);
    return null;
  });
}

describe("mergeClients — marketingConsentAt (משימה 18.5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransaction.mockImplementation(async (fn: (tx: typeof mockTx) => unknown) => fn(mockTx));
    mockTx.client.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
      id: where.id,
      ...data,
    }));
    mockTx.clientTag.deleteMany.mockResolvedValue({ count: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("בלי marketingConsentChannel ב-resolved → החותמת לא מתאפסת (לא ב-data)", async () => {
    setSurvivor("whatsapp", CONSENT_AT);

    await mergeClients(SURVIVOR_ID, DUPLICATE_ID, baseResolved());

    const data = survivorUpdateData();
    expect(data).not.toHaveProperty("marketingConsentAt");
    expect(data).not.toHaveProperty("marketingConsentChannel");
  });

  it("ערוץ זהה לשורד → אין שינוי בערוץ ובחותמת", async () => {
    setSurvivor("whatsapp", CONSENT_AT);

    await mergeClients(
      SURVIVOR_ID,
      DUPLICATE_ID,
      baseResolved({ marketingConsentChannel: "whatsapp" })
    );

    const data = survivorUpdateData();
    expect(data).not.toHaveProperty("marketingConsentAt");
    expect(data).not.toHaveProperty("marketingConsentChannel");
  });

  it("שינוי ל-none → ערוץ none וחותמת null", async () => {
    setSurvivor("whatsapp", CONSENT_AT);

    await mergeClients(
      SURVIVOR_ID,
      DUPLICATE_ID,
      baseResolved({ marketingConsentChannel: "none" })
    );

    const data = survivorUpdateData();
    expect(data.marketingConsentChannel).toBe("none");
    expect(data.marketingConsentAt).toBeNull();
  });

  it("שינוי לערוץ אחר (none → landing_page) → חותמת תאריך חדשה", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T11:00:00.000Z"));
    setSurvivor("none", null);

    await mergeClients(
      SURVIVOR_ID,
      DUPLICATE_ID,
      baseResolved({ marketingConsentChannel: "landing_page" })
    );

    const data = survivorUpdateData();
    expect(data.marketingConsentChannel).toBe("landing_page");
    expect(data.marketingConsentAt).toEqual(new Date("2026-12-03T11:00:00.000Z"));
  });

  it("שינוי בין שני ערוצים לא-none (whatsapp → sms) → חותמת תאריך חדשה", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T12:00:00.000Z"));
    setSurvivor("whatsapp", CONSENT_AT);

    await mergeClients(
      SURVIVOR_ID,
      DUPLICATE_ID,
      baseResolved({ marketingConsentChannel: "sms" })
    );

    const data = survivorUpdateData();
    expect(data.marketingConsentChannel).toBe("sms");
    expect(data.marketingConsentAt).toEqual(new Date("2026-12-03T12:00:00.000Z"));
  });

  it("הכפול מקבל ארכוב (status/archivedAt) בלבד, ללא נגיעה בהסכמה", async () => {
    setSurvivor("whatsapp", CONSENT_AT);

    await mergeClients(SURVIVOR_ID, DUPLICATE_ID, baseResolved());

    const dupCall = mockTx.client.update.mock.calls.find(
      (c) => c[0].where.id === DUPLICATE_ID
    );
    expect(dupCall).toBeDefined();
    expect(dupCall![0].data.status).toBe("archived");
    expect(dupCall![0].data).not.toHaveProperty("marketingConsentAt");
    expect(dupCall![0].data).not.toHaveProperty("marketingConsentChannel");
  });
});
