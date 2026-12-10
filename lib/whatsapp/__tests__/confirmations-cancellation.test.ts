/**
 * lib/whatsapp/__tests__/confirmations-cancellation.test.ts
 * Task 21.5(ב) — אישור תור שבוטל (CANCELED) / שוחזר (RESTORED→PENDING) ב-sendPendingAppointmentConfirmations.
 * ה-"DB" של Message מדומה בזיכרון: findMany/updateMany מיישמים את סינון status שנשלח.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

type Row = {
  id: string;
  sourceType: string;
  sourceId: string;
  templateId: string;
  direction: string;
  status: string;
  createdAt: Date;
  errorCode?: string;
};

const h = vi.hoisted(() => ({
  appointmentFindMany: vi.fn(),
  messageFindMany: vi.fn(),
  messageUpdateMany: vi.fn(),
  messageCreate: vi.fn(),
  sendTemplatedMessage: vi.fn(),
  getClinicAddress: vi.fn(),
  isQuietHour: vi.fn(),
  isShabbat: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: { findMany: h.appointmentFindMany },
    message: { findMany: h.messageFindMany, updateMany: h.messageUpdateMany, create: h.messageCreate },
  },
}));
vi.mock("@/lib/whatsapp/quiet-hours", () => ({ isQuietHour: h.isQuietHour, isShabbat: h.isShabbat }));
vi.mock("@/lib/whatsapp/send-with-template", () => ({
  getClinicAddress: h.getClinicAddress,
  sendTemplatedMessage: h.sendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE: "missing_clinic_address",
  MISSING_CLINIC_ADDRESS_MESSAGE: "כתובת חסרה",
}));

import { sendPendingAppointmentConfirmations } from "@/lib/whatsapp/confirmations";

const NOW = new Date("2026-01-15T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

let store: Row[] = [];

function confirmation(id: string, status: string, ageHours: number, sourceId = "appt-1"): Row {
  return {
    id,
    sourceType: "appointment",
    sourceId,
    templateId: "appointment_confirmation",
    direction: "outbound",
    status,
    createdAt: new Date(NOW.getTime() - ageHours * HOUR),
  };
}

type Where = {
  id?: string;
  sourceType?: string;
  templateId?: string;
  direction?: string;
  status?: string;
  createdAt?: { lt?: Date; gte?: Date; lte?: Date };
};

function matches(r: Row, w: Where): boolean {
  if (w.id !== undefined && r.id !== w.id) return false;
  if (w.sourceType !== undefined && r.sourceType !== w.sourceType) return false;
  if (w.templateId !== undefined && r.templateId !== w.templateId) return false;
  if (w.direction !== undefined && r.direction !== w.direction) return false;
  if (w.status !== undefined && r.status !== w.status) return false;
  const c = w.createdAt;
  if (c?.lt && !(r.createdAt < c.lt)) return false;
  if (c?.gte && !(r.createdAt >= c.gte)) return false;
  if (c?.lte && !(r.createdAt <= c.lte)) return false;
  return true;
}

beforeEach(() => {
  vi.clearAllMocks();
  store = [];
  vi.stubEnv("WHATSAPP_MODE", "real");
  h.isQuietHour.mockReturnValue(false);
  h.isShabbat.mockReturnValue(false);
  h.getClinicAddress.mockReturnValue("כתובת בדיקה, עיר בדיקה");
  h.sendTemplatedMessage.mockResolvedValue({ ok: true });
  h.messageFindMany.mockImplementation(async ({ where }: { where: Where }) =>
    store.filter((r) => matches(r, where)),
  );
  h.messageUpdateMany.mockImplementation(async ({ where, data }: { where: Where; data: Partial<Row> }) => {
    const hit = store.filter((r) => matches(r, where));
    hit.forEach((r) => Object.assign(r, data));
    return { count: hit.length };
  });
  h.appointmentFindMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
    where.id.in.map((id) => ({
      id,
      status: "SCHEDULED",
      startTime: new Date(NOW.getTime() + 48 * HOUR),
      client: { id: "client-1", firstName: "שרה", lastName: "לוי", phone: "+972501234567" },
      treatment: { name: "טיפול פנים" },
    })),
  );
});

afterEach(() => vi.unstubAllEnvs());

describe("אישור תור שבוטל (CANCELED)", () => {
  it("לא נבחר כמועמד, לא נשלח, לא עובר ל-SENDING/FAILED", async () => {
    store.push(confirmation("c1", "CANCELED", 1));

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 0, skipped: 0 });
    expect(h.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(store[0].status).toBe("CANCELED");
    expect(h.messageUpdateMany).toHaveBeenCalledTimes(1); // רק שאילתת הפג-תוקף (count 0)
  });

  it("אחרי 24 שעות (30 שעות): סגירת פג-תוקף לא דורסת CANCELED ל-FAILED", async () => {
    store.push(confirmation("c1", "CANCELED", 30));

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(store[0].status).toBe("CANCELED");
    expect(store[0].errorCode).toBeUndefined();
    expect(result).toEqual({ sent: 0, skipped: 0 });
    expect(h.sendTemplatedMessage).not.toHaveBeenCalled();
  });

  it("בקרה: PENDING בן 30 שעות כן נסגר כפג תוקף, ו-CANCELED לידו לא משתנה", async () => {
    store.push(confirmation("p1", "PENDING", 30), confirmation("c1", "CANCELED", 30));

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(store.find((r) => r.id === "p1")?.status).toBe("FAILED");
    expect(store.find((r) => r.id === "p1")?.errorCode).toBe("confirmation_expired");
    expect(store.find((r) => r.id === "c1")?.status).toBe("CANCELED");
    expect(result).toEqual({ sent: 0, skipped: 1 });
  });

  it("סינון ה-where של פג-תוקף והמועמדים הוא status=PENDING בלבד (ללא CANCELED/RESTORED)", async () => {
    await sendPendingAppointmentConfirmations(NOW);

    const expiryWhere = h.messageUpdateMany.mock.calls[0][0].where;
    const candidatesWhere = h.messageFindMany.mock.calls[0][0].where;
    expect(expiryWhere.status).toBe("PENDING");
    expect(candidatesWhere.status).toBe("PENDING");
    expect(JSON.stringify([expiryWhere, candidatesWhere])).not.toMatch(/CANCELED|RESTORED/);
  });

  it("RESTORED אינו נבחר", async () => {
    store.push(confirmation("r1", "RESTORED", 1));
    const result = await sendPendingAppointmentConfirmations(NOW);
    expect(result).toEqual({ sent: 0, skipped: 0 });
    expect(h.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(store[0].status).toBe("RESTORED");
  });
});

describe("אישור ששוחזר ל-PENDING", () => {
  it("נתפס ונשלח כרגיל", async () => {
    // מדמה ביטול ואז שחזור: הסטטוס חזר ל-PENDING
    store.push(confirmation("c1", "CANCELED", 1));
    store[0].status = "PENDING";

    const result = await sendPendingAppointmentConfirmations(NOW);

    expect(result).toEqual({ sent: 1, skipped: 0 });
    expect(h.sendTemplatedMessage).toHaveBeenCalledOnce();
    expect(h.sendTemplatedMessage.mock.calls[0][0].messageId).toBe("c1");
    expect(store[0].status).toBe("SENDING");
  });

  it("שחזור של אישור שהתור שלו בוטל/התחיל נסגר כ-appointment_not_eligible (זכאות רגילה)", async () => {
    store.push(confirmation("c1", "PENDING", 1));
    h.appointmentFindMany.mockResolvedValue([
      {
        id: "appt-1",
        status: "CANCELLED",
        startTime: new Date(NOW.getTime() + 48 * HOUR),
        client: { id: "client-1", firstName: "שרה", lastName: "לוי", phone: "+972501234567" },
        treatment: null,
      },
    ]);
    const result = await sendPendingAppointmentConfirmations(NOW);
    expect(h.sendTemplatedMessage).not.toHaveBeenCalled();
    expect(store[0]).toMatchObject({ status: "FAILED", errorCode: "appointment_not_eligible" });
    expect(result).toEqual({ sent: 0, skipped: 1 });
  });
});

describe("ריצה מעורבת", () => {
  it("רק ה-PENDING נשלח; ה-CANCELED נשאר", async () => {
    store.push(confirmation("c1", "CANCELED", 1, "appt-1"), confirmation("p1", "PENDING", 2, "appt-2"));
    const result = await sendPendingAppointmentConfirmations(NOW);
    expect(result).toEqual({ sent: 1, skipped: 0 });
    expect(h.sendTemplatedMessage).toHaveBeenCalledOnce();
    expect(h.sendTemplatedMessage.mock.calls[0][0].messageId).toBe("p1");
    expect(store.find((r) => r.id === "c1")?.status).toBe("CANCELED");
  });

  it("מצב mock: לא נוגעים ב-DB בכלל", async () => {
    vi.stubEnv("WHATSAPP_MODE", "mock");
    store.push(confirmation("c1", "CANCELED", 30));
    const result = await sendPendingAppointmentConfirmations(NOW);
    expect(result).toEqual({ sent: 0, skipped: "mock_mode" });
    expect(h.messageUpdateMany).not.toHaveBeenCalled();
    expect(h.messageFindMany).not.toHaveBeenCalled();
  });
});
