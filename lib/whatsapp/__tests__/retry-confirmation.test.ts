/**
 * בדיקות ל-retryAppointmentConfirmation — משימה 24.7 (d-i).
 * DB בזיכרון (prisma ממוקד), sendTemplatedMessage ממוקד — אין קריאה ל-Twilio ואין שליחה אמיתית.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

type Row = {
  id: string;
  sourceType: string;
  sourceId: string;
  templateId: string;
  status: string;
  errorCode: string | null;
  createdAt: Date;
  content?: unknown;
  clientId?: string;
};

const store = vi.hoisted(() => ({
  rows: [] as Row[],
  appointment: null as null | Record<string, unknown>,
  seq: 0,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: {
      findUnique: vi.fn(async () => store.appointment),
    },
    message: {
      findMany: vi.fn(async (args: { where: { sourceId: string } }) =>
        store.rows
          .filter((r) => r.sourceId === args.where.sourceId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((r) => ({
            templateId: r.templateId,
            status: r.status,
            errorCode: r.errorCode,
            createdAt: r.createdAt,
          })),
      ),
      count: vi.fn(async (args: { where: Record<string, unknown> }) => {
        const w = args.where as {
          sourceId: string;
          templateId?: string;
          status: string;
          OR: Array<{ errorCode: null | { notIn: string[] } }>;
        };
        const notIn = (w.OR[1].errorCode as { notIn: string[] }).notIn;
        return store.rows.filter(
          (r) =>
            r.sourceId === w.sourceId &&
            r.status === w.status &&
            (!w.templateId || r.templateId === w.templateId) &&
            (r.errorCode === null || !notIn.includes(r.errorCode)),
        ).length;
      }),
      create: vi.fn(async ({ data }: { data: Omit<Row, "id" | "createdAt"> }) => {
        const row: Row = { ...data, id: `m${++store.seq}`, createdAt: new Date() };
        store.rows.push(row);
        return row;
      }),
    },
  },
}));

vi.mock("@/lib/whatsapp/quiet-hours", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/whatsapp/quiet-hours")>()),
  isQuietHour: () => false,
  isShabbat: () => false,
}));

const sendTemplatedMessage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/whatsapp/send-with-template", () => ({
  getClinicAddress: () => "רחוב הבדיקה 1",
  sendTemplatedMessage,
  MISSING_CLINIC_ADDRESS_CODE: "missing_clinic_address",
  MISSING_CLINIC_ADDRESS_MESSAGE: "missing",
}));

import {
  retryAppointmentConfirmation,
  RETRY_MESSAGES,
  RETRY_COOLDOWN_MS,
} from "@/lib/whatsapp/retry-confirmation";

const NOW = new Date("2026-12-07T09:00:00.000Z"); // יום שני בבוקר
const APPT = "appt-1";
const CONF = "appointment_confirmation";

function failedRow(minutesAgo: number, errorCode: string | null = "63016", templateId = CONF): Row {
  return {
    id: `f${++store.seq}`,
    sourceType: "appointment",
    sourceId: APPT,
    templateId,
    status: "FAILED",
    errorCode,
    createdAt: new Date(NOW.getTime() - minutesAgo * 60_000),
  };
}
function row(status: string, minutesAgo: number, templateId = CONF): Row {
  return { ...failedRow(minutesAgo, null, templateId), status };
}

function setAppointment(over: Record<string, unknown> = {}) {
  store.appointment = {
    id: APPT,
    status: "SCHEDULED",
    startTime: new Date(NOW.getTime() + 2 * 24 * 3600_000),
    therapist: null,
    treatment: { name: "טיפול" },
    client: { id: "c1", firstName: "דנה", lastName: "כהן", phone: "0501234567" },
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  store.rows = [];
  store.seq = 0;
  setAppointment();
  sendTemplatedMessage.mockReset();
  sendTemplatedMessage.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("retryAppointmentConfirmation — סירובים (לא יוצרים Message ולא שולחים)", () => {
  const expectRefused = async (status: number, error?: string) => {
    const before = store.rows.length;
    const res = await retryAppointmentConfirmation(APPT, NOW);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(status);
      if (error) expect(res.error).toBe(error);
      expect(res.error).toMatch(/[א-ת]/);
    }
    expect(store.rows.length).toBe(before);
    expect(sendTemplatedMessage).not.toHaveBeenCalled();
  };

  it("תור לא קיים → 404", async () => {
    store.appointment = null;
    await expectRefused(404, RETRY_MESSAGES.notFound);
  });

  it.each(["CANCELED", "COMPLETED", "NO_SHOW"])("תור בסטטוס %s → 422", async (status) => {
    setAppointment({ status });
    store.rows = [failedRow(10)];
    await expectRefused(422, RETRY_MESSAGES.notEligible);
  });

  it("תור שכבר התחיל → 422", async () => {
    setAppointment({ startTime: new Date(NOW.getTime() - 60_000) });
    store.rows = [failedRow(10)];
    await expectRefused(422);
  });

  it("ללקוחה אין טלפון → 422 noPhone", async () => {
    setAppointment({ client: { id: "c1", firstName: "ד", lastName: "כ", phone: null } });
    store.rows = [failedRow(10)];
    await expectRefused(422, RETRY_MESSAGES.noPhone);
  });

  it("אין שורות הודעה בכלל → 409", async () => {
    await expectRefused(409, RETRY_MESSAGES.noFailedConfirmation);
  });

  it("רק תזכורות כושלות (לא אישור) → 409", async () => {
    store.rows = [failedRow(10, "63016", "appointment_reminder_24h"), failedRow(9, "x", "appointment_reminder_3h")];
    await expectRefused(409, RETRY_MESSAGES.noFailedConfirmation);
  });

  it.each(["SENT", "DELIVERED", "READ", "MOCK", "PENDING", "SENDING"])(
    "שורת אישור אחרונה %s → 409",
    async (status) => {
      store.rows = [failedRow(30), row(status, 10)];
      await expectRefused(409, RETRY_MESSAGES.noFailedConfirmation);
    },
  );

  it.each(["duplicate_run", "appointment_not_eligible", "confirmation_expired"])(
    "FAILED עם קוד חסום %s → סירוב (422)",
    async (code) => {
      store.rows = [failedRow(10, code)];
      await expectRefused(422, RETRY_MESSAGES.blockedErrorCode);
    },
  );

  it("FAILED בן פחות מ-60 שניות → 409 cooldown", async () => {
    const r = failedRow(0);
    r.createdAt = new Date(NOW.getTime() - (RETRY_COOLDOWN_MS - 1000));
    store.rows = [r];
    await expectRefused(409, RETRY_MESSAGES.cooldown);
  });

  it("תקרת 3 כשלים → 409 capReached", async () => {
    store.rows = [failedRow(30), failedRow(20), failedRow(10)];
    await expectRefused(409, RETRY_MESSAGES.capReached);
  });
});

describe("retryAppointmentConfirmation — הצלחה", () => {
  it("FAILED בן יותר מ-60 שניות → שורה אחת חדשה, שליחה אחת, ה-FAILED נשאר", async () => {
    store.rows = [failedRow(10)];
    const res = await retryAppointmentConfirmation(APPT, NOW);
    expect(res.ok).toBe(true);
    expect(store.rows).toHaveLength(2);
    expect(store.rows.filter((r) => r.status === "FAILED")).toHaveLength(1);
    expect(sendTemplatedMessage).toHaveBeenCalledTimes(1);
    if (res.ok) expect(res.summary.confirmation.state).not.toBe("failed");
  });

  it("2 כשלים בלבד (מתחת לתקרה) → מותר", async () => {
    store.rows = [failedRow(30), failedRow(10)];
    const res = await retryAppointmentConfirmation(APPT, NOW);
    expect(res.ok).toBe(true);
    expect(sendTemplatedMessage).toHaveBeenCalledTimes(1);
  });

  it("קודים מוחרגים אינם נספרים בתקרה", async () => {
    store.rows = [
      failedRow(50, "x"),
      failedRow(40, "duplicate_run"),
      failedRow(30, "appointment_not_eligible"),
      failedRow(10, "y"),
    ];
    const res = await retryAppointmentConfirmation(APPT, NOW);
    expect(res.ok).toBe(true);
  });

  it("התגובה ללא טלפון/שם/תוכן/errorMessage", async () => {
    store.rows = [failedRow(10)];
    const res = await retryAppointmentConfirmation(APPT, NOW);
    const json = JSON.stringify(res);
    expect(json).not.toContain("0501234567");
    expect(json).not.toContain("דנה");
    expect(json).not.toMatch(/content|phone|errorMessage|wazeLink/);
  });

  it("לחיצה כפולה רצופה: הראשונה מצליחה, השנייה 409, sendTemplatedMessage פעם אחת", async () => {
    store.rows = [failedRow(10)];
    const first = await retryAppointmentConfirmation(APPT, NOW);
    const second = await retryAppointmentConfirmation(APPT, NOW);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(409);
    expect(sendTemplatedMessage).toHaveBeenCalledTimes(1);
    expect(store.rows.filter((r) => r.status !== "FAILED")).toHaveLength(1);
  });

  it("לחיצה כפולה במקביל: אחת מצליחה, אחת 409, שליחה אחת, שורה אחת", async () => {
    store.rows = [failedRow(10)];
    const [a, b] = await Promise.all([
      retryAppointmentConfirmation(APPT, NOW),
      retryAppointmentConfirmation(APPT, NOW),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const refused = [a, b].find((r) => !r.ok);
    expect(refused && !refused.ok && refused.status).toBe(409);
    expect(sendTemplatedMessage).toHaveBeenCalledTimes(1);
    expect(store.rows).toHaveLength(2);
  });

  it("אחרי התקרה (3 כשלים כולל חדש) לא ניתן לנסות שוב", async () => {
    store.rows = [failedRow(30), failedRow(20)];
    sendTemplatedMessage.mockImplementation(async () => {
      // סימולציה: השליחה נכשלה — השורה החדשה הופכת ל-FAILED
      const last = store.rows[store.rows.length - 1];
      last.status = "FAILED";
      last.errorCode = "63016";
    });
    const first = await retryAppointmentConfirmation(APPT, NOW);
    expect(first.ok).toBe(true);
    const later = new Date(NOW.getTime() + 5 * 60_000);
    vi.setSystemTime(later);
    store.rows[store.rows.length - 1].createdAt = NOW;
    const second = await retryAppointmentConfirmation(APPT, later);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(409);
    expect(sendTemplatedMessage).toHaveBeenCalledTimes(1);
  });

  it("כשל בשליחה (throw) → 500 גנרי בלי פרטים", async () => {
    store.rows = [failedRow(10)];
    sendTemplatedMessage.mockRejectedValue(new Error("secret 0501234567 detail"));
    const res = await retryAppointmentConfirmation(APPT, NOW);
    // sendAppointmentConfirmation מעביר את החריגה כלפי מעלה -> 500 גנרי
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(500);
      expect(res.error).toBe(RETRY_MESSAGES.sendFailed);
      expect(res.error).not.toContain("0501234567");
    }
  });
});

describe("retry-confirmation — mock / Twilio", () => {
  it("המודול לא מייבא Twilio / whatsappService ישירות", () => {
    const src = readFileSync(path.resolve(__dirname, "../retry-confirmation.ts"), "utf8");
    const imports = src.split("\n").filter((l) => /^\s*import\b|from\s+["']/.test(l)).join("\n");
    expect(imports).not.toMatch(/twilio/i);
    expect(imports).not.toMatch(/whatsapp\/(whatsapp|service|client|content-api)/i);
    expect(imports).toMatch(/notifications/);
  });
});
