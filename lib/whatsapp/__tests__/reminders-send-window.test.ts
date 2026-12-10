/**
 * lib/whatsapp/__tests__/reminders-send-window.test.ts
 * §23 (23.9) — תרחישי אינטגרציה לתזכורות לפי חלון השליחה המותר (הבעלת).
 *
 * Prisma בזיכרון (fake קטן), `sendTemplatedMessage` ממוק (ללא רשת), השעון ממוק דרך `vi.setSystemTime`.
 * ריצות cron כל 5 דקות (`sendReminders24h` / `sendReminders3h`) בין זמן הקביעה למועד התור.
 * כל ציפייה לזמן מחושבת כ"שעון קיר ישראלי" דרך `fromZonedTime` — כך שהתוצאה זהה ב-TZ=UTC וב-TZ=Asia/Jerusalem.
 * נתוני הבדיקה פיקטיביים (ללא PII).
 *
 * הרצה: vitest דרך PowerShell בלבד, פעמיים: TZ=UTC ו-TZ=Asia/Jerusalem.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { fromZonedTime } from "date-fns-tz";

const state = vi.hoisted(() => ({
  appointments: [] as Record<string, unknown>[],
  messages: [] as Record<string, unknown>[],
  messageSeq: 0,
  sendCalls: [] as { templateName: string; at: number }[],
  /** תור תשובות לשליחה: true = הצלחה, false = כשל (FAILED). ברירת מחדל: הצלחה. */
  sendOutcomes: [] as boolean[],
}));

// --- Prisma בזיכרון (תת-קבוצה של where; OR מדולג — ספירת FAILED נבדקת לפי status/templateId/sourceId) ---

const OPERATORS = ["in", "notIn", "not", "gte", "lte", "gt", "lt"];

function comparable(v: unknown): unknown {
  return v instanceof Date ? v.getTime() : v;
}

function isOperatorObject(c: unknown): c is Record<string, unknown> {
  if (c === null || typeof c !== "object" || c instanceof Date) return false;
  const keys = Object.keys(c);
  return keys.length > 0 && keys.every((k) => OPERATORS.includes(k));
}

function matchValue(value: unknown, cond: unknown): boolean {
  if (isOperatorObject(cond)) {
    const v = comparable(value);
    for (const [op, raw] of Object.entries(cond)) {
      const a = comparable(raw);
      if (op === "in" && !(raw as unknown[]).some((x) => comparable(x) === v)) return false;
      if (op === "notIn" && (raw as unknown[]).some((x) => comparable(x) === v)) return false;
      if (op === "not" && v === a) return false;
      if (op === "gte" && !((v as number) >= (a as number))) return false;
      if (op === "gt" && !((v as number) > (a as number))) return false;
      if (op === "lte" && !((v as number) <= (a as number))) return false;
      if (op === "lt" && !((v as number) < (a as number))) return false;
    }
    return true;
  }
  if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) return true;
  return comparable(value) === comparable(cond);
}

function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  for (const key of Object.keys(where)) {
    if (key === "OR" || key === "AND") continue;
    if (!(key in row)) continue;
    if (!matchValue(row[key], where[key])) return false;
  }
  return true;
}

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    appointment: {
      findMany: async (args: { where?: Record<string, unknown> }) =>
        state.appointments.filter((a) => matchesWhere(a, args.where)),
      updateMany: async (args: { where?: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = state.appointments.filter((a) => matchesWhere(a, args.where));
        for (const row of rows) Object.assign(row, args.data);
        return { count: rows.length };
      },
    },
    message: {
      findMany: async (args: { where?: Record<string, unknown> }) =>
        state.messages.filter((m) => matchesWhere(m, args.where)),
      findFirst: async (args: { where?: Record<string, unknown> }) =>
        state.messages.find((m) => matchesWhere(m, args.where)) ?? null,
      count: async (args: { where?: Record<string, unknown> }) =>
        state.messages.filter((m) => matchesWhere(m, args.where)).length,
      create: async (args: { data: Record<string, unknown> }) => {
        state.messageSeq += 1;
        const row = { id: `msg-${state.messageSeq}`, errorCode: null, errorMessage: null, ...args.data };
        state.messages.push(row);
        return { id: row.id };
      },
    },
    followUp: { findMany: async () => [] },
    campaign: { findMany: async () => [] },
    whatsAppTemplate: { findMany: async () => [], findUnique: async () => null },
  },
}));

// --- מצב real (כדי שתקרת FAILED ותביעה/שחרור יופעלו) ---

vi.mock("@/lib/whatsapp/mode", () => ({
  isRealMode: () => true,
}));

const TEST_CLINIC_ADDRESS = "כתובת בדיקה";

vi.mock("@/lib/whatsapp/send-with-template", () => ({
  getClinicAddress: () => TEST_CLINIC_ADDRESS,
  MISSING_CLINIC_ADDRESS_CODE: "missing_clinic_address",
  MISSING_CLINIC_ADDRESS_MESSAGE: "כתובת מרפאה חסרה",
  sendTemplatedMessage: async (args: { templateName: string; messageId: string }) => {
    state.sendCalls.push({ templateName: args.templateName, at: Date.now() });
    const ok = state.sendOutcomes.length > 0 ? state.sendOutcomes.shift() !== false : true;
    const row = state.messages.find((m) => m.id === args.messageId);
    if (row) {
      row.status = ok ? "SENT" : "FAILED";
      row.errorCode = ok ? null : "provider_error";
    }
    return { ok };
  },
}));

// --- imports אחרי המוקים ---

import { sendReminders24h, sendReminders3h } from "@/lib/whatsapp/reminders";
import { getPendingMessages } from "@/lib/pending-messages/list";

// --- עזרים ---

const TZ = "Asia/Jerusalem";
const FIVE_MIN = 5 * 60 * 1000;

type Kind = "24h" | "3h";
const TEMPLATE: Record<Kind, string> = {
  "24h": "appointment_reminder_24h",
  "3h": "appointment_reminder_3h",
};

/** שעון קיר ישראלי → Date (מוחלט). */
function il(wall: string): Date {
  return fromZonedTime(wall, TZ);
}

function setupAppointment(startTime: Date, createdAt: Date, extraMessages: Record<string, unknown>[] = []): void {
  state.appointments = [
    {
      id: "apt-1",
      clientId: "client-1",
      startTime,
      createdAt,
      status: "SCHEDULED",
      reminder24hSentAt: null,
      reminder3hSentAt: null,
      client: { id: "client-1", firstName: "לקוחה", lastName: "לדוגמה", phone: "0500000000" },
      treatment: { name: "טיפול בדיקה" },
    },
  ];
  state.messages = [...extraMessages];
  state.messageSeq = 0;
  state.sendCalls = [];
}

/** ריצות cron כל 5 דקות בין from ל-to (כולל). מחזיר את זמני השליחה של הסוג. */
async function runTicks(kind: Kind, from: Date, to: Date): Promise<number[]> {
  for (let t = from.getTime(); t <= to.getTime(); t += FIVE_MIN) {
    vi.setSystemTime(t);
    if (kind === "24h") await sendReminders24h();
    else await sendReminders3h();
  }
  return state.sendCalls.filter((c) => c.templateName === TEMPLATE[kind]).map((c) => c.at);
}

function sentAt(...walls: string[]): number[] {
  return walls.map((w) => il(w).getTime());
}

const CANCELED_FOR = (startTime: Date) => ({
  id: "msg-cancel",
  sourceType: "appointment",
  sourceId: "apt-1",
  templateId: "appointment_reminder_24h",
  status: "CANCELED",
  content: { appointmentId: "apt-1", startTime: startTime.toISOString() },
  errorCode: "canceled_by_admin",
});

describe("§23.9 — תרחישי חלון שליחה לתזכורות (cron + list)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    state.appointments = [];
    state.messages = [];
    state.sendCalls = [];
    state.sendOutcomes = [];
  });

  it("(א) 24ש', תור א׳ 09:00 → לא נשלחת לפני שישי 17:55; נשלחת פעם אחת ב-17:55 (לא ב-18:00 ואילך)", async () => {
    const start = il("2026-12-13T09:00:00");
    setupAppointment(start, il("2026-12-09T12:00:00"));
    const sends = await runTicks("24h", il("2026-12-09T12:00:00"), start);
    expect(sends).toEqual(sentAt("2026-12-11T17:55:00"));
    expect(state.appointments[0].reminder24hSentAt).not.toBeNull();
  });

  it("(ב) 3ש', תור א׳ 10:00 → נשלחת א׳ 08:00 בלבד", async () => {
    const start = il("2026-12-13T10:00:00");
    setupAppointment(start, il("2026-12-12T20:00:00"));
    const sends = await runTicks("3h", il("2026-12-12T20:00:00"), start);
    expect(sends).toEqual(sentAt("2026-12-13T08:00:00"));
  });

  it("(ג) 3ש', תור ב׳ 08:00 → לא נשלחת באף ריצה: אין Message ואין חותמת; הרשימה מציגה too_early_in_day בלי מועד", async () => {
    const start = il("2026-12-14T08:00:00");
    const booked = il("2026-12-13T12:00:00");
    setupAppointment(start, booked);

    vi.setSystemTime(booked);
    const { rows } = await getPendingMessages(booked);
    const row = rows.find((r) => r.kind === "reminder_3h");
    expect(row?.reasonCode).toBe("too_early_in_day");
    expect(row?.noSendTime).toBe(true);

    const sends = await runTicks("3h", booked, start);
    expect(sends).toEqual([]);
    expect(state.messages.filter((m) => m.templateId === TEMPLATE["3h"])).toEqual([]);
    expect(state.appointments[0].reminder3hSentAt).toBeNull();
  });

  it("(ג') תור שנקבע במוצ״ש 23:30 לראשון 07:30 → 24ש' נשלחת בריצה הראשונה אחרי הקביעה (מחוץ לשעות); 3ש' לא נשלחת", async () => {
    const booked = il("2026-12-12T23:30:00");
    const start = il("2026-12-13T07:30:00");

    setupAppointment(start, booked);
    const sends24 = await runTicks("24h", booked, start);
    expect(sends24).toEqual([booked.getTime()]);

    setupAppointment(start, booked);
    const sends3 = await runTicks("3h", booked, start);
    expect(sends3).toEqual([]);
  });

  it("(ד) תור שנקבע אחרי effectiveAt+30ד׳ → אין תזכורת 24ש' ואין Message", async () => {
    const start = il("2026-12-13T09:00:00");
    const booked = il("2026-12-11T18:35:00"); // אחרי 18:00+30ד׳ (המועד בפועל של התזכורת)
    setupAppointment(start, booked);
    const sends = await runTicks("24h", booked, start);
    expect(sends).toEqual([]);
    expect(state.messages).toEqual([]);
  });

  it("(ה) תור שנקבע שישי 17:50 לראשון 09:00 → catch-up רק ב-17:55 (לא אחרי 18:00)", async () => {
    const start = il("2026-12-13T09:00:00");
    const booked = il("2026-12-11T17:50:00");
    setupAppointment(start, booked);
    const sends = await runTicks("24h", booked, start);
    expect(sends).toEqual(sentAt("2026-12-11T17:55:00"));
  });

  it("(ו) FAILED פעמיים ואז הצלחה — שלוש ניסיונות בלבד, כל אחד בריצה נפרדת", async () => {
    const start = il("2026-12-15T10:00:00");
    setupAppointment(start, il("2026-12-11T09:00:00"));
    state.sendOutcomes = [false, false, true];
    const sends = await runTicks("24h", il("2026-12-11T09:00:00"), start);
    // תור ג׳ 10:00 → תזכורת 24ש' אידיאלית = ב׳ 10:00 (מותר): ניסיונות ב-10:00, 10:05, 10:10.
    expect(sends).toEqual(sentAt("2026-12-14T10:00:00", "2026-12-14T10:05:00", "2026-12-14T10:10:00"));
    expect(state.messages.filter((m) => m.status === "FAILED")).toHaveLength(2);
    expect(state.messages.filter((m) => m.status === "SENT")).toHaveLength(1);
  });

  it("(ו') FAILED 3 → cap_reached ואין ניסיון רביעי", async () => {
    const start = il("2026-12-15T10:00:00");
    const booked = il("2026-12-11T09:00:00");
    setupAppointment(start, booked);
    state.sendOutcomes = [false, false, false, false, false];
    const sends = await runTicks("24h", booked, start);
    expect(sends).toHaveLength(3);
    expect(state.messages.filter((m) => m.status === "FAILED")).toHaveLength(3);

    // הרשימה בזמן שעדיין זכאית (לפני latestSendAt = ב׳ 22:00): מוצגת כ-cap_reached.
    vi.setSystemTime(il("2026-12-14T11:00:00"));
    const { rows } = await getPendingMessages(il("2026-12-14T11:00:00"));
    expect(rows.find((r) => r.kind === "reminder_24h")?.reasonCode).toBe("cap_reached");
  });

  it("(ז) ביטול תקף לפני מועד השליחה → אין שליחה; שחזור לפני latestSendAt → נשלחת בריצה הבאה", async () => {
    const start = il("2026-12-15T10:00:00");
    const booked = il("2026-12-11T09:00:00");
    setupAppointment(start, booked, [CANCELED_FOR(start)]);

    // המועד המתוכנן: ב׳ 10:00 (= startTime−24ש'). ביטול תקף חוסם גם בזמן המועד.
    const beforeRestore = await runTicks("24h", booked, il("2026-12-14T11:55:00"));
    expect(beforeRestore).toEqual([]);

    // שחזור ב-12:00 ביום ב׳ — אחרי המועד, לפני latestSendAt (= startTime−12ש' = ב׳ 22:00): נשלחת בריצה הבאה.
    state.messages[0].status = "RESTORED";
    const afterRestore = await runTicks("24h", il("2026-12-14T12:00:00"), il("2026-12-14T12:05:00"));
    expect(afterRestore).toEqual(sentAt("2026-12-14T12:00:00"));
  });

  it("(ז') הזזת תור (startTime חדש) — הביטול הישן לא חוסם; המועד החדש נשלח", async () => {
    const oldStart = il("2026-12-15T10:00:00");
    const newStart = il("2026-12-15T12:00:00");
    const booked = il("2026-12-11T09:00:00");
    setupAppointment(newStart, booked, [CANCELED_FOR(oldStart)]);
    const sends = await runTicks("24h", booked, newStart);
    expect(sends).toEqual(sentAt("2026-12-14T12:00:00"));
  });

  it("(ח) DST: תור א׳ 2027-03-28 09:00 (אחרי מעבר לשעון קיץ) → נשלחת שישי 2027-03-26 17:55 IDT", async () => {
    const start = il("2027-03-28T09:00:00");
    const booked = il("2027-03-24T12:00:00");
    setupAppointment(start, booked);
    const sends = await runTicks("24h", booked, start);
    expect(sends).toEqual(sentAt("2027-03-26T17:55:00"));
  });

  it("(ח') DST: תור א׳ 2027-10-31 09:00 (יום מעבר לשעון חורף) → נשלחת שישי 2027-10-29 17:55", async () => {
    const start = il("2027-10-31T09:00:00");
    const booked = il("2027-10-27T12:00:00");
    setupAppointment(start, booked);
    const sends = await runTicks("24h", booked, start);
    expect(sends).toEqual(sentAt("2027-10-29T17:55:00"));
  });

  it("(ח'') DST: תור ב׳ 2027-03-29 08:00 + 3ש' לאחר מעבר לשעון קיץ → לא נשלחת (מוקדם מדי ביום)", async () => {
    const start = il("2027-03-29T08:00:00");
    setupAppointment(start, il("2027-03-28T12:00:00"));
    expect(await runTicks("3h", il("2027-03-28T12:00:00"), start)).toEqual([]);
  });

  it("(ח''') DST: תור א׳ 2027-10-31 10:00 + 3ש' → נשלחת 08:00 שעון חורף, שהוא 06:00Z (אותה תוצאה בכל TZ של המכונה)", async () => {
    const start = il("2027-10-31T10:00:00");
    setupAppointment(start, il("2027-10-30T20:00:00"));
    const sends = await runTicks("3h", il("2027-10-30T20:00:00"), start);
    expect(sends).toEqual([new Date("2027-10-31T06:00:00.000Z").getTime()]);
  });
});
