/**
 * POST /api/appointments — אין הגבלת שעות פעילות לאדמין (החלטת הבעלים, 2026-12-04).
 * הבדיקה הקודמת מול ClinicSettings (משימה 5.7, FR-AP-05) הוסרה; שעות ההגדרות משמשות רק לתצוגת היומן.
 *
 *  1. תור לפני שעת הפתיחה שבהגדרות (09:00) → 201
 *  2. תור שמסתיים אחרי שעת הסגירה שבהגדרות (19:00) → 201
 *  3. תור בתוך השעות → 201
 *
 * הרצה: `npx vitest run --reporter=verbose app/api/appointments/__tests__/appointments-clinic-hours.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

// --- Mocks (חייבים לפני ה-imports) ---

// session מאומת קבוע — POST דורש התחברות (§11); ה-middleware לא מכסה /api.
vi.mock("@/lib/auth/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "admin", email: "admin@test" } }),
}));

const {
  mockGetAppointmentsByDateRange,
  mockCreateAppointment,
  mockGetAppointmentById,
  mockPrismaAppointmentUpdate,
  mockCheckAppointmentConflict,
  mockGetClinicSettings,
} = vi.hoisted(() => ({
  mockGetAppointmentsByDateRange: vi.fn(),
  mockCreateAppointment: vi.fn(),
  mockGetAppointmentById: vi.fn(),
  mockPrismaAppointmentUpdate: vi.fn(),
  mockCheckAppointmentConflict: vi.fn(),
  mockGetClinicSettings: vi.fn(),
}));

vi.mock("next/server", () => ({
  // `after()` של Next — בבדיקה מריץ את ה-callback מיד (task 17.5)
  after: (fn: () => unknown) => {
    void fn();
  },
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

vi.mock("@/lib/db/appointments", () => ({
  getAppointmentsByDateRange: mockGetAppointmentsByDateRange,
  createAppointment: mockCreateAppointment,
  getAppointmentById: mockGetAppointmentById,
  checkAppointmentConflict: mockCheckAppointmentConflict,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: {
      update: mockPrismaAppointmentUpdate,
    },
  },
}));

// הגדרות מרפאה: פתיחה 09:00, סגירה 19:00
vi.mock("@/lib/db/clinicSettings", () => ({
  getClinicSettings: mockGetClinicSettings,
}));

// --- Import handler after mocks ---
import { POST } from "@/app/api/appointments/route";

// --- עזרים ---

function makePostRequest(body: unknown): Request {
  return new Request("http://localhost/api/appointments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** תור מדומה */
const MOCK_APPOINTMENT = {
  id: "appt-hours-1",
  clientId: "client-1",
  treatmentId: "treatment-1",
  therapist: "מג'ידה",
  room: "חדר 1",
  startTime: new Date("2026-11-10T10:00:00.000Z"),
  endTime: new Date("2026-11-10T11:00:00.000Z"),
  status: "SCHEDULED",
  notes: null,
  createdAt: new Date("2026-11-01T00:00:00.000Z"),
  updatedAt: new Date("2026-11-01T00:00:00.000Z"),
  client: { id: "client-1", firstName: "דנה", lastName: "כהן", phone: "0501234567" },
  treatment: { id: "treatment-1", name: "פילינג כימי", durationMinutes: 60 },
};

/** הגדרות מרפאה: פתיחה 09:00, סגירה 19:00 */
const CLINIC_HOURS_9_19 = {
  openHour: 9,
  closeHour: 19,
  breakStartHour: null,
  breakStartMin: null,
  breakEndHour: null,
  breakEndMin: null,
};

// ===================================================================
// POST /api/appointments — ולידציה מול שעות פעילות מרפאה
// ===================================================================

describe("POST /api/appointments — תור לפני שעת הפתיחה שבהגדרות (09:00)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetClinicSettings.mockResolvedValue(CLINIC_HOURS_9_19);
    mockCreateAppointment.mockResolvedValue(MOCK_APPOINTMENT);
    mockCheckAppointmentConflict.mockResolvedValue({ hasConflict: false, conflictType: null });
  });

  it("מקבל תור שמתחיל לפני שעת הפתיחה שבהגדרות — אין הגבלת שעות לאדמין", async () => {
    // UTC 06:00 = 08:00 ישראל = לפני הפתיחה 09:00 שבהגדרות; התור נקלט.
    const req = makePostRequest({
      clientId: "client-1",
      therapist: "מג'ידה",
      startTime: "2027-11-10T06:00:00.000Z",
      endTime: "2027-11-10T06:30:00.000Z",
      treatmentId: "treatment-1",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    expect(mockCreateAppointment).toHaveBeenCalledOnce();
  });
});

describe("POST /api/appointments — תור שמסתיים אחרי שעת הסגירה שבהגדרות (19:00)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetClinicSettings.mockResolvedValue(CLINIC_HOURS_9_19);
    mockCreateAppointment.mockResolvedValue(MOCK_APPOINTMENT);
    mockCheckAppointmentConflict.mockResolvedValue({ hasConflict: false, conflictType: null });
  });

  it("מקבל תור שמסתיים אחרי הסגירה שבהגדרות (22:00 שעון ישראל)", async () => {
    // UTC 10:00–20:00 = 12:00–22:00 ישראל (חורף), אחרי הסגירה 19:00 שבהגדרות; התור נקלט.
    const req = makePostRequest({
      clientId: "client-1",
      therapist: "מג'ידה",
      startTime: "2027-11-10T10:00:00.000Z",
      endTime: "2027-11-10T20:00:00.000Z",
      treatmentId: "treatment-1",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    expect(mockCreateAppointment).toHaveBeenCalledOnce();
  });
});

describe("POST /api/appointments — תור תקין בתוך שעות פעילות (09:00–19:00)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetClinicSettings.mockResolvedValue(CLINIC_HOURS_9_19);
    mockCreateAppointment.mockResolvedValue(MOCK_APPOINTMENT);
    mockCheckAppointmentConflict.mockResolvedValue({ hasConflict: false, conflictType: null });
  });

  it("יוצר תור ומחזיר 201 כש-startTime=10:00 ו-endTime=11:00 (בתוך 09:00–19:00)", async () => {
    const req = makePostRequest({
      clientId: "client-1",
      therapist: "מג'ידה",
      startTime: "2027-11-10T10:00:00.000Z",
      endTime: "2027-11-10T11:00:00.000Z",
      treatmentId: "treatment-1",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.appointment).toBeDefined();
    expect(body.appointment.id).toBe("appt-hours-1");
    expect(mockCreateAppointment).toHaveBeenCalledOnce();
  });

  it("רגרסיה (שרת UTC): תור 09:00–10:00 שעון ישראל נקלט כשהמרפאה נפתחת ב-09:00", async () => {
    // 07:00Z = 09:00 ישראל (חורף). לפני התיקון getHours() בשרת UTC החזיר 7 ודחה את התור.
    const req = makePostRequest({
      clientId: "client-1",
      therapist: "מג'ידה",
      startTime: "2027-12-03T07:00:00.000Z",
      endTime: "2027-12-03T08:00:00.000Z",
      treatmentId: "treatment-1",
    });

    const res = await POST(req);

    expect(res.status).toBe(201);
    expect(mockCreateAppointment).toHaveBeenCalledOnce();
  });
});
