/**
 * בדיקות API לנקודת קצה POST /api/sign/[token]/submit — משימה 7.7 (FR-CF-07), עודכן ב-18.1 וב-18.2.
 *
 * כל קריאות ל-Prisma ממוקות — אין גישה אמיתית לבסיס הנתונים. אין קריאה לאחסון PDF אמיתי.
 *
 * בודק:
 * 1. POST תקין → prisma.signedConsent.updateMany נקרא עם signedAt, auditHash, fieldValues.
 * 2. auditHash (גרסה 2) הוא SHA-256 — 64 תווים hex, ומאומת מול השורה שנשמרה.
 * 3. POST שני עם אותו טוקן (signedAt כבר מוגדר) → 410.
 * 4. אין צורך ב-cookie (OTP מדולג) — הנקודת קצה עובדת ללא cookie.
 * 5. טוקן לא נמצא → 410.
 * 6. טוקן פג תוקף → 410.
 * 7. auditIp נלקח מהכותרות (18.2: x-vercel-forwarded-for קודם, אחר כך האיבר הראשון של x-forwarded-for).
 * 8. auditDevice נלקח מה-header user-agent, חתוך ל-300 תווים.
 * 9. (18.1) כשל ולידציה → 400 בעברית; updateMany ו-saveConsentPdf לא נקראים.
 * 10. (18.1) חתימת מטפלת בגוף → 400; JSON שבור → 400.
 * 11. (18.2) חתימה אטומית: where כולל id, signingToken, signedAt:null ותפוגה; count=0 → 409 ללא PDF.
 * 12. (18.2) שתי בקשות מקבילות עם אותו טוקן → אחת 200 ואחת 409; PDF נוצר פעם אחת.
 *
 * הרצה: `npx vitest run app/api/sign/__tests__/`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";
import { computeAuditHash, verifyAuditHash } from "@/lib/consent/audit-hash";

// ---------------------------------------------------------------------------
// מוקים — חייבים לפני ה-imports של המודולים הממוקים
// ---------------------------------------------------------------------------

const { mockFindFirst, mockUpdateMany, mockSaveConsentPdf } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockUpdateMany: vi.fn(),
  mockSaveConsentPdf: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    signedConsent: {
      findFirst: mockFindFirst,
      updateMany: mockUpdateMany,
    },
  },
}));

vi.mock("@/lib/consent/storage", () => ({
  saveConsentPdf: mockSaveConsentPdf,
}));

vi.mock("next/server", () => ({
  NextRequest: class {
    url: string;
    _body: string;
    _headers: Record<string, string>;

    constructor(
      url: string,
      init: { method?: string; body?: string; headers?: Record<string, string> } = {}
    ) {
      this.url = url;
      this._body = init.body ?? "{}";
      this._headers = init.headers ?? {};
    }

    async json() {
      return JSON.parse(this._body);
    }

    headers = {
      get: (key: string): string | null => {
        const lowerKey = key.toLowerCase();
        const entry = Object.entries(this._headers).find(
          ([k]) => k.toLowerCase() === lowerKey
        );
        return entry ? entry[1] : null;
      },
    };
  },
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
  // `after()` של Next — בבדיקה מריץ את ה-callback מיד (ללא המתנה לתגובה).
  after: (fn: () => unknown) => {
    void fn();
  },
}));

// ---------------------------------------------------------------------------
// Import handler after mocks
// ---------------------------------------------------------------------------

import { POST } from "@/app/api/sign/[token]/submit/route";

// ---------------------------------------------------------------------------
// נתוני עזר (דמה בלבד)
// ---------------------------------------------------------------------------

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

/** PNG חוקי מינימלי: חתימת PNG + תוכן ריק (דמה) */
const VALID_PNG = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24),
]).toString("base64")}`;

const TEMPLATE_FIELDS = [
  { id: "name", type: "text", label: "שם", required: true },
  { id: "agree", type: "checkbox", label: "קראתי והבנתי", required: true },
  { id: "sig", type: "signature", label: "חתימה", required: true },
];

const MOCK_CONSENT = {
  id: "sc-1",
  clientId: "client-1",
  templateId: "tpl-1",
  templateVersion: 3,
  signingToken: "test-token-123",
  signingTokenExpiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000), // 72 שעות קדימה
  signedAt: null,
  fieldValues: null,
  template: { fields: TEMPLATE_FIELDS },
  client: { birthDate: new Date(1990, 4, 10) },
};

/** גוף בקשה תקין לתבנית MOCK_CONSENT */
const VALID_PAYLOAD = {
  fieldValues: { name: "שרה", agree: true },
  signatureClientData: VALID_PNG,
};

/** יוצר NextRequest מדומה */
function makeRequest(
  token: string,
  body: unknown,
  headers: Record<string, string> = {},
  rawBody?: string
): {
  req: import("next/server").NextRequest;
  contextParams: { params: Promise<{ token: string }> };
} {
  const { NextRequest } = require("next/server");
  const req = new NextRequest(`http://localhost/api/sign/${token}/submit`, {
    method: "POST",
    body: rawBody ?? JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  }) as import("next/server").NextRequest;

  const contextParams = { params: Promise.resolve({ token }) };
  return { req, contextParams };
}

// ---------------------------------------------------------------------------
// בדיקות
// ---------------------------------------------------------------------------

describe("POST /api/sign/[token]/submit", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // ברירת מחדל: consent קיים ולא חתום; החתימה נתפסת בהצלחה
    mockFindFirst.mockResolvedValue(MOCK_CONSENT);
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockSaveConsentPdf.mockResolvedValue(undefined);
  });

  // ---- בדיקה 1: POST תקין → updateMany נקרא עם signedAt, auditHash, fieldValues ----

  it("POST תקין → prisma.signedConsent.updateMany נקרא עם signedAt מוגדר, auditHash לא null, fieldValues נשמרים", async () => {
    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD);
    const res = await POST(req, contextParams);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.signedConsentId).toBe(MOCK_CONSENT.id);

    expect(mockUpdateMany).toHaveBeenCalledOnce();
    const callData = mockUpdateMany.mock.calls[0][0].data;

    // signedAt מוגדר (Date)
    expect(callData.signedAt).toBeInstanceOf(Date);

    // auditHash לא null ואינו מחרוזת ריקה
    expect(callData.auditHash).toBeTruthy();
    expect(typeof callData.auditHash).toBe("string");

    // fieldValues נשמרים
    expect(callData.fieldValues).toEqual(VALID_PAYLOAD.fieldValues);

    // חתימת מטפלת אינה נאספת במסלול הציבורי
    expect(callData.signatureTherapistData).toBeNull();
  });

  // ---- בדיקה 2: auditHash (גרסה 2) הוא SHA-256 — 64 תווים hex, ומאומת מול השורה ----

  it("auditHash הוא מחרוזת SHA-256 של 64 תווים hex ומאומת כגרסה 2 מול השורה שנשמרה", async () => {
    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD);
    await POST(req, contextParams);

    expect(mockUpdateMany).toHaveBeenCalledOnce();
    const callData = mockUpdateMany.mock.calls[0][0].data;

    // פורמט SHA-256
    expect(callData.auditHash).toMatch(SHA256_HEX_REGEX);

    // חישוב מחדש מהערכים שנשמרו (גרסה 2) — חייב להתאים
    const expected = computeAuditHash({
      signedConsentId: "sc-1",
      templateId: "tpl-1",
      templateVersion: 3,
      templateFields: TEMPLATE_FIELDS,
      fieldValues: callData.fieldValues,
      signatureClientData: callData.signatureClientData,
      signatureTherapistData: null,
      guardianName: null,
      guardianIdNumber: null,
      signedAt: callData.signedAt,
    });
    expect(callData.auditHash).toBe(expected.hash);
    expect(expected.version).toBe(2);

    // אימות מול השורה כפי שהייתה נשמרת ב-DB
    const verified = verifyAuditHash(
      {
        signedConsentId: "sc-1",
        templateId: "tpl-1",
        templateVersion: 3,
        fieldValues: callData.fieldValues,
        signatureClientData: callData.signatureClientData,
        signatureTherapistData: null,
        guardianName: null,
        guardianIdNumber: null,
        signedAt: callData.signedAt,
        auditHash: callData.auditHash,
      },
      { fields: TEMPLATE_FIELDS }
    );
    expect(verified).toEqual({ valid: true, version: 2 });
  });

  // ---- בדיקה 3: POST שני עם אותו טוקן (signedAt כבר מוגדר) → 410 ----

  it("POST שני עם אותו טוקן — signedAt כבר מוגדר → 410", async () => {
    // מדמה consent שכבר נחתם
    mockFindFirst.mockResolvedValue({
      ...MOCK_CONSENT,
      signedAt: new Date("2026-01-01T12:00:00Z"),
    });

    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD);

    const res = await POST(req, contextParams);

    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.error).toBeTruthy();

    // updateMany לא נקרא
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  // ---- בדיקה 4: הנקודת קצה עובדת ללא cookie (OTP מדולג) ----

  it("הנקודת קצה מחזירה 200 ללא cookie — OTP לא נדרש", async () => {
    // בקשה ללא כל header של cookie
    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD, {});
    const res = await POST(req, contextParams);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  // ---- בדיקה 5: טוקן לא נמצא → 410 ----

  it("טוקן לא נמצא — findFirst מחזיר null → 410", async () => {
    mockFindFirst.mockResolvedValue(null);

    const { req, contextParams } = makeRequest("nonexistent-token", VALID_PAYLOAD);

    const res = await POST(req, contextParams);

    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.error).toBeTruthy();

    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  // ---- בדיקה 6: טוקן פג תוקף → 410 ----

  it("signingTokenExpiresAt בעבר → 410 (טוקן פג תוקף)", async () => {
    mockFindFirst.mockResolvedValue({
      ...MOCK_CONSENT,
      signingTokenExpiresAt: new Date(Date.now() - 1000), // שנייה בעבר
    });

    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD);

    const res = await POST(req, contextParams);

    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.error).toBeTruthy();

    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  // ---- בדיקה 7: auditIp נלקח מהכותרות (18.2) ----

  it("auditIp נלקח מה-header x-forwarded-for (האיבר הראשון)", async () => {
    const { req, contextParams } = makeRequest(
      "test-token-123",
      VALID_PAYLOAD,
      { "x-forwarded-for": "203.0.113.42, 10.0.0.1" }
    );

    await POST(req, contextParams);

    expect(mockUpdateMany).toHaveBeenCalledOnce();
    const callData = mockUpdateMany.mock.calls[0][0].data;
    expect(callData.auditIp).toBe("203.0.113.42");
  });

  it("x-vercel-forwarded-for גובר על x-forwarded-for", async () => {
    const { req, contextParams } = makeRequest(
      "test-token-123",
      VALID_PAYLOAD,
      {
        "x-vercel-forwarded-for": "198.51.100.7",
        "x-forwarded-for": "203.0.113.42",
      }
    );

    await POST(req, contextParams);

    const callData = mockUpdateMany.mock.calls[0][0].data;
    expect(callData.auditIp).toBe("198.51.100.7");
  });

  it("כותרת IP לא תקינה → auditIp = null", async () => {
    const { req, contextParams } = makeRequest(
      "test-token-123",
      VALID_PAYLOAD,
      { "x-forwarded-for": "not-an-ip" }
    );

    await POST(req, contextParams);

    const callData = mockUpdateMany.mock.calls[0][0].data;
    expect(callData.auditIp).toBeNull();
  });

  // ---- בדיקה 8: auditDevice נלקח מ-user-agent, חתוך ל-300 ----

  it("auditDevice נלקח מה-header user-agent", async () => {
    const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)";

    const { req, contextParams } = makeRequest(
      "test-token-123",
      VALID_PAYLOAD,
      { "user-agent": ua }
    );

    await POST(req, contextParams);

    expect(mockUpdateMany).toHaveBeenCalledOnce();
    const callData = mockUpdateMany.mock.calls[0][0].data;
    expect(callData.auditDevice).toBe(ua);
  });

  it("auditDevice חתוך ל-300 תווים", async () => {
    const longUa = "a".repeat(500);

    const { req, contextParams } = makeRequest(
      "test-token-123",
      VALID_PAYLOAD,
      { "user-agent": longUa }
    );

    await POST(req, contextParams);

    const callData = mockUpdateMany.mock.calls[0][0].data;
    expect(callData.auditDevice).toHaveLength(300);
  });

  // ---- בדיקה 9 (18.1): כשל ולידציה → 400, בלי כתיבה ובלי PDF ----

  it("כשל ולידציה (checkbox חובה לא מסומן) → 400 בעברית, updateMany ו-saveConsentPdf לא נקראים", async () => {
    const { req, contextParams } = makeRequest("test-token-123", {
      fieldValues: { name: "שרה", agree: false },
      signatureClientData: VALID_PNG,
    });

    const res = await POST(req, contextParams);

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("יש לסמן את כל סעיפי ההסכמה החובה");
    expect(mockUpdateMany).not.toHaveBeenCalled();
    expect(mockSaveConsentPdf).not.toHaveBeenCalled();
  });

  it("חתימה בפורמט לא חוקי (JPEG) → 400, updateMany לא נקרא", async () => {
    const { req, contextParams } = makeRequest("test-token-123", {
      fieldValues: { name: "שרה", agree: true },
      signatureClientData: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    });

    const res = await POST(req, contextParams);

    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("חתימת מטפלת בגוף הבקשה (מסלול ציבורי) → 400, updateMany לא נקרא", async () => {
    const { req, contextParams } = makeRequest("test-token-123", {
      ...VALID_PAYLOAD,
      signatureTherapistData: VALID_PNG,
    });

    const res = await POST(req, contextParams);

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("בקשה לא תקינה");
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("גוף JSON שבור → 400, updateMany לא נקרא", async () => {
    const { req, contextParams } = makeRequest(
      "test-token-123",
      undefined,
      {},
      "{not json"
    );

    const res = await POST(req, contextParams);

    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("טוקן לא נמצא נבדק לפני הולידציה (410 ולא 400 גם לגוף לא תקין)", async () => {
    mockFindFirst.mockResolvedValue(null);

    const { req, contextParams } = makeRequest("nonexistent-token", {
      signatureTherapistData: VALID_PNG,
    });

    const res = await POST(req, contextParams);

    expect(res.status).toBe(410);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  // ---- בדיקה 11 (18.2): חתימה אטומית ----

  it("updateMany נקרא עם id, signingToken, signedAt:null ותנאי תפוגה", async () => {
    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD);
    await POST(req, contextParams);

    expect(mockUpdateMany).toHaveBeenCalledOnce();
    const where = mockUpdateMany.mock.calls[0][0].where;
    expect(where.id).toBe("sc-1");
    expect(where.signingToken).toBe("test-token-123");
    expect(where.signedAt).toBeNull();
    expect(where.OR).toEqual([
      { signingTokenExpiresAt: null },
      { signingTokenExpiresAt: { gt: expect.any(Date) } },
    ]);
  });

  it("count=0 (נתפס כבר) → 409 בעברית, ללא PDF", async () => {
    mockUpdateMany.mockResolvedValue({ count: 0 });

    const { req, contextParams } = makeRequest("test-token-123", VALID_PAYLOAD);
    const res = await POST(req, contextParams);

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("הטופס כבר נחתם");
    expect(mockSaveConsentPdf).not.toHaveBeenCalled();
  });

  // ---- בדיקה 12 (18.2): שתי בקשות מקבילות עם אותו טוקן ----

  it("שתי בקשות מקבילות עם אותו טוקן → אחת 200 ואחת 409, PDF נוצר פעם אחת", async () => {
    // סימולציית claim: רק הקריאה הראשונה ל-updateMany מצליחה
    let claimed = false;
    mockUpdateMany.mockImplementation(async () => {
      if (!claimed) {
        claimed = true;
        return { count: 1 };
      }
      return { count: 0 };
    });

    const first = makeRequest("test-token-123", VALID_PAYLOAD);
    const second = makeRequest("test-token-123", VALID_PAYLOAD);

    const [resA, resB] = await Promise.all([
      POST(first.req, first.contextParams),
      POST(second.req, second.contextParams),
    ]);

    expect([resA.status, resB.status].sort()).toEqual([200, 409]);
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockSaveConsentPdf).toHaveBeenCalledOnce();
    expect(mockSaveConsentPdf).toHaveBeenCalledWith("sc-1");
  });
});
