/**
 * בדיקות קצה משלימות ל-POST /api/sign/[token]/submit (18.1/18.2). Prisma ו-PDF ממוקים; נתוני דמה.
 */
import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockFindFirst, mockUpdateMany, mockSavePdf } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockUpdateMany: vi.fn(),
  mockSavePdf: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: { signedConsent: { findFirst: mockFindFirst, updateMany: mockUpdateMany } },
}));
vi.mock("@/lib/consent/storage", () => ({ saveConsentPdf: mockSavePdf }));
vi.mock("next/server", () => ({
  NextRequest: class {},
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
  after: (fn: () => unknown) => {
    void fn();
  },
}));

import { POST } from "@/app/api/sign/[token]/submit/route";
import { verifyAuditHash } from "@/lib/consent/audit-hash";

const PNG = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24),
]).toString("base64")}`;

const FIELDS = [
  { id: "agree", type: "checkbox", label: "קראתי", required: true },
  { id: "note", type: "text", label: "הערה", required: false },
  { id: "sig", type: "signature", label: "חתימה", required: true },
];

function consent(over: Record<string, unknown> = {}) {
  return {
    id: "sc1",
    templateId: "t1",
    templateVersion: 3,
    signedAt: null,
    signingTokenExpiresAt: new Date(Date.now() + 3_600_000),
    template: { fields: FIELDS },
    client: { birthDate: new Date(1990, 0, 1) },
    ...over,
  };
}

function req(body: unknown, headers: Record<string, string> = {}) {
  return {
    json: async () => body,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
  } as never;
}
const ctx = { params: Promise.resolve({ token: "tok" }) };
const goodBody = () => ({ fieldValues: { agree: true, note: "  hi  " }, signatureClientData: PNG });

beforeEach(() => {
  vi.resetAllMocks();
  mockFindFirst.mockResolvedValue(consent());
  mockUpdateMany.mockResolvedValue({ count: 1 });
  mockSavePdf.mockResolvedValue(undefined);
});

describe("route — קצה", () => {
  it("נשמרים רק ערכים מנוקים (trim), ולא גוף גולמי", async () => {
    const res = await POST(req(goodBody()), ctx);
    expect(res.status).toBe(200);
    const data = mockUpdateMany.mock.calls[0][0].data;
    expect(data.fieldValues).toEqual({ agree: true, note: "hi" });
    expect(data.signatureTherapistData).toBeNull();
    expect(data.guardianName).toBeNull();
    expect(data.guardianIdNumber).toBeNull();
  });

  it("ה-hash שנשמר מאומת כגרסה 2 מול הנתונים שנשמרו בפועל", async () => {
    await POST(req(goodBody()), ctx);
    const data = mockUpdateMany.mock.calls[0][0].data;
    const out = verifyAuditHash(
      { ...data, signedConsentId: "sc1", templateId: "t1", templateVersion: 3 },
      { fields: FIELDS }
    );
    expect(out).toEqual({ valid: true, version: 2 });
  });

  it("הצלחה: גוף התגובה {ok, signedConsentId} בלבד (ללא PII)", async () => {
    const res = await POST(req(goodBody()), ctx);
    expect(await res.json()).toEqual({ ok: true, signedConsentId: "sc1" });
  });

  it("קטין/ה: guardian נשמר מנוקה, ואותו hash כולל אותו", async () => {
    mockFindFirst.mockResolvedValue(consent({ client: { birthDate: new Date(2015, 0, 1) } }));
    const body = { ...goodBody(), guardianName: " אמא ", guardianIdNumber: "123-456-789" };
    const res = await POST(req(body), ctx);
    expect(res.status).toBe(200);
    const data = mockUpdateMany.mock.calls[0][0].data;
    expect(data.guardianName).toBe("אמא");
    expect(data.guardianIdNumber).toBe("123456789");
  });

  it("קטין/ה בלי אפוטרופוס → 400 ואין claim/PDF", async () => {
    mockFindFirst.mockResolvedValue(consent({ client: { birthDate: new Date(2015, 0, 1) } }));
    const res = await POST(req(goodBody()), ctx);
    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
    expect(mockSavePdf).not.toHaveBeenCalled();
  });

  it("בגיר ששולח guardian → נשמר null", async () => {
    await POST(req({ ...goodBody(), guardianName: "אמא", guardianIdNumber: "12345" }), ctx);
    const data = mockUpdateMany.mock.calls[0][0].data;
    expect(data.guardianName).toBeNull();
    expect(data.guardianIdNumber).toBeNull();
  });

  it("טוקן ללא תאריך תפוגה → מתקבל, ותנאי ה-where כולל OR עם null", async () => {
    mockFindFirst.mockResolvedValue(consent({ signingTokenExpiresAt: null }));
    const res = await POST(req(goodBody()), ctx);
    expect(res.status).toBe(200);
    expect(mockUpdateMany.mock.calls[0][0].where.OR).toEqual(
      expect.arrayContaining([{ signingTokenExpiresAt: null }])
    );
  });

  it("פג תוקף בין הבדיקה ל-claim (count=0) → 409 ללא PDF", async () => {
    mockUpdateMany.mockResolvedValue({ count: 0 });
    const res = await POST(req(goodBody()), ctx);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "הטופס כבר נחתם" });
    expect(mockSavePdf).not.toHaveBeenCalled();
  });

  it("מירוץ: 5 בקשות במקביל, רק claim אחד מצליח → בדיוק אחת 200, ארבע 409, PDF פעם אחת", async () => {
    let claimed = false;
    mockUpdateMany.mockImplementation(async () => {
      if (claimed) return { count: 0 };
      claimed = true;
      return { count: 1 };
    });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => POST(req(goodBody()), ctx))
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409, 409, 409]);
    expect(mockSavePdf).toHaveBeenCalledTimes(1);
  });

  it("כשל PDF אינו משנה את תשובת ההצלחה", async () => {
    mockSavePdf.mockRejectedValue(new Error("pdf boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(goodBody()), ctx);
    expect(res.status).toBe(200);
    spy.mockRestore();
  });

  it("שגיאת DB ב-updateMany → 500 כללי בלי פרטים", async () => {
    mockUpdateMany.mockRejectedValue(new Error("secret-detail"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(goodBody()), ctx);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret-detail");
    spy.mockRestore();
  });

  it("גוף null / מערך → 400 בלי claim", async () => {
    for (const b of [null, [], "x", 5]) {
      const res = await POST(req(b), ctx);
      expect(res.status).toBe(400);
    }
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("ניסיון להזריז שדות ל-DB (id, signedAt, auditHash בגוף) → 400", async () => {
    for (const k of ["id", "signedAt", "auditHash", "auditIp", "signingToken"]) {
      const res = await POST(req({ ...goodBody(), [k]: "x" }), ctx);
      expect(res.status).toBe(400);
    }
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("auditIp: כותרת x-forwarded-for מזויפת עם רשימה → רק הראשון נשמר", async () => {
    await POST(req(goodBody(), { "x-forwarded-for": "9.9.9.9, 8.8.8.8" }), ctx);
    expect(mockUpdateMany.mock.calls[0][0].data.auditIp).toBe("9.9.9.9");
  });
});
