/**
 * בדיקות ל-lib/tasks/failed-messages.ts — משימה 24.10 (d-iii).
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const messageFindMany = vi.hoisted(() => vi.fn());
const apptFindMany = vi.hoisted(() => vi.fn());
const writes = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    message: { findMany: messageFindMany, ...writes },
    appointment: { findMany: apptFindMany, ...writes },
    adminTask: { ...writes },
  },
}));

import {
  deriveFailedMessageTasks,
  getFailedMessageTasks,
  FAILED_MESSAGE_LOOKBACK_MS,
  type FailedMessageRow,
  type FailedMessageAppointment,
} from "@/lib/tasks/failed-messages";

const NOW = new Date("2026-12-05T10:00:00.000Z");
const H = 3600_000;
const T = {
  conf: "appointment_confirmation",
  r24: "appointment_reminder_24h",
  r3: "appointment_reminder_3h",
};

const appt = (over: Partial<FailedMessageAppointment> = {}): FailedMessageAppointment => ({
  id: "a1",
  status: "SCHEDULED",
  startTime: new Date(NOW.getTime() + 24 * H),
  clientId: "c1",
  client: { firstName: "דנה", lastName: "כהן" },
  ...over,
});

const msg = (over: Partial<FailedMessageRow> & { ago?: number } = {}): FailedMessageRow => {
  const { ago = 1, ...rest } = over;
  return {
    sourceType: "appointment",
    sourceId: "a1",
    templateId: T.conf,
    status: "FAILED",
    errorCode: "63016",
    createdAt: new Date(NOW.getTime() - ago * H),
    ...rest,
  };
};

describe("deriveFailedMessageTasks", () => {
  it("כשל בסיסי → משימה אחת עם השדות הנדרשים בלבד", () => {
    const [task, ...rest] = deriveFailedMessageTasks([msg()], [appt()], NOW);
    expect(rest).toHaveLength(0);
    expect(Object.keys(task).sort()).toEqual(
      ["appointmentId", "appointmentStartTime", "clientId", "clientName", "failedAt", "key", "kind", "kindLabel"],
    );
    expect(task.clientName).toBe("דנה כהן");
    expect(task.kind).toBe("confirmation");
    expect(task.kindLabel).toBe("אישור תור");
  });

  it("אין שדות PII מעבר לשם (טלפון/תוכן/errorMessage/errorCode)", () => {
    const dirty = { ...msg(), content: { name: "x" }, phone: "0501234567", errorMessage: "raw" } as FailedMessageRow;
    const a = { ...appt(), client: { firstName: "דנה", lastName: "כהן", phone: "0501234567" } } as FailedMessageAppointment;
    const json = JSON.stringify(deriveFailedMessageTasks([dirty], [a], NOW));
    expect(json).not.toContain("0501234567");
    expect(json).not.toMatch(/phone|content|errorMessage|errorCode|63016|"raw"/);
  });

  it("דה-דופליקציה: כמה FAILED לאותו (תור, סוג) → שורה אחת", () => {
    const tasks = deriveFailedMessageTasks([msg({ ago: 5 }), msg({ ago: 3 }), msg({ ago: 1 })], [appt()], NOW);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].failedAt.getTime()).toBe(NOW.getTime() - 1 * H);
  });

  it("שלושה סוגים לאותו תור → שלוש שורות; מפתחות ייחודיים", () => {
    const tasks = deriveFailedMessageTasks(
      [msg({ templateId: T.conf }), msg({ templateId: T.r24 }), msg({ templateId: T.r3 })],
      [appt()],
      NOW,
    );
    expect(tasks.map((t) => t.kind).sort()).toEqual(["confirmation", "reminder24h", "reminder3h"]);
    expect(new Set(tasks.map((t) => t.key)).size).toBe(3);
  });

  it("FAILED ואחריו SENT/DELIVERED/READ/MOCK/PENDING → נפתר, לא מופיע", () => {
    for (const status of ["SENT", "DELIVERED", "READ", "MOCK", "PENDING", "SENDING"]) {
      const tasks = deriveFailedMessageTasks([msg({ ago: 5 }), msg({ ago: 2, status })], [appt()], NOW);
      expect(tasks, status).toHaveLength(0);
    }
  });

  it("SENT מוקדם ואחריו FAILED → עדיין משימה", () => {
    expect(deriveFailedMessageTasks([msg({ ago: 5, status: "SENT" }), msg({ ago: 2 })], [appt()], NOW)).toHaveLength(1);
  });

  it("הצלחה של סוג אחר לא פותרת כשל של סוג אחר", () => {
    const tasks = deriveFailedMessageTasks(
      [msg({ ago: 5, templateId: T.r24 }), msg({ ago: 2, templateId: T.conf, status: "SENT" })],
      [appt()],
      NOW,
    );
    expect(tasks.map((t) => t.kind)).toEqual(["reminder24h"]);
  });

  it("הצלחה בתור אחר לא פותרת", () => {
    const tasks = deriveFailedMessageTasks(
      [msg({ ago: 5 }), msg({ ago: 2, sourceId: "a2", status: "SENT" })],
      [appt(), appt({ id: "a2" })],
      NOW,
    );
    expect(tasks.map((t) => t.appointmentId)).toEqual(["a1"]);
  });

  it.each(["CANCELED", "COMPLETED", "NO_SHOW"])("תור בסטטוס %s → לא מופיע", (status) => {
    expect(deriveFailedMessageTasks([msg()], [appt({ status })], NOW)).toHaveLength(0);
  });

  it("CONFIRMED מופיע", () => {
    expect(deriveFailedMessageTasks([msg()], [appt({ status: "CONFIRMED" })], NOW)).toHaveLength(1);
  });

  it("תור שעבר / מתחיל בדיוק עכשיו → לא מופיע", () => {
    expect(deriveFailedMessageTasks([msg()], [appt({ startTime: new Date(NOW.getTime() - 1) })], NOW)).toHaveLength(0);
    expect(deriveFailedMessageTasks([msg()], [appt({ startTime: new Date(NOW.getTime()) })], NOW)).toHaveLength(0);
  });

  it("אין תור תואם ברשימה → לא מופיע", () => {
    expect(deriveFailedMessageTasks([msg({ sourceId: "ghost" })], [appt()], NOW)).toHaveLength(0);
  });

  it.each(["appointment_not_eligible", "confirmation_expired", "duplicate_run"])(
    "קוד מוחרג %s → לא מופיע",
    (errorCode) => {
      expect(deriveFailedMessageTasks([msg({ errorCode })], [appt()], NOW)).toHaveLength(0);
    },
  );

  it("errorCode null מופיע", () => {
    expect(deriveFailedMessageTasks([msg({ errorCode: null })], [appt()], NOW)).toHaveLength(1);
  });

  it("כשל מחוץ לחלון 7 ימים לא מופיע; בתוכו (קצה) כן", () => {
    const outside = msg({ ago: 0 });
    outside.createdAt = new Date(NOW.getTime() - FAILED_MESSAGE_LOOKBACK_MS - 1);
    expect(deriveFailedMessageTasks([outside], [appt()], NOW)).toHaveLength(0);
    const edge = msg({ ago: 0 });
    edge.createdAt = new Date(NOW.getTime() - FAILED_MESSAGE_LOOKBACK_MS);
    expect(deriveFailedMessageTasks([edge], [appt()], NOW)).toHaveLength(1);
  });

  it("סוגי מקור/תבנית זרים נתעלמים", () => {
    expect(deriveFailedMessageTasks([msg({ sourceType: "campaign" })], [appt()], NOW)).toHaveLength(0);
    expect(deriveFailedMessageTasks([msg({ templateId: "followup_x" })], [appt()], NOW)).toHaveLength(0);
    expect(deriveFailedMessageTasks([msg({ templateId: null })], [appt()], NOW)).toHaveLength(0);
    expect(deriveFailedMessageTasks([msg({ sourceId: null })], [appt()], NOW)).toHaveLength(0);
  });

  it("מיון לפי מועד התור (הקרוב ראשון)", () => {
    const tasks = deriveFailedMessageTasks(
      [msg({ sourceId: "late" }), msg({ sourceId: "soon" })],
      [
        appt({ id: "late", startTime: new Date(NOW.getTime() + 72 * H) }),
        appt({ id: "soon", startTime: new Date(NOW.getTime() + 2 * H) }),
      ],
      NOW,
    );
    expect(tasks.map((t) => t.appointmentId)).toEqual(["soon", "late"]);
  });

  it("רשימות ריקות → מערך ריק", () => {
    expect(deriveFailedMessageTasks([], [], NOW)).toEqual([]);
  });
});

describe("getFailedMessageTasks (DB ממוקד)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ללא כשלים → [] ואין שליפת תורים", async () => {
    messageFindMany.mockResolvedValue([msg({ status: "SENT" })]);
    expect(await getFailedMessageTasks(NOW)).toEqual([]);
    expect(apptFindMany).not.toHaveBeenCalled();
  });

  it("שאילתות עם סינון חלון/סטטוס/תבניות ו-select מצומצם", async () => {
    messageFindMany.mockResolvedValue([msg()]);
    apptFindMany.mockResolvedValue([appt()]);
    const tasks = await getFailedMessageTasks(NOW);
    expect(tasks).toHaveLength(1);

    const mArg = messageFindMany.mock.calls[0][0];
    expect(mArg.where.sourceType).toBe("appointment");
    expect(mArg.where.templateId.in.sort()).toEqual([T.conf, T.r24, T.r3].sort());
    expect(mArg.where.createdAt.gte.getTime()).toBe(NOW.getTime() - FAILED_MESSAGE_LOOKBACK_MS);
    expect(Object.keys(mArg.select)).not.toEqual(expect.arrayContaining(["content"]));
    expect(mArg.select).not.toHaveProperty("content");
    expect(mArg.select).not.toHaveProperty("errorMessage");

    const aArg = apptFindMany.mock.calls[0][0];
    expect(aArg.where.status.in).toEqual(["SCHEDULED", "CONFIRMED"]);
    expect(aArg.where.startTime.gt.getTime()).toBe(NOW.getTime());
    expect(aArg.where.id.in).toEqual(["a1"]);
    expect(JSON.stringify(aArg.select)).not.toMatch(/phone|email|notes/i);
  });

  it("לא מבצע שום כתיבה ל-DB", async () => {
    messageFindMany.mockResolvedValue([msg()]);
    apptFindMany.mockResolvedValue([appt()]);
    await getFailedMessageTasks(NOW);
    Object.values(writes).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });

  it("ברירת מחדל ל-now (ללא ארגומנט) לא קורסת", async () => {
    messageFindMany.mockResolvedValue([]);
    await expect(getFailedMessageTasks()).resolves.toEqual([]);
  });
});
