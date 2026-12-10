/**
 * בדיקות POST /api/appointments/[id]/messages/retry — משימה 24.7 (שכבת הנתיב; הליבה נבדקת ב-lib/whatsapp/__tests__).
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const retryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/auth", () => ({ auth: authMock }));
vi.mock("@/lib/whatsapp/retry-confirmation", () => ({ retryAppointmentConfirmation: retryMock }));

import { POST } from "../retry/route";

const ctx = (id = "appt-1") => ({ params: Promise.resolve({ id }) });
const req = () => new Request("http://localhost/api/appointments/appt-1/messages/retry", { method: "POST" });

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue({ user: { id: "u1" } });
});

describe("POST /api/appointments/[id]/messages/retry", () => {
  it("401 ללא session ולא קורא לליבה", async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(req(), ctx());
    expect(res.status).toBe(401);
    expect(retryMock).not.toHaveBeenCalled();
  });

  it.each([404, 409, 422, 500])("מעביר סטטוס %s והודעה בעברית", async (status) => {
    retryMock.mockResolvedValue({ ok: false, status, error: "שגיאה בעברית" });
    const res = await POST(req(), ctx());
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "שגיאה בעברית" });
  });

  it("200 מחזיר את הסיכום כפי שהוא", async () => {
    const summary = { confirmation: { state: "sending" }, reminder24h: { state: "none" }, reminder3h: { state: "none" } };
    retryMock.mockResolvedValue({ ok: true, summary });
    const res = await POST(req(), ctx("appt-7"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(summary);
    expect(retryMock).toHaveBeenCalledTimes(1);
    expect(retryMock.mock.calls[0][0]).toBe("appt-7");
    expect(retryMock.mock.calls[0][1]).toBeInstanceOf(Date);
  });
});
