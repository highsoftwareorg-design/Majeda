/**
 * lib/whatsapp/__tests__/template-lookup-helpers.test.ts
 * Task 14.3 — בדיקות ל-getTemplateById ו-listTemplatesWithContentSid (הרחבת template-lookup.ts).
 * Prisma ממוקה; אין DB אמיתי.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const { mockFindUnique, mockFindMany } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockFindMany: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    whatsAppTemplate: {
      findUnique: mockFindUnique,
      findMany: mockFindMany,
    },
  },
}));

import {
  getTemplateById,
  listTemplatesWithContentSid,
} from "@/lib/whatsapp/template-lookup";

function prismaError(code: string): Error & { code: string } {
  const err = new Error(`Invalid prisma invocation (${code})`) as Error & { code: string };
  err.code = code;
  return err;
}

describe("getTemplateById", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockFindUnique.mockReset();
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("מחזיר את התבנית שנמצאה לפי id", async () => {
    mockFindUnique.mockResolvedValueOnce({ id: "tpl-1", name: "promo_general" });
    const result = await getTemplateById("tpl-1");
    expect(result).toEqual({ id: "tpl-1", name: "promo_general" });
    expect(mockFindUnique).toHaveBeenCalledWith({ where: { id: "tpl-1" } });
  });

  it("P2022 מחזיר null ומדפיס אזהרה", async () => {
    mockFindUnique.mockRejectedValueOnce(prismaError("P2022"));
    expect(await getTemplateById("tpl-1")).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("שגיאה אחרת מועברת הלאה", async () => {
    mockFindUnique.mockRejectedValueOnce(prismaError("P1001"));
    await expect(getTemplateById("tpl-1")).rejects.toThrow("P1001");
  });
});

describe("listTemplatesWithContentSid", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockFindMany.mockReset();
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("מסנן לפי contentSid לא-null", async () => {
    mockFindMany.mockResolvedValueOnce([{ name: "promo_general", contentSid: "HXa" }]);
    const result = await listTemplatesWithContentSid();
    expect(result).toEqual([{ name: "promo_general", contentSid: "HXa" }]);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { contentSid: { not: null } } }),
    );
  });

  it("P2022 מחזיר מערך ריק", async () => {
    mockFindMany.mockRejectedValueOnce(prismaError("P2022"));
    expect(await listTemplatesWithContentSid()).toEqual([]);
  });

  it("שגיאה אחרת מועברת הלאה", async () => {
    mockFindMany.mockRejectedValueOnce(prismaError("P1001"));
    await expect(listTemplatesWithContentSid()).rejects.toThrow("P1001");
  });
});
