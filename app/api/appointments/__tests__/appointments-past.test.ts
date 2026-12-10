/**
 * בדיקות חסימת תור בעבר (משימה 24.3).
 *
 *  1. POST עם startTime בעבר → 400 עם הנוסח המדויק; בלי createAppointment ובלי sendAppointmentConfirmation.
 *  2. POST עם startTime בעתיד → 201.
 *  3. PATCH (עריכת תור קיים שכבר עבר) → לא 400 של "עבר" — הבדיקה לא נוספה לנתיב העריכה.
 *
 * הערה: בפרויקט נתיב העריכה הוא PATCH (אין PUT); הבדיקה מכסה אותו.
 *
 * הרצה: `npx vitest run --reporter=verbose app/api/appointments/__tests__/appointments-past.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const PAST_MESSAGE = "לא ניתן לקבוע תור בתאריך או בשעה שכבר עברו";

// session מאומת קבוע — הנתיבים דורשים התחברות (§11).
vi.mock("@/lib/auth/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "admin", email: "admin@test" } }),
}));

const {
  mockCreateAppointment,
  mockGetAppointmentById,
  mockCheckAppointmentConflict,
  mockCheckClientHasValidConsent,
  mockPrismaAppointmentUpdate,
  mockSendAppointmentConfirmation,
} = vi.hoisted(() => ({
  mockCreateAppointment: vi.fn(),
  mockGetAppointmentById: vi.fn(),
  mockCheckAppointmentConflict: vi.fn(),
  mockCheckClientHasValidConsent: vi.fn(),
  mockPrismaAppointmentUpdate: vi.fn(),
  mockSendAppointmentConfirmation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/server", () => ({
  // `after()` מריץ את ה-callback מיד בבדיקה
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
  getAppointmentsByDateRange: vi.fn(),
  createAppointment: mockCreateAppointment,
  getAppointmentById: mockGetAppointmentById,
  checkAppointmentConflict: mockCheckAppointmentConflict,
  checkClientHasValidConsent: mockCheckClientHasValidConsent,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { update: mockPrismaAppointmentUpdate },
    appointmentStatusHistory: { create: vi.fn().mockResolvedValue({ id: "h" }) },
  },
}));

vi.mock("@/lib/db/hard-delete-appointment", () => ({
  hardDeleteAppointment: vi.fn(),
}));

vi.mock("@/lib/whatsapp/notifications", () => ({
  sendAppointmentConfirmation: mockSendAppointmentConfirmation,
}));

import { POST } from "@/app/api/appointments/route";
import { PATCH } from "@/app/api/appointments/[id]/route";

// ---------------------------------------------------------------------------
// עזרים
// ---------------------------------------------------------------------------

const PAST_START = "2020-01-01T10:00:00.000Z";
const PAST_END = "2020-01-01T11:00:00.000Z";
const FUTURE_START = "2099-01-15T10:00:00.000Z";
const FUTURE_END = "2099-01-15T11:00:00.000Z";

function makePostRequest(body: unknown): Request {
  return new Request("http://localhost/api/appointments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function basePostBody(startTime: string, endTime: string) {
  return {
    clientId: "client-1",
    therapist: "מג'ידה",
    treatmentId: "treatment-1",
    startTime,
    endTime,
  };
}

const MOCK_CREATED = {
  id: "appt-future-1",
  clientId: "client-1",
  therapist: "מג'ידה",
  startTime: new Date(FUTURE_START),
  endTime: new Date(FUTURE_END),
  status: "SCHEDULED",
};

/** תור קיים בעבר (לבדיקת PATCH) */
const MOCK_PAST_APPOINTMENT = {
  id: "appt-past-1",
  clientId: "client-1",
  treatmentId: "treatment-1",
  therapist: "מג'ידה",
  room: null,
  startTime: new Date(PAST_START),
  endTime: new Date(PAST_END),
  status: "SCHEDULED",
  notes: null,
  createdAt: new Date("2019-12-01T00:00:00.000Z"),
  updatedAt: new Date("2019-12-01T00:00:00.000Z"),
  client: { id: "client-1", firstName: "דנה", lastName: "כהן", phone: "0501234567" },
  treatment: { id: "treatment-1", name: "טיפול פנים", durationMinutes: 60, color: "#D2AB2E" },
  statusHistory: [],
};

// ---------------------------------------------------------------------------
// POST — תור בעבר
// ---------------------------------------------------------------------------

describe("POST /api/appointments — חסימת תור בעבר (24.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckAppointmentConflict.mockResolvedValue({ hasConflict: false, conflictType: null });
    mockCreateAppointment.mockResolvedValue(MOCK_CREATED);
  });

  it("startTime בעבר → 400 עם הנוסח המדויק, בלי יצירת תור ובלי הודעת אישור", async () => {
    const res = await POST(makePostRequest(basePostBody(PAST_START, PAST_END)));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.error).toBe(PAST_MESSAGE);
    expect(mockCreateAppointment).not.toHaveBeenCalled();
    expect(mockSendAppointmentConfirmation).not.toHaveBeenCalled();
  });

  it("בדיקת העבר מתבצעת לפני בדיקת החפיפה", async () => {
    await POST(makePostRequest(basePostBody(PAST_START, PAST_END)));

    expect(mockCheckAppointmentConflict).not.toHaveBeenCalled();
  });

  it("startTime בעתיד → 201 ויצירת תור", async () => {
    const res = await POST(makePostRequest(basePostBody(FUTURE_START, FUTURE_END)));

    expect(res.status).toBe(201);
    expect(mockCreateAppointment).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// PATCH — עריכת תור קיים שכבר עבר: ללא חסימת "עבר"
// ---------------------------------------------------------------------------

describe("PATCH /api/appointments/[id] — תור שכבר עבר (24.3: ללא שינוי)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAppointmentById.mockResolvedValue({ ...MOCK_PAST_APPOINTMENT });
    mockCheckAppointmentConflict.mockResolvedValue({ hasConflict: false, conflictType: null });
    mockCheckClientHasValidConsent.mockResolvedValue(true);
    mockPrismaAppointmentUpdate.mockResolvedValue({ ...MOCK_PAST_APPOINTMENT, notes: "עודכן" });
  });

  it("עדכון הערות לתור שכבר עבר לא מחזיר את הודעת העבר", async () => {
    const req = new Request("http://localhost/api/appointments/appt-past-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "עודכן" }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "appt-past-1" }) });
    const body = await res.json();

    expect(body.error ?? "").not.toBe(PAST_MESSAGE);
    expect(res.status).not.toBe(400);
  });
});
