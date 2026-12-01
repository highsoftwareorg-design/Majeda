/**
 * lib/whatsapp/__tests__/session-window.test.ts
 * Task 14.5 — בדיקות לעזר `isInCustomerServiceWindow` (חלון שירות 24 שעות).
 *
 * Prisma ממוק — אין גישה אמיתית ל-DB.
 *
 * הרצה: `npx vitest run lib/whatsapp/__tests__/session-window`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockMessageFindFirst } = vi.hoisted(() => ({
  mockMessageFindFirst: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: {
      findFirst: mockMessageFindFirst,
    },
  },
}));

import { isInCustomerServiceWindow } from "@/lib/whatsapp/session-window";

const HOUR_MS = 60 * 60 * 1000;

describe("isInCustomerServiceWindow", () => {
  const now = new Date("2026-11-21T12:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("הודעה נכנסת לפני 23 שעות → true", async () => {
    const msgAt = new Date(now.getTime() - 23 * HOUR_MS);
    // המוק מדמה DB: מחזיר הודעה רק אם היא בטווח שנשאל
    mockMessageFindFirst.mockImplementation(async ({ where }: { where: { createdAt: { gte: Date } } }) =>
      msgAt >= where.createdAt.gte ? { id: "msg-1" } : null
    );

    await expect(isInCustomerServiceWindow("client-1", now)).resolves.toBe(true);
  });

  it("הודעה נכנסת לפני 25 שעות → false", async () => {
    const msgAt = new Date(now.getTime() - 25 * HOUR_MS);
    mockMessageFindFirst.mockImplementation(async ({ where }: { where: { createdAt: { gte: Date } } }) =>
      msgAt >= where.createdAt.gte ? { id: "msg-1" } : null
    );

    await expect(isInCustomerServiceWindow("client-1", now)).resolves.toBe(false);
  });

  it("ללא הודעות נכנסות → false", async () => {
    mockMessageFindFirst.mockResolvedValue(null);

    await expect(isInCustomerServiceWindow("client-1", now)).resolves.toBe(false);
  });

  it("שואל רק הודעות נכנסות של הלקוח/ה בחלון של 24 שעות לפני now", async () => {
    mockMessageFindFirst.mockResolvedValue(null);

    await isInCustomerServiceWindow("client-1", now);

    expect(mockMessageFindFirst).toHaveBeenCalledWith({
      where: {
        clientId: "client-1",
        direction: "inbound",
        createdAt: { gte: new Date(now.getTime() - 24 * HOUR_MS) },
      },
      select: { id: true },
    });
  });

  it("ברירת מחדל ל-now — עובד בלי פרמטר שלישי", async () => {
    mockMessageFindFirst.mockResolvedValue({ id: "msg-1" });

    await expect(isInCustomerServiceWindow("client-1")).resolves.toBe(true);
    expect(mockMessageFindFirst).toHaveBeenCalledOnce();
  });
});
