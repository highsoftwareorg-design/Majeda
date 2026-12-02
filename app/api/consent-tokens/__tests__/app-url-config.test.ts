/**
 * בדיקות כתובת האפליקציה לקישור החתימה — משימה 17.2 (D7).
 *
 * בודק:
 * 1. אין NEXT_PUBLIC_APP_URL ואין NEXT_PUBLIC_SITE_URL → 500, ללא יצירת SignedConsent / Message / שליחה.
 * 2. ערך ריק או רווחים בלבד נחשב כחסר → 500.
 * 3. רק NEXT_PUBLIC_SITE_URL מוגדר → 201 והקישור משתמש בו.
 * 4. שני המשתנים מוגדרים → NEXT_PUBLIC_APP_URL קודם.
 * 5. סלאש סופי מוסר (אין "//sign").
 * 6. לעולם לא נבנה קישור ל-localhost.
 * 7. מסלול ה-existing (טוקן קיים) לא מושפע מחוסר הכתובת — מחזיר 200 כמו קודם.
 *
 * כל קריאות ל-Prisma ו-WhatsApp ממוקות. הרצה: `npx vitest run app/api/consent-tokens/__tests__/app-url-config.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "admin", email: "admin@test" } }),
}));

const {
  mockSignedConsentFindFirst,
  mockClientFindUnique,
  mockConsentTemplateFindUnique,
  mockSignedConsentCreate,
  mockMessageCreate,
  mockSendTemplatedMessage,
} = vi.hoisted(() => ({
  mockSignedConsentFindFirst: vi.fn(),
  mockClientFindUnique: vi.fn(),
  mockConsentTemplateFindUnique: vi.fn(),
  mockSignedConsentCreate: vi.fn(),
  mockMessageCreate: vi.fn(),
  mockSendTemplatedMessage: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextRequest: class {
    constructor(public url: string, public init: RequestInit = {}) {}
    async json() {
      return JSON.parse((this.init.body as string) ?? "{}");
    }
  },
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    signedConsent: {
      findFirst: mockSignedConsentFindFirst,
      create: mockSignedConsentCreate,
    },
    client: {
      findUnique: mockClientFindUnique,
    },
    consentTemplate: {
      findUnique: mockConsentTemplateFindUnique,
    },
    message: {
      create: mockMessageCreate,
    },
  },
}));

vi.mock("@/lib/whatsapp/send-with-template", () => ({
  sendTemplatedMessage: mockSendTemplatedMessage,
}));

import { POST } from "@/app/api/consent-tokens/route";

const MOCK_CLIENT = {
  id: "client-1",
  firstName: "שרה",
  lastName: "כהן",
  phone: "+972501234567",
};

const MOCK_TEMPLATE = { id: "template-1", version: 1, isActive: true };

const MOCK_SIGNED_CONSENT = {
  id: "sc-1",
  signingToken: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  signedAt: null,
};

const MOCK_MESSAGE = { id: "msg-1" };

function makeRequest(body: unknown): import("next/server").NextRequest {
  const { NextRequest } = require("next/server");
  return new NextRequest("http://localhost/api/consent-tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as import("next/server").NextRequest;
}

/** מסיר את שני משתני הכתובת לגמרי (לא רק ריקים); שחזור ב-afterEach */
const savedEnv = { app: process.env.NEXT_PUBLIC_APP_URL, site: process.env.NEXT_PUBLIC_SITE_URL };
function unsetSiteUrls() {
  delete process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.NEXT_PUBLIC_SITE_URL;
}

/** הטוקן שהמסלול יצר (UUID אקראי) — נלקח מ-signedConsent.create */
function createdToken(): string {
  return mockSignedConsentCreate.mock.calls[0][0].data.signingToken as string;
}

/** מחזיר את ה-signingUrl שנשלח לעזר השליחה (מוק) */
function sentSigningUrl(): string {
  return mockSendTemplatedMessage.mock.calls[0][0].values.signingUrl as string;
}

describe("POST /api/consent-tokens — כתובת האפליקציה (משימה 17.2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();

    mockSignedConsentFindFirst.mockResolvedValue(null);
    mockClientFindUnique.mockResolvedValue(MOCK_CLIENT);
    mockConsentTemplateFindUnique.mockResolvedValue(MOCK_TEMPLATE);
    mockSignedConsentCreate.mockResolvedValue(MOCK_SIGNED_CONSENT);
    mockMessageCreate.mockResolvedValue(MOCK_MESSAGE);
    mockSendTemplatedMessage.mockResolvedValue({ ok: true, path: "free_text", externalId: "ext-1" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    if (savedEnv.app === undefined) delete process.env.NEXT_PUBLIC_APP_URL; else process.env.NEXT_PUBLIC_APP_URL = savedEnv.app;
    if (savedEnv.site === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = savedEnv.site;
  });

  const BODY = { clientId: "client-1", templateId: "template-1" };

  it("אין כתובת כלל → 500 עם הודעה ברורה, ללא יצירת רשומות ו-ללא שליחה", async () => {
    unsetSiteUrls();

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, string>;
    expect(body.error).toContain("NEXT_PUBLIC_APP_URL");
    expect(mockSignedConsentCreate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("ערך ריק או רווחים בלבד נחשבים כחסרים → 500", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "   ");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(500);
    expect(mockSignedConsentCreate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("רק NEXT_PUBLIC_SITE_URL מוגדר → 201 והקישור משתמש בו", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example.test");

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(201);
    expect(sentSigningUrl()).toBe(`https://site.example.test/sign/${createdToken()}`);
  });

  it("שני המשתנים מוגדרים → NEXT_PUBLIC_APP_URL קודם", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example.test");

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(201);
    expect(sentSigningUrl()).toBe(`https://app.example.test/sign/${createdToken()}`);
  });

  it("סלאש סופי בכתובת מוסר — אין '//sign' בקישור", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test///");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(201);
    expect(sentSigningUrl()).toBe(`https://app.example.test/sign/${createdToken()}`);
    expect(sentSigningUrl()).not.toContain("//sign");
  });

  it("לעולם לא נבנה קישור ל-localhost כשהכתובת מוגדרת", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

    await POST(makeRequest(BODY));

    expect(sentSigningUrl()).not.toContain("localhost");
    const content = mockMessageCreate.mock.calls[0][0].data.content as Record<string, string>;
    expect(content.signingUrl).not.toContain("localhost");
  });

  it("מסלול existing (טוקן קיים בתוקף) אינו מושפע מחוסר כתובת → 200 כרגיל", async () => {
    unsetSiteUrls();
    mockSignedConsentFindFirst.mockResolvedValue(MOCK_SIGNED_CONSENT);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.existing).toBe(true);
    expect(body.signingToken).toBe(MOCK_SIGNED_CONSENT.signingToken);
    expect(mockSignedConsentCreate).not.toHaveBeenCalled();
    expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
  });
});
