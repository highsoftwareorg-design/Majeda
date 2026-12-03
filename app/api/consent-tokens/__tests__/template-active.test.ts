/**
 * בדיקות משימה 18.8 — יצירת קישור חתימה רק לתבנית פעילה.
 *
 * כל קריאות ל-Prisma ו-WhatsApp ממוקות — אין גישה אמיתית לבסיס הנתונים ואין שליחה אמיתית.
 *
 * בודק:
 * 1. תבנית לא פעילה (isActive=false) ללא טוקן קיים → 409 בעברית; אין יצירה, אין הודעה, אין שליחה.
 * 2. תבנית לא פעילה עם טוקן קיים בתוקף (existing) → 409 ולא מחזיר את הטוקן.
 * 3. תבנית פעילה → 201 כמו היום (נוצרת רשומה ונשלחת הודעה).
 * 4. תבנית פעילה עם טוקן קיים → 200 existing כמו היום.
 * 5. תבנית לא קיימת → 404 (ולא 409), גם כשיש טוקן קיים.
 * 6. לקוח/ה לא קיימ/ת → 404.
 * 7. ערך isActive חסר/לא בוליאני → 409 (כשל סגור).
 * 8. תבנית לא פעילה בלי כתובת אפליקציה → 409 (לא 500): הכלל נבדק לפני בדיקת הכתובת.
 *
 * הרצה: powershell.exe -NoProfile -Command "npx vitest run app/api/consent-tokens/__tests__/template-active.test.ts; exit $LASTEXITCODE"
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "admin", email: "admin@test" } }),
}));

const {
  mockSignedConsentFindFirst,
  mockSignedConsentCreate,
  mockClientFindUnique,
  mockConsentTemplateFindUnique,
  mockMessageCreate,
  mockSendTemplatedMessage,
} = vi.hoisted(() => ({
  mockSignedConsentFindFirst: vi.fn(),
  mockSignedConsentCreate: vi.fn(),
  mockClientFindUnique: vi.fn(),
  mockConsentTemplateFindUnique: vi.fn(),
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

// ---------------------------------------------------------------------------
// נתוני דמה (סינתטיים בלבד)
// ---------------------------------------------------------------------------

const INACTIVE_MESSAGE = "תבנית ההסכמה אינה פעילה — לא ניתן ליצור קישור חתימה";

const MOCK_CLIENT = {
  id: "client-1",
  firstName: "דנה",
  lastName: "לוי",
  phone: "+972500000000",
};

const ACTIVE_TEMPLATE = {
  id: "template-1",
  name: "טופס הסכמה לדוגמה",
  version: 2,
  isActive: true,
};

const INACTIVE_TEMPLATE = { ...ACTIVE_TEMPLATE, isActive: false };

const EXISTING_CONSENT = {
  id: "sc-existing",
  signingToken: "11111111-2222-3333-4444-555555555555",
  signedAt: null,
};

const CREATED_CONSENT = {
  id: "sc-new",
  signingToken: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  signedAt: null,
};

function makeRequest(body: unknown): import("next/server").NextRequest {
  const { NextRequest } = require("next/server");
  return new NextRequest("http://localhost/api/consent-tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as import("next/server").NextRequest;
}

const BODY = { clientId: "client-1", templateId: "template-1" };

/** לא נקראו: יצירת רשומה, יצירת הודעה, שליחה */
function expectNoWrites() {
  expect(mockSignedConsentCreate).not.toHaveBeenCalled();
  expect(mockMessageCreate).not.toHaveBeenCalled();
  expect(mockSendTemplatedMessage).not.toHaveBeenCalled();
}

// ---------------------------------------------------------------------------
// בדיקות
// ---------------------------------------------------------------------------

describe("POST /api/consent-tokens — תבנית פעילה בלבד (משימה 18.8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

    mockSignedConsentFindFirst.mockResolvedValue(null);
    mockClientFindUnique.mockResolvedValue(MOCK_CLIENT);
    mockConsentTemplateFindUnique.mockResolvedValue(ACTIVE_TEMPLATE);
    mockSignedConsentCreate.mockResolvedValue(CREATED_CONSENT);
    mockMessageCreate.mockResolvedValue({ id: "msg-1" });
    mockSendTemplatedMessage.mockResolvedValue({
      ok: true,
      path: "free_text",
      externalId: "ext-1",
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("תבנית לא פעילה ללא טוקן קיים → 409 עם הודעה בעברית; ללא יצירה ושליחה", async () => {
    mockConsentTemplateFindUnique.mockResolvedValue(INACTIVE_TEMPLATE);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(409);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe(INACTIVE_MESSAGE);
    expect(body).not.toHaveProperty("signingToken");
    expectNoWrites();
  });

  it("תבנית לא פעילה עם טוקן קיים בתוקף → 409 ולא מחזיר את הטוקן הקיים", async () => {
    mockConsentTemplateFindUnique.mockResolvedValue(INACTIVE_TEMPLATE);
    mockSignedConsentFindFirst.mockResolvedValue(EXISTING_CONSENT);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(409);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe(INACTIVE_MESSAGE);
    expect(body).not.toHaveProperty("signingToken");
    expect(body).not.toHaveProperty("signedConsentId");
    expect(body).not.toHaveProperty("existing");
    expectNoWrites();
  });

  it("הבדיקה מתבצעת לפני חיפוש ה-existing (שליפת התבנית קודמת לחיפוש הרשומה)", async () => {
    mockConsentTemplateFindUnique.mockResolvedValue(INACTIVE_TEMPLATE);

    await POST(makeRequest(BODY));

    expect(mockConsentTemplateFindUnique).toHaveBeenCalledOnce();
    expect(mockSignedConsentFindFirst).not.toHaveBeenCalled();
  });

  it("תבנית פעילה ללא טוקן קיים → 201, נוצרת רשומה ונשלחת הודעה (כמו היום)", async () => {
    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    const createdToken = mockSignedConsentCreate.mock.calls[0][0].data.signingToken;
    expect(body.signingToken).toBe(createdToken);
    expect(body.signedConsentId).toBe(CREATED_CONSENT.id);
    expect(mockSignedConsentCreate).toHaveBeenCalledOnce();
    expect(mockMessageCreate).toHaveBeenCalledOnce();
    expect(mockSendTemplatedMessage).toHaveBeenCalledOnce();
  });

  it("תבנית פעילה עם טוקן קיים → 200 existing:true כמו היום", async () => {
    mockSignedConsentFindFirst.mockResolvedValue(EXISTING_CONSENT);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.existing).toBe(true);
    expect(body.signingToken).toBe(EXISTING_CONSENT.signingToken);
    expect(mockSignedConsentCreate).not.toHaveBeenCalled();
  });

  it("תבנית לא קיימת → 404 (ולא 409), גם כשיש טוקן קיים", async () => {
    mockConsentTemplateFindUnique.mockResolvedValue(null);
    mockSignedConsentFindFirst.mockResolvedValue(EXISTING_CONSENT);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe("תבנית הסכמה לא נמצאה");
    expectNoWrites();
  });

  it("לקוח/ה לא קיימ/ת → 404 (ולא 409)", async () => {
    mockClientFindUnique.mockResolvedValue(null);
    mockConsentTemplateFindUnique.mockResolvedValue(INACTIVE_TEMPLATE);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe("לקוח/ה לא נמצאו");
    expectNoWrites();
  });

  it("isActive חסר (לא בוליאני) → 409 (כשל סגור)", async () => {
    mockConsentTemplateFindUnique.mockResolvedValue({
      id: "template-1",
      version: 2,
    });

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(409);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe(INACTIVE_MESSAGE);
    expectNoWrites();
  });

  it("תבנית לא פעילה בלי כתובת אפליקציה → 409 ולא 500 (הכלל נבדק לפני כתובת)", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    mockConsentTemplateFindUnique.mockResolvedValue(INACTIVE_TEMPLATE);

    const res = await POST(makeRequest(BODY));

    expect(res.status).toBe(409);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe(INACTIVE_MESSAGE);
    expectNoWrites();
  });
});
