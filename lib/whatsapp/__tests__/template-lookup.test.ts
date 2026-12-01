/**
 * lib/whatsapp/__tests__/template-lookup.test.ts
 * Task 14.2 — בדיקות ל-getTemplateByName (template-lookup.ts)
 *
 * Prisma ממוקה לחלוטין — אין גישה אמיתית ל-DB.
 *
 * בדיקות:
 *  1. מסלול רגיל: מחזיר את רשומת התבנית שנמצאה
 *  2. תבנית לא קיימת: מחזיר null ללא warn
 *  3. P2022 (עמודה חסרה): מחזיר null, נרשם console.warn ללא שם התבנית (ללא PII)
 *  4. שגיאה אחרת: מועברת הלאה (throw) ולא נבלעת
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/template-lookup.test.ts`
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const { mockFindUnique } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    whatsAppTemplate: {
      findUnique: mockFindUnique,
    },
  },
}));

import { getTemplateByName } from "@/lib/whatsapp/template-lookup";

// שגיאת Prisma מדומה: מספיק שיש לה שדה code (כך Prisma חושף קודי שגיאה)
function prismaError(code: string): Error & { code: string } {
  const err = new Error(`Invalid prisma invocation (${code})`) as Error & {
    code: string;
  };
  err.code = code;
  return err;
}

const TEMPLATE_NAME = "reminder_24h_he";

describe("getTemplateByName", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockFindUnique.mockReset();
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("מסלול רגיל: מחזיר את התבנית שנמצאה לפי name", async () => {
    const row = {
      id: "tpl_1",
      name: TEMPLATE_NAME,
      approvalStatus: "APPROVED",
      contentSid: "HX0000000000000000000000000000000000",
    };
    mockFindUnique.mockResolvedValueOnce(row);

    const result = await getTemplateByName(TEMPLATE_NAME);

    expect(result).toEqual(row);
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { name: TEMPLATE_NAME },
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("תבנית שלא קיימת: מחזיר null ללא אזהרה", async () => {
    mockFindUnique.mockResolvedValueOnce(null);

    const result = await getTemplateByName("missing_template");

    expect(result).toBeNull();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("P2022 (עמודה חסרה): מחזיר null ומדווח ב-console.warn ללא PII", async () => {
    mockFindUnique.mockRejectedValueOnce(prismaError("P2022"));

    const result = await getTemplateByName(TEMPLATE_NAME);

    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const message = String(warnSpy.mock.calls[0][0]);
    expect(message).toContain("P2022");
    // ללא PII / פרטי תבנית בלוג
    expect(message).not.toContain(TEMPLATE_NAME);
  });

  it("שגיאה שאינה P2022: מועברת הלאה ולא נבלעת", async () => {
    mockFindUnique.mockRejectedValueOnce(prismaError("P1001"));

    await expect(getTemplateByName(TEMPLATE_NAME)).rejects.toThrow(
      "P1001",
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
