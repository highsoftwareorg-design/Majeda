/**
 * בדיקת route לייצוא התורים: נטרול הזרקת נוסחאות בתאי ה-CSV (משימה 18.7).
 * auth ו-Prisma ממוקים; נתוני דמה בלבד.
 *
 * הרצה: `npx vitest run app/api/appointments/export/__tests__/export-neutralize.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockFindMany, mockAuth } = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockAuth: vi.fn(),
}));

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { appointment: { findMany: mockFindMany } } }));

import { GET } from "@/app/api/appointments/export/route";

function call() {
  return GET(
    new Request("http://localhost/api/appointments/export?start=2026-12-01&end=2026-12-02")
  );
}

describe("GET /api/appointments/export — נטרול נוסחאות (18.7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { role: "admin" } });
  });

  it("שם לקוח/ה, טיפול, מטפל/ת וחדר שמתחילים ב-= או @ מנוטרלים; טלפון נשאר", async () => {
    mockFindMany.mockResolvedValue([
      {
        startTime: new Date("2026-12-01T08:00:00.000Z"),
        therapist: "@evil",
        room: "=1+1",
        status: "SCHEDULED",
        client: { firstName: "=cmd|' /C calc'!A0", lastName: "בדיקה", phone: "+972501110099" },
        treatment: { name: "+SUM(1,2)", price: 100 },
      },
    ]);

    const res = await call();
    expect(res.status).toBe(200);
    const text = await res.text();
    const dataLine = text.split("\r\n")[1];

    expect(dataLine).toContain(`"'=cmd|' /C calc'!A0 בדיקה"`);
    expect(dataLine).toContain(`"'+SUM(1,2)"`);
    expect(dataLine).toContain(`"'@evil"`);
    expect(dataLine).toContain(`"'=1+1"`);
    expect(dataLine).toContain(`"+972501110099"`);
    expect(dataLine).not.toContain(`"'+972`);
  });

  it("ללא session → 401; לא אדמין → 403", async () => {
    mockAuth.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(401);
    mockAuth.mockResolvedValueOnce({ user: { role: "therapist" } });
    expect((await call()).status).toBe(403);
  });
});
