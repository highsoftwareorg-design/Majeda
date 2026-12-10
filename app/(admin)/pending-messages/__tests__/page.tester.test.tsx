/**
 * Task 21.11/21.14 — דף השרת /pending-messages: auth+redirect, mode, טעינה נפרדת לכל לשונית, פרטיות הלוג.
 */

import React from "react";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const { mockAuth, mockRedirect, mockGetPending, mockGetCanceled, mockIsReal } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
  mockGetPending: vi.fn(),
  mockGetCanceled: vi.fn(),
  mockIsReal: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/pending-messages/list", () => ({ getPendingMessages: mockGetPending }));
vi.mock("@/lib/pending-messages/canceled", () => ({ getCanceledMessages: mockGetCanceled }));
vi.mock("@/lib/whatsapp/mode", () => ({ isRealMode: mockIsReal }));
vi.mock("@/components/pending-messages/PendingMessagesView", () => ({
  PendingMessagesView: () => null,
}));

import PendingMessagesPage from "@/app/(admin)/pending-messages/page";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function renderProps(): Promise<{ wrapper: any; props: any }> {
  const el = (await PendingMessagesPage()) as React.ReactElement<{ children: React.ReactElement }>;
  const child = el.props.children as React.ReactElement;
  return { wrapper: el, props: child.props };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "u1" } });
  mockGetPending.mockResolvedValue({ rows: [{ key: "p" }], truncated: true, mode: "mock" });
  mockGetCanceled.mockResolvedValue({ rows: [{ key: "c" }], truncated: false });
  mockIsReal.mockReturnValue(false);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("PendingMessagesPage", () => {
  it("ללא session → redirect('/login') ולא נטענים נתונים", async () => {
    mockAuth.mockResolvedValue(null);
    await expect(PendingMessagesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/login");
    expect(mockGetPending).not.toHaveBeenCalled();
    expect(mockGetCanceled).not.toHaveBeenCalled();
  });

  it("עם session: עוטף ב-dir=rtl, מעביר שורות/truncated משני המקורות", async () => {
    const { wrapper, props } = await renderProps();
    expect(wrapper.props.dir).toBe("rtl");
    expect(props.pending).toEqual({ rows: [{ key: "p" }], truncated: true, loadError: false });
    expect(props.canceled).toEqual({ rows: [{ key: "c" }], truncated: false, loadError: false });
  });

  it("mode: isRealMode=false → mock; true → real (הדף מוצג בשני המצבים)", async () => {
    expect((await renderProps()).props.mode).toBe("mock");
    mockIsReal.mockReturnValue(true);
    expect((await renderProps()).props.mode).toBe("real");
  });

  it("כשל בממתינות לא מפיל את הביטולים (loadError נפרד)", async () => {
    mockGetPending.mockRejectedValue(new Error("DB down 0501234567"));
    const { props } = await renderProps();
    expect(props.pending).toEqual({ rows: [], truncated: false, loadError: true });
    expect(props.canceled.loadError).toBe(false);
    expect(props.canceled.rows).toHaveLength(1);
  });

  it("כשל בביטולים לא מפיל את הממתינות", async () => {
    mockGetCanceled.mockRejectedValue(new Error("x"));
    const { props } = await renderProps();
    expect(props.canceled).toEqual({ rows: [], truncated: false, loadError: true });
    expect(props.pending.loadError).toBe(false);
  });

  it("הלוג בכשל כולל שם שגיאה בלבד (ללא message/PII)", async () => {
    mockGetPending.mockRejectedValue(new TypeError("PII 0501234567"));
    mockGetCanceled.mockRejectedValue(new RangeError("PII דנה"));
    await renderProps();
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).toContain("TypeError");
    expect(logged).toContain("RangeError");
    expect(logged).not.toMatch(/0501234567|דנה|PII/);
  });
});
