/**
 * בדיקות GET /api/appointments/[id]/messages — משימה 24.6.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const appointmentFindUnique = vi.hoisted(() => vi.fn());
const messageFindMany = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { findUnique: appointmentFindUnique },
    message: { findMany: messageFindMany },
  },
}));

import { GET } from "../route";

const ctx = (id = "appt-1") => ({ params: Promise.resolve({ id }) });
const req = () => new Request("http://localhost/api/appointments/appt-1/messages");

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue({ user: { id: "u1" } });
  appointmentFindUnique.mockResolvedValue({ id: "appt-1" });
  messageFindMany.mockResolvedValue([]);
});

describe("GET /api/appointments/[id]/messages", () => {
  it("401 ללא session ולא נוגע ב-DB", async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(req(), ctx());
    expect(res.status).toBe(401);
    expect((await res.json()).error).toMatch(/[א-ת]/);
    expect(appointmentFindUnique).not.toHaveBeenCalled();
    expect(messageFindMany).not.toHaveBeenCalled();
  });

  it("404 לתור לא קיים, בעברית, בלי שליפת הודעות", async () => {
    appointmentFindUnique.mockResolvedValue(null);
    const res = await GET(req(), ctx("nope"));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/[א-ת]/);
    expect(messageFindMany).not.toHaveBeenCalled();
  });

  it("200 עם שלושת הסוגים וללא שדות אסורים", async () => {
    const now = Date.now();
    messageFindMany.mockResolvedValue([
      // שדות נוספים שלא אמורים לדלוף גם אם ה-DB החזיר אותם
      {
        templateId: "appointment_confirmation",
        status: "SENT",
        errorCode: null,
        createdAt: new Date(now - 3600_000),
        content: { name: "דנה כהן" },
        phone: "0501234567",
        errorMessage: "raw",
      },
      { templateId: "appointment_reminder_24h", status: "FAILED", errorCode: "63016", createdAt: new Date(now - 1000) },
    ]);
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["confirmation", "reminder24h", "reminder3h"]);
    expect(body.confirmation.state).toBe("sent");
    expect(body.reminder24h.state).toBe("failed");
    expect(body.reminder24h.retryable).toBe(false); // רק אישור ניתן לשליחה חוזרת
    expect(body.reminder3h.state).toBe("none");
    const json = JSON.stringify(body);
    expect(json).not.toContain("0501234567");
    expect(json).not.toContain("דנה");
    expect(json).not.toMatch(/"content"|"phone"|errorMessage|"raw"/);
  });

  it("שאילתת Message עם where/select מצומצמים", async () => {
    await GET(req(), ctx("appt-9"));
    const arg = messageFindMany.mock.calls[0][0];
    expect(arg.where).toEqual({ sourceType: "appointment", sourceId: "appt-9" });
    expect(Object.keys(arg.select).sort()).toEqual(["createdAt", "errorCode", "status", "templateId"]);
  });

  it("אישור FAILED עם קוד רגיל → retryable", async () => {
    messageFindMany.mockResolvedValue([
      { templateId: "appointment_confirmation", status: "FAILED", errorCode: "63016", createdAt: new Date() },
    ]);
    const body = await (await GET(req(), ctx())).json();
    expect(body.confirmation).toMatchObject({ state: "failed", retryable: true, errorCode: "63016" });
  });

  it("לא כותב לוג", async () => {
    const spies = (["log", "warn", "error", "info"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await GET(req(), ctx());
    spies.forEach((s) => expect(s).not.toHaveBeenCalled());
    spies.forEach((s) => s.mockRestore());
  });
});
