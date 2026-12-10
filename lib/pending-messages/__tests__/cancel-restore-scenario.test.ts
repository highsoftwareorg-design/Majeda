/**
 * Task 21.13/21.14 — תרחיש מקצה לקצה ברמת ה-helpers עם Prisma ממוק-עם-מצב (in-memory):
 * ביטול → שחזור → ביטול חוזר → הזזת תור. אין DB, אין רשת.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const fake = vi.hoisted(() => {
  type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const state = {
    messages: [] as Row[],
    appointments: [] as Row[],
    followUps: [] as Row[],
    seq: 0,
  };

  function matches(row: Row, where: Row): boolean {
    for (const [key, cond] of Object.entries(where)) {
      if (key === "client" || key === "rule") continue;
      if (key === "OR") {
        if (!(cond as Row[]).some((w) => matches(row, w))) return false;
        continue;
      }
      const val = row[key];
      if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
        if ("in" in cond) {
          if (!cond.in.includes(val)) return false;
        } else if ("gte" in cond) {
          if (!(val >= cond.gte)) return false;
        } else if ("not" in cond) {
          if (val === cond.not) return false;
        }
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  }

  const message = {
    findMany: async ({ where }: Row) => state.messages.filter((m) => matches(m, where ?? {})).map((m) => ({ ...m })),
    findUnique: async ({ where }: Row) => {
      const m = state.messages.find((x) => x.id === where.id);
      return m ? { ...m } : null;
    },
    create: async ({ data }: Row) => {
      const row = { id: `msg-${++state.seq}`, createdAt: new Date(), ...data };
      state.messages.push(row);
      return { ...row };
    },
    updateMany: async ({ where, data }: Row) => {
      const hits = state.messages.filter((m) => matches(m, where));
      hits.forEach((m) => Object.assign(m, data));
      return { count: hits.length };
    },
  };
  const appointment = {
    findUnique: async ({ where }: Row) => {
      const a = state.appointments.find((x) => x.id === where.id);
      return a ? { ...a } : null;
    },
    findMany: async ({ where }: Row) => state.appointments.filter((a) => matches(a, where)).map((a) => ({ ...a })),
  };
  const followUp = {
    findUnique: async ({ where }: Row) => {
      const f = state.followUps.find((x) => x.id === where.id);
      return f ? { ...f } : null;
    },
    findMany: async ({ where }: Row) => state.followUps.filter((f) => matches(f, where)).map((f) => ({ ...f })),
    updateMany: async ({ where, data }: Row) => {
      const hits = state.followUps.filter((f) => matches(f, where));
      hits.forEach((f) => Object.assign(f, data));
      return { count: hits.length };
    },
  };
  const prisma = {
    message,
    appointment,
    followUp,
    $transaction: async (fn: (tx: unknown) => unknown) => fn({ message, appointment, followUp }),
  };
  return { state, prisma };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: fake.prisma }));

import {
  cancelReminder,
  cancelFollowUp,
  cancelPendingConfirmation,
  restoreReminder,
  restoreFollowUp,
  restorePendingConfirmation,
} from "@/lib/pending-messages/cancellation";
import { getCanceledMessages } from "@/lib/pending-messages/canceled";
import { isValidCancellation } from "@/lib/pending-messages/constants";

const T0 = new Date("2026-12-04T08:00:00.000Z");
const START = new Date("2026-12-10T09:00:00.000Z");
const MOVED = new Date("2026-12-12T09:00:00.000Z");
const ACTOR = "user-owner-1";
const HOUR = 60 * 60 * 1000;

const TEMPLATE_24H = "appointment_reminder_24h";

/** כמה שורות CANCELED תקפות חוסמות את התזכורת (כפי שה-cron בודק). */
function blockingCount(start: Date): number {
  return fake.state.messages.filter(
    (m) =>
      m.templateId === TEMPLATE_24H &&
      isValidCancellation(m as Parameters<typeof isValidCancellation>[0], start),
  ).length;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  fake.state.messages.length = 0;
  fake.state.appointments.length = 0;
  fake.state.followUps.length = 0;
  fake.state.seq = 0;
  fake.state.appointments.push({
    id: "appt-1",
    clientId: "c1",
    status: "SCHEDULED",
    startTime: START,
    reminder24hSentAt: null,
    reminder3hSentAt: null,
    treatment: { name: "פייסיאל" },
    client: { firstName: "דנה", lastName: "כהן" },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("תרחיש: ביטול → שחזור → ביטול חוזר → הזזת תור", () => {
  it("מחזור מלא של תזכורת 24ש'", async () => {
    // 1. ביטול
    expect(await cancelReminder("appt-1", "reminder_24h", ACTOR)).toMatchObject({ outcome: "canceled" });
    expect(fake.state.messages).toHaveLength(1);
    expect(fake.state.messages[0]).toMatchObject({ status: "CANCELED", templateId: TEMPLATE_24H });
    expect(blockingCount(START)).toBe(1);
    expect((await cancelReminder("appt-1", "reminder_24h", ACTOR)).outcome).toBe("already_canceled");
    expect(fake.state.messages).toHaveLength(1);

    // הרשימה מציגה את הביטול כניתן לשחזור
    let canceled = await getCanceledMessages(T0);
    expect(canceled.rows.map((r) => [r.key, r.canRestore])).toEqual([["reminder_24h:appt-1", true]]);

    // 2. שחזור: UPDATE בלבד (שורה אחת נשארת), לא חוסם, Audit נשמר
    vi.setSystemTime(new Date(T0.getTime() + HOUR));
    const restoreTime = new Date();
    expect(await restoreReminder("appt-1", "reminder_24h", "user-restorer", restoreTime)).toEqual({
      outcome: "restored",
      restoredCount: 1,
    });
    expect(fake.state.messages).toHaveLength(1);
    const restored = fake.state.messages[0];
    expect(restored.status).toBe("RESTORED");
    expect(restored.content).toMatchObject({
      startTime: START.toISOString(),
      canceledBy: ACTOR,
      restoredBy: "user-restorer",
      restoredAt: restoreTime.toISOString(),
    });
    expect(JSON.stringify(restored)).not.toMatch(/phone|"body"/i);
    expect(blockingCount(START)).toBe(0);
    expect((await getCanceledMessages(new Date())).rows).toEqual([]);

    // שחזור כפול אידמפוטנטי
    expect((await restoreReminder("appt-1", "reminder_24h", ACTOR, new Date())).outcome).toBe("already_restored");
    expect(fake.state.messages).toHaveLength(1);

    // 3. ביטול חוזר → שורה חדשה (לא עדכון של RESTORED)
    expect(await cancelReminder("appt-1", "reminder_24h", ACTOR)).toMatchObject({ outcome: "canceled" });
    expect(fake.state.messages.map((m) => m.status).sort()).toEqual(["CANCELED", "RESTORED"]);
    expect(blockingCount(START)).toBe(1);
    expect((await getCanceledMessages(new Date())).rows).toHaveLength(1);

    // 4. הזזת תור: הביטול מיושן — לא חוסם, לא מוצג, לא ניתן לשחזור
    fake.state.appointments[0].startTime = MOVED;
    expect(blockingCount(MOVED)).toBe(0);
    expect((await getCanceledMessages(new Date())).rows).toEqual([]);
    expect(await restoreReminder("appt-1", "reminder_24h", ACTOR, new Date())).toEqual({
      outcome: "not_restorable",
      reason: "stale_cancel",
    });

    // 5. ביטול נוסף על התור שהוזז → שורה חדשה תקפה (3 בסך הכול)
    expect(await cancelReminder("appt-1", "reminder_24h", ACTOR)).toMatchObject({ outcome: "canceled" });
    expect(fake.state.messages).toHaveLength(3);
    expect(blockingCount(MOVED)).toBe(1);
    const afterMove = await getCanceledMessages(new Date());
    expect(afterMove.rows).toHaveLength(1);
    expect(afterMove.rows[0].originalAt).toBe(MOVED.toISOString());

    // 6. שחזור של הביטול החדש מצליח ומשאיר את המיושן כפי שהוא
    expect((await restoreReminder("appt-1", "reminder_24h", ACTOR, new Date())).outcome).toBe("restored");
    expect(blockingCount(MOVED)).toBe(0);
    const staleRow = fake.state.messages.find(
      (m) => m.status === "CANCELED" && m.content.startTime === START.toISOString(),
    );
    expect(staleRow).toBeDefined();
    expect(fake.state.messages).toHaveLength(3);
  });

  it("שחזור לא חוסם תזכורת 3ש' שבוטלה בנפרד (שני מפתחות עצמאיים)", async () => {
    await cancelReminder("appt-1", "reminder_24h", ACTOR);
    await cancelReminder("appt-1", "reminder_3h", ACTOR);
    await restoreReminder("appt-1", "reminder_24h", ACTOR, new Date());
    const rows = (await getCanceledMessages(new Date())).rows;
    expect(rows.map((r) => r.key)).toEqual(["reminder_3h:appt-1"]);
  });

  it("אישור תור: ביטול → שחזור ל-PENDING → ביטול חוזר על אותה שורה", async () => {
    fake.state.messages.push({
      id: "conf-1",
      createdAt: new Date(T0.getTime() - HOUR),
      status: "PENDING",
      sourceType: "appointment",
      sourceId: "appt-1",
      templateId: "appointment_confirmation",
      content: { some: "variables" },
      clientId: "c1",
    });
    fake.state.appointments[0].client.phone = "0500000000";

    expect((await cancelPendingConfirmation("conf-1", ACTOR)).outcome).toBe("canceled");
    expect(fake.state.messages[0].status).toBe("CANCELED");

    expect((await restorePendingConfirmation("conf-1", ACTOR, new Date())).outcome).toBe("restored");
    expect(fake.state.messages[0]).toMatchObject({ status: "PENDING", errorCode: null, errorMessage: null });
    expect(fake.state.messages).toHaveLength(1);
    expect(fake.state.messages[0].content).toMatchObject({ restoredBy: ACTOR });

    expect((await cancelPendingConfirmation("conf-1", ACTOR)).outcome).toBe("canceled");
    expect(fake.state.messages[0].status).toBe("CANCELED");
  });

  it("מעקב: ביטול → שחזור → FollowUp חוזר ל-PENDING; ביטול 'לא מעוניינת' (ללא Audit) נדחה", async () => {
    fake.state.followUps.push(
      {
        id: "fu-1",
        clientId: "c2",
        status: "PENDING",
        scheduledDate: new Date(T0.getTime() + 3 * HOUR),
        messageId: null,
        rule: { clientTemplateId: "post_treatment_followup", treatment: { name: "לייזר" } },
        client: { firstName: "רונית", lastName: "לוי" },
      },
      {
        id: "fu-2",
        clientId: "c3",
        status: "CANCELLED", // ע"י AdminTask — אין שורת Audit
        scheduledDate: new Date(T0.getTime() + 3 * HOUR),
        messageId: null,
        rule: null,
        client: { firstName: "אורית", lastName: "בר" },
      },
    );

    expect((await cancelFollowUp("fu-1", ACTOR)).outcome).toBe("canceled");
    expect(fake.state.followUps[0].status).toBe("CANCELLED");
    expect((await getCanceledMessages(T0)).rows.map((r) => r.key)).toEqual(["followup:fu-1"]);

    expect((await restoreFollowUp("fu-1", ACTOR, T0)).outcome).toBe("restored");
    expect(fake.state.followUps[0].status).toBe("PENDING");
    expect(fake.state.messages[0].status).toBe("RESTORED");
    expect((await getCanceledMessages(T0)).rows).toEqual([]);

    expect(await restoreFollowUp("fu-2", ACTOR, T0)).toEqual({
      outcome: "not_restorable",
      reason: "followup_not_system_cancel",
    });
    expect(fake.state.followUps[1].status).toBe("CANCELLED");

    // ביטול חוזר אחרי שחזור
    expect((await cancelFollowUp("fu-1", ACTOR)).outcome).toBe("canceled");
    expect(fake.state.messages.map((m) => m.status).sort()).toEqual(["CANCELED", "RESTORED"]);
  });
});
