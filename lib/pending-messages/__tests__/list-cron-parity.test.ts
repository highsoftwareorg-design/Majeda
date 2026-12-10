/**
 * lib/pending-messages/__tests__/list-cron-parity.test.ts
 * §23 (23.7) — זהות בין רשימת "הודעות ממתינות" (`getPendingMessages`) לבין ריצות ה-cron
 * (`sendReminders24h` / `sendReminders3h`).
 *
 * לכל תור במטריצה (7 ימים × שעות 07:00–23:00 בצעד שעה × סוג תזכורת × שבוע רגיל + שני שבועות סביב מעברי DST)
 * ולכל זמן קביעה (bookedAt — כולל מקרי כלל 12 ותקרת 48ש' / נסיגה 24ש' לחלון הבא):
 *  (א) שורה שאינה מופיעה ברשימה בזמן הקביעה ⇒ ה-cron לא שולח אותה אף פעם.
 *  (ב) שורה `too_early_in_day` / `earliness_cap` (no_slot) ⇒ לא נשלחת כלל.
 *  (ג) שורה מוצגת ⇒ נשלחת בדיוק פעם אחת, ב-[plannedSendAt − 5ד, plannedSendAt + 5ד), ובשעה מותרת
 *      (פרט ל-`immediate_outside_hours`, כלל 12). לעולם לא ב-21:00 ואילך (ושישי 18:00 ואילך).
 *  (ד) תזכורת שנשלחה לא נשלחת שוב בריצות הבאות (ספירת sendTemplatedMessage = 1), גם במצב mock.
 *  (ה) נסיגת 24ש' לחלון הבא (`moved_later`, תיקון מנהל כלל 2א): latestSendAt = startTime − 2ש'
 *      (נבדק גם בריצה בודדת על גבול ה-latest).
 *
 * הסימולציה: ריצות cron כל 5 דקות מזמן הקביעה ועד מועד התור. השעון ממוק דרך `vi.setSystemTime`.
 * Prisma הוא fake קטן בזיכרון; שליחת WhatsApp ממוקת (ללא רשת). נתוני הבדיקה פיקטיביים (ללא PII).
 * הרצה: vitest דרך PowerShell בלבד, גם עם TZ=UTC וגם עם TZ=Asia/Jerusalem.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { fromZonedTime } from "date-fns-tz";

// --- מצב משותף למוקים (נוצר לפני ה-imports) ---

const state = vi.hoisted(() => ({
  realMode: false,
  appointments: [] as Record<string, unknown>[],
  messages: [] as Record<string, unknown>[],
  messageSeq: 0,
  sendCalls: [] as { templateName: string; at: number }[],
}));

// --- Prisma בזיכרון (תת-קבוצה של where: שוויון, null, in/notIn/not, טווחי זמן) ---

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
  // פילטר על relation (למשל client: { phone: ... }) — לא רלוונטי לנתוני הבדיקה, מדולג.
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

// --- מצב ריצה (real / mock) ---

vi.mock("@/lib/whatsapp/mode", () => ({
  isRealMode: () => state.realMode,
}));

// --- שליחת תבנית ממוקת: ספירה בלבד (בלי רשת) ---

const TEST_CLINIC_ADDRESS = "כתובת בדיקה";

vi.mock("@/lib/whatsapp/send-with-template", () => ({
  getClinicAddress: () => TEST_CLINIC_ADDRESS,
  MISSING_CLINIC_ADDRESS_CODE: "missing_clinic_address",
  MISSING_CLINIC_ADDRESS_MESSAGE: "כתובת מרפאה חסרה",
  sendTemplatedMessage: async (args: { templateName: string; messageId: string }) => {
    state.sendCalls.push({ templateName: args.templateName, at: Date.now() });
    const row = state.messages.find((m) => m.id === args.messageId);
    if (row) row.status = state.realMode ? "SENT" : "MOCK";
    return { ok: true };
  },
}));

// --- imports אחרי המוקים ---

import { getPendingMessages } from "@/lib/pending-messages/list";
import { sendReminders24h, sendReminders3h } from "@/lib/whatsapp/reminders";
import { isAllowedSendTime } from "@/lib/whatsapp/quiet-hours";

// --- קבועים ועזרים ---

const TZ = "Asia/Jerusalem";
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const CRON_TICK_MS = 5 * MINUTE_MS;
const MIN_LEAD_3H_MS = 2 * HOUR_MS;

type Kind = "24h" | "3h";

const TEMPLATE: Record<Kind, string> = {
  "24h": "appointment_reminder_24h",
  "3h": "appointment_reminder_3h",
};

/** סיבות שבהן השורה מוצגת אך לא תישלח (no_slot). */
const NO_SLOT_REASONS = ["too_early_in_day", "earliness_cap"];

/**
 * שבועות במטריצה (יום ראשון כ"עוגן"):
 * - 2026-12-06: שבוע רגיל.
 * - 2027-03-21: מעבר לשעון קיץ ביום שישי 2027-03-26 (בתוך השבוע).
 * - 2027-10-31: מעבר לשעון חורף ביום ראשון 2027-10-31 (ביום העוגן עצמו).
 */
const ANCHORS = [
  { label: "שבוע רגיל", sunday: "2026-12-06" },
  { label: "מעבר לשעון קיץ (שישי 26.3.2027)", sunday: "2027-03-21" },
  { label: "מעבר לשעון חורף (ראשון 31.10.2027)", sunday: "2027-10-31" },
] as const;

const MODES = [
  { label: "mock", realMode: false },
  { label: "real", realMode: true },
] as const;

/** זמני קביעה (שעות לפני התור) לכל סוג: כולל תקרת 48ש' (72ש'), נסיגה (30ש'), כלל 12 (8ש'). */
const BOOKING_LEAD_HOURS: Record<Kind, number[]> = {
  "24h": [72, 8],
  "3h": [24, 6],
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** שעון קיר ישראלי → Date (מילישניות מוחלטות). */
function israelTime(day: string, hour: number): Date {
  return fromZonedTime(`${day}T${pad2(hour)}:00:00`, TZ);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** כל התורים במטריצה לשבוע: 7 ימים × 07:00–23:00. */
function weekStartTimes(sunday: string): Date[] {
  const out: Date[] = [];
  for (let d = 0; d < 7; d++) {
    for (let h = 7; h <= 23; h++) out.push(israelTime(addDays(sunday, d), h));
  }
  return out;
}

function resetState(realMode: boolean, startTime: Date, createdAt: Date): void {
  state.realMode = realMode;
  state.messages = [];
  state.messageSeq = 0;
  state.sendCalls = [];
  state.appointments = [
    {
      id: `apt-${startTime.getTime()}`,
      clientId: "client-test",
      startTime,
      createdAt,
      status: "SCHEDULED",
      reminder24hSentAt: null,
      reminder3hSentAt: null,
      client: { id: "client-test", firstName: "לקוחה", lastName: "לדוגמה", phone: "0500000000" },
      treatment: { name: "טיפול בדיקה" },
    },
  ];
}

interface RunOutcome {
  /** שורת התזכורת ברשימה בזמן הקביעה (undefined = מוסתרת). */
  row: { plannedSendAt: string; reasonCode: string; idealSendAt?: string } | undefined;
  /** זמני השליחה (מילישניות) של תזכורת הסוג הנבדק. */
  sends: number[];
}

async function runCron(kind: Kind, ticks: number[]): Promise<number[]> {
  const sends: number[] = [];
  for (const t of ticks) {
    vi.setSystemTime(t);
    const before = state.sendCalls.length;
    if (kind === "24h") await sendReminders24h();
    else await sendReminders3h();
    for (let i = before; i < state.sendCalls.length; i++) {
      if (state.sendCalls[i].templateName === TEMPLATE[kind]) sends.push(state.sendCalls[i].at);
    }
  }
  return sends;
}

/** ריצות cron כל 5 דקות מזמן הקביעה ועד מועד התור (כולל). */
function fullTicks(bookedAt: Date, startTime: Date): number[] {
  const ticks: number[] = [];
  for (let t = bookedAt.getTime(); t <= startTime.getTime(); t += CRON_TICK_MS) ticks.push(t);
  return ticks;
}

async function simulate(kind: Kind, startTime: Date, bookedAt: Date, realMode: boolean): Promise<RunOutcome> {
  resetState(realMode, startTime, bookedAt);
  vi.setSystemTime(bookedAt);
  const { rows } = await getPendingMessages(bookedAt);
  const row = rows.find((r) => r.kind === `reminder_${kind}`);
  const sends = await runCron(kind, fullTicks(bookedAt, startTime));
  return { row, sends };
}

interface Failure {
  kind: Kind;
  startTime: string;
  bookedAt: string;
  problem: string;
}

/** בודק את ארבע טענות הזהות (א)–(ד) לתור אחד והוסף כשלים לרשימה. */
function checkParity(kind: Kind, startTime: Date, bookedAt: Date, out: RunOutcome, failures: Failure[]): void {
  const fail = (problem: string) =>
    failures.push({ kind, startTime: startTime.toISOString(), bookedAt: bookedAt.toISOString(), problem });

  // (ד) לא נשלחת יותר מפעם אחת (גם במצב mock; ריצות חוזרות אחרי השליחה).
  if (out.sends.length > 1) fail(`נשלחה ${out.sends.length} פעמים`);

  // (א) שורה מוסתרת ⇒ לא נשלחת.
  if (!out.row) {
    if (out.sends.length > 0) fail("שורה מוסתרת ברשימה אך ה-cron שלח");
    return;
  }

  // (ב) no_slot ⇒ לא נשלחת כלל.
  if (NO_SLOT_REASONS.includes(out.row.reasonCode)) {
    if (out.sends.length > 0) fail(`שורה ${out.row.reasonCode} אך ה-cron שלח`);
    return;
  }

  // (ג) שורה מוצגת ⇒ נשלחת פעם אחת בחלון [planned−5ד, planned+5ד), בשעה מותרת (פרט ל-immediate).
  if (out.sends.length !== 1) {
    fail(`שורה מוצגת (${out.row.reasonCode}) נשלחה ${out.sends.length} פעמים`);
    return;
  }
  const planned = Date.parse(out.row.plannedSendAt);
  const at = out.sends[0];
  if (at < planned - CRON_TICK_MS || at >= planned + CRON_TICK_MS) {
    fail(`נשלחה ב-${new Date(at).toISOString()} מחוץ לחלון הפער של plannedSendAt=${out.row.plannedSendAt}`);
  }
  if (out.row.reasonCode !== "immediate_outside_hours" && !isAllowedSendTime(new Date(at))) {
    fail(`נשלחה בשעה לא מותרת (${new Date(at).toISOString()})`);
  }
}

describe("§23.7 — זהות list ↔ cron (מטריצה: 7 ימים × 07:00–23:00 × סוג × שבועות/DST)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    state.appointments = [];
    state.messages = [];
    state.sendCalls = [];
  });

  for (const mode of MODES) {
    for (const kind of ["24h", "3h"] as const) {
      for (const anchor of ANCHORS) {
        // מצב mock רץ על השבוע הרגיל בלבד (זמן ריצה); מצב real — על שלושת השבועות.
        if (!mode.realMode && anchor !== ANCHORS[0]) continue;
        it(
          `${kind} · ${mode.label} · ${anchor.label}`,
          async () => {
            const failures: Failure[] = [];
            let movedLater = 0;
            let visible = 0;
            let hidden = 0;
            let noSlot = 0;

            for (const startTime of weekStartTimes(anchor.sunday)) {
              for (const lead of BOOKING_LEAD_HOURS[kind]) {
                const bookedAt = new Date(startTime.getTime() - lead * HOUR_MS);
                const out = await simulate(kind, startTime, bookedAt, mode.realMode);
                if (out.row) {
                  visible++;
                  if (out.row.reasonCode === "moved_later") movedLater++;
                  if (NO_SLOT_REASONS.includes(out.row.reasonCode)) noSlot++;
                } else {
                  hidden++;
                }
                checkParity(kind, startTime, bookedAt, out, failures);
              }
            }

            // כיסוי: המטריצה חייבת לכלול שורות גלויות, ואת מסלולי ההשתקה הרלוונטיים לסוג
            // (24ש': הסתרה ב-8ש' לפני התור; 3ש': no_slot — אין מועמד באותו יום, ההסתרה לא נוצרת).
            expect(visible).toBeGreaterThan(0);
            if (kind === "24h") {
              expect(hidden).toBeGreaterThan(0);
              // (ה) נסיגת 24ש' לחלון הבא (`moved_later`, latestSendAt = startTime−2ש') חייבת להופיע במטריצה.
              expect(movedLater).toBeGreaterThan(0);
            } else {
              expect(noSlot).toBeGreaterThan(0);
            }
            expect(failures.slice(0, 20).map((f) => `${f.kind} start=${f.startTime} booked=${f.bookedAt} ${f.problem}`)).toEqual([]);
          },
          600_000,
        );
      }
    }
  }
});

describe("§23.7 — נסיגת 24ש' לחלון הבא: latestSendAt = startTime − 2ש' (cron על הגבול)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ראשון 2026-12-06 19:00 (שישי ביום קודם ≈49ש' לפני התור, מעבר לתקרת 48ש') → נסיגה לראשון 08:00.
  const START = israelTime("2026-12-06", 19);
  const BOOKED = israelTime("2026-12-06", 7);
  const PLANNED_LATER = israelTime("2026-12-06", 8);
  const LATEST = new Date(START.getTime() - MIN_LEAD_3H_MS); // 17:00

  for (const mode of MODES) {
    it(`${mode.label}: הרשימה מציגה moved_later ב-08:00, וה-cron שולח רק כשהריצה ב-startTime−2ש' (ולא אחריה)`, async () => {
      resetState(mode.realMode, START, BOOKED);
      vi.setSystemTime(BOOKED);
      const { rows } = await getPendingMessages(BOOKED);
      const row = rows.find((r) => r.kind === "reminder_24h");
      expect(row).toBeDefined();
      expect(row?.reasonCode).toBe("moved_later");
      expect(Date.parse(row!.plannedSendAt)).toBe(PLANNED_LATER.getTime());

      // ריצה בודדת על הגבול (17:00): נשלחת. ריצה בודדת אחריו (17:05): לא נשלחת.
      const onBoundary = await runCron("24h", [LATEST.getTime()]);
      expect(onBoundary).toEqual([LATEST.getTime()]);
    });

    it(`${mode.label}: ריצה אחרי startTime−2ש' לא שולחת (latestSendAt נשמר)`, async () => {
      resetState(mode.realMode, START, BOOKED);
      const afterBoundary = await runCron("24h", [LATEST.getTime() + CRON_TICK_MS]);
      expect(afterBoundary).toEqual([]);
    });
  }
});
