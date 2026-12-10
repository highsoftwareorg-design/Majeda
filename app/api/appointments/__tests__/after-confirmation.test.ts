/**
 * app/api/appointments/__tests__/after-confirmation.test.ts
 * Task 17.5 (ה) — POST /api/appointments: שליחת אישור התור דרך `after()` (לא `.catch` מיידי).
 *
 * `after` ממוק: רושם את ה-callback בלי להריץ אותו, כדי לבדוק שהשליחה מתוזמנת ב-after
 * ולא נקראת ישירות מתוך הבקשה. כל ה-DB, האימות והשליחה ממוקים — אין שליחה אמיתית.
 *
 * בודק:
 *  1. התגובה 201 והתור מוחזר; after נקרא פעם אחת עם callback.
 *  2. sendAppointmentConfirmation לא נקרא לפני הרצת ה-callback (מחוץ ל-after).
 *  3. הרצת ה-callback → sendAppointmentConfirmation נקרא עם מזהה התור.
 *  4. שגיאה ב-callback לא מפילה: אין זריקה, נרשם console.error קבוע בלי טקסט השגיאה (PII).
 *
 * הרצה: `npx vitest run app/api/appointments/__tests__/after-confirmation.test.ts` (מ-PowerShell בלבד)
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// --- Mocks (vi.hoisted חייב לפני ה-imports) ---

const {
  mockAfter,
  mockSendAppointmentConfirmation,
  mockCreateAppointment,
  mockCheckAppointmentConflict,
} = vi.hoisted(() => ({
  mockAfter: vi.fn(),
  mockSendAppointmentConfirmation: vi.fn(),
  mockCreateAppointment: vi.fn(),
  mockCheckAppointmentConflict: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
  // רושם בלבד — ההרצה מתבצעת ידי הבדיקה (כדי לבדוק שהשליחה לא קורית בתוך הבקשה)
  after: mockAfter,
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "admin", email: "admin@test" } }),
}));

vi.mock("@/lib/db/appointments", () => ({
  getAppointmentsByDateRange: vi.fn(),
  createAppointment: mockCreateAppointment,
  checkAppointmentConflict: mockCheckAppointmentConflict,
}));

vi.mock("@/lib/db/clinicSettings", () => ({
  getClinicSettings: vi.fn().mockResolvedValue({
    openHour: 8,
    closeHour: 21,
    breakStartHour: null,
    breakStartMin: null,
    breakEndHour: null,
    breakEndMin: null,
  }),
}));

vi.mock("@/lib/whatsapp/notifications", () => ({
  sendAppointmentConfirmation: mockSendAppointmentConfirmation,
}));

// --- Import handler after mocks ---

import { POST } from "@/app/api/appointments/route";

// --- עזרים ---

const MOCK_APPOINTMENT = {
  id: "appt-1",
  clientId: "client-1",
  treatmentId: "treatment-1",
  therapist: "מג'ידה",
  room: "חדר 1",
  startTime: new Date("2026-11-10T10:00:00.000Z"),
  endTime: new Date("2026-11-10T11:00:00.000Z"),
  status: "SCHEDULED",
};

function makePostRequest(body: unknown): Request {
  return new Request("http://localhost/api/appointments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const VALID_BODY = {
  clientId: "client-1",
  therapist: "מג'ידה",
  startTime: "2027-11-10T10:00:00.000Z",
  endTime: "2027-11-10T11:00:00.000Z",
  treatmentId: "treatment-1",
  room: "חדר 1",
};

/** מחזיר את ה-callback שנרשם ל-after בקריאה האחרונה. */
function registeredCallback(): () => Promise<void> {
  const call = mockAfter.mock.calls.at(-1);
  if (!call) throw new Error("after לא נקרא");
  return call[0] as () => Promise<void>;
}

// --- בדיקות ---

describe("POST /api/appointments — שליחת אישור דרך after() (17.5)", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateAppointment.mockResolvedValue(MOCK_APPOINTMENT);
    mockCheckAppointmentConflict.mockResolvedValue({ hasConflict: false, conflictType: null });
    mockSendAppointmentConfirmation.mockResolvedValue(undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("1. התגובה 201 והתור מוחזר; after נקרא פעם אחת עם callback", async () => {
    const res = await POST(makePostRequest(VALID_BODY));

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.appointment.id).toBe("appt-1");
    expect(mockAfter).toHaveBeenCalledTimes(1);
    expect(typeof registeredCallback()).toBe("function");
  });

  it("2. sendAppointmentConfirmation לא נקרא בתוך הבקשה — רק בתוך callback של after", async () => {
    await POST(makePostRequest(VALID_BODY));

    expect(mockSendAppointmentConfirmation).not.toHaveBeenCalled();
  });

  it("3. הרצת ה-callback → sendAppointmentConfirmation נקרא עם מזהה התור", async () => {
    await POST(makePostRequest(VALID_BODY));

    await registeredCallback()();

    expect(mockSendAppointmentConfirmation).toHaveBeenCalledTimes(1);
    expect(mockSendAppointmentConfirmation).toHaveBeenCalledWith("appt-1");
  });

  it("4. שגיאה ב-callback לא מפילה: לא נזרקת החוצה, נרשם לוג קבוע בלי טקסט השגיאה", async () => {
    const rawError = "Twilio rejected +972501234567";
    mockSendAppointmentConfirmation.mockRejectedValue(new Error(rawError));

    await POST(makePostRequest(VALID_BODY));

    await expect(registeredCallback()()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith("[appointments] שליחת אישור נכשלה (ללא PII)");
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toContain("972501234567");
    expect(logged).not.toContain(rawError);
  });
});
