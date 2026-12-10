/**
 * lib/whatsapp/__tests__/reminders-due-now.test.ts
 * §23 (23.3) — isReminderDueNow (עזר טהור, כלל 6) על לוח שמחושב ב-getReminderSchedule.
 * מועדים כ-UTC מפורש (דצמבר 2026, ישראל = UTC+2); ללא תלות באזור המכונה.
 */

import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: { sendTemplate: vi.fn(), parseWebhookEvent: vi.fn() },
}));

import { getReminderSchedule, isReminderDueNow } from "@/lib/whatsapp/reminders";

const MIN = 60 * 1000;
const OLD = new Date("2026-01-01T00:00:00Z");

/** שעון ישראל בדצמבר (UTC+2) → Date. */
const ist = (y: number, m: number, d: number, h: number, min = 0, sec = 0): Date =>
  new Date(Date.UTC(y, m - 1, d, h - 2, min, sec));

describe("isReminderDueNow — הזזה קדימה / ללא הזזה", () => {
  it("24ש' ללא הזזה (ד׳ 20:50): לא due לפני 20:50, due בדיוק ב-20:50", () => {
    const start = ist(2026, 12, 10, 20, 50);
    const s = getReminderSchedule("24h", start, OLD, ist(2026, 12, 9, 12));
    expect(s.shift).toBe("none");
    expect(isReminderDueNow(s, ist(2026, 12, 9, 20, 49))).toBe(false);
    expect(isReminderDueNow(s, ist(2026, 12, 9, 20, 50))).toBe(true);
  });

  it("3ש' later (ה׳ 10:00 → 08:00): לא due לפני 08:00, due ב-08:00", () => {
    const start = ist(2026, 12, 10, 10);
    const s = getReminderSchedule("3h", start, OLD, ist(2026, 12, 9, 12));
    expect(s.shift).toBe("later");
    expect(isReminderDueNow(s, ist(2026, 12, 10, 7, 59))).toBe(false);
    expect(isReminderDueNow(s, ist(2026, 12, 10, 8, 0))).toBe(true);
  });

  it("24ש' later (§23 תיקון מנהל, א׳ 18:30 → א׳ 08:00): לא due לפני 08:00, due ב-08:00, eligible עד startTime−2ש'", () => {
    const start = ist(2026, 12, 6, 18, 30);
    const s = getReminderSchedule("24h", start, OLD, ist(2026, 12, 2, 12));
    expect(s.shift).toBe("later");
    expect(s.status).toBe("ok");
    expect(s.latestSendAt).toEqual(ist(2026, 12, 6, 16, 30));
    expect(isReminderDueNow(s, ist(2026, 12, 6, 7, 59))).toBe(false);
    expect(isReminderDueNow(s, ist(2026, 12, 6, 8, 0))).toBe(true);
    expect(getReminderSchedule("24h", start, OLD, ist(2026, 12, 6, 16, 30)).eligible).toBe(true);
    expect(getReminderSchedule("24h", start, OLD, ist(2026, 12, 6, 16, 31)).eligible).toBe(false);
  });
});

describe("isReminderDueNow — הקדמה לסוף חלון (earlier): נשלחת בריצה האחרונה בתוך החלון", () => {
  it("24ש' ה׳ 21:30 → ד׳ 21:00: לא due ב-20:54, due ב-20:55 (= סוף חלון − 5ד'), ולא ב-21:00", () => {
    const start = ist(2026, 12, 10, 21, 30);
    const s = getReminderSchedule("24h", start, OLD, ist(2026, 12, 9, 12));
    expect(s.shift).toBe("earlier");
    expect(s.plannedSendAt).toEqual(ist(2026, 12, 9, 21, 0));
    expect(isReminderDueNow(s, ist(2026, 12, 9, 20, 54))).toBe(false);
    expect(isReminderDueNow(s, ist(2026, 12, 9, 20, 55))).toBe(true);
    expect(isReminderDueNow(s, ist(2026, 12, 9, 20, 59, 59))).toBe(true);
    expect(isReminderDueNow(s, ist(2026, 12, 9, 21, 0))).toBe(false);
  });

  it("3ש' שישי 22:00 → שישי 18:00: due ב-17:55, לא ב-18:00", () => {
    const start = ist(2026, 12, 4, 22);
    const s = getReminderSchedule("3h", start, OLD, ist(2026, 12, 4, 10));
    expect(s.plannedSendAt).toEqual(ist(2026, 12, 4, 18));
    expect(isReminderDueNow(s, ist(2026, 12, 4, 17, 54))).toBe(false);
    expect(isReminderDueNow(s, ist(2026, 12, 4, 17, 55))).toBe(true);
    expect(isReminderDueNow(s, ist(2026, 12, 4, 18, 0))).toBe(false);
  });
});

describe("isReminderDueNow — immediate (כלל 12) נשלח גם מחוץ לשעות ושבת", () => {
  // תור א׳ 07:30 (ישראל), נקבע שישי 19:00 → אין רגע מותר בין הקביעה לתור → immediate.
  const start = ist(2026, 12, 6, 7, 30);
  const bookedAt = ist(2026, 12, 4, 19, 0);

  it("נקבע במוצ״ש 23:30 → due מיד בריצה הבאה (02:00 בלילה, מחוץ לשעות)", () => {
    const sBooked = ist(2026, 12, 5, 23, 30);
    const s = getReminderSchedule("24h", start, sBooked, sBooked);
    expect(s.shift).toBe("immediate");
    expect(isReminderDueNow(s, new Date(sBooked.getTime() + 5 * MIN))).toBe(true);
    expect(isReminderDueNow(s, ist(2026, 12, 6, 2, 0))).toBe(true);
  });

  it("נקבע בשישי 19:00 → due בשבת 12:00 (שבת) בלי שער שעות מותרות", () => {
    const checkAt = ist(2026, 12, 5, 12, 0);
    const s = getReminderSchedule("24h", start, bookedAt, checkAt);
    expect(s.shift).toBe("immediate");
    expect(s.outsideAllowedHours).toBe(true);
    expect(isReminderDueNow(s, checkAt)).toBe(true);
  });

  it("לפני bookedAt (= effectiveAt) לא due", () => {
    const s = getReminderSchedule("24h", start, bookedAt, bookedAt);
    expect(isReminderDueNow(s, new Date(bookedAt.getTime() - MIN))).toBe(false);
  });
});

describe("isReminderDueNow — חסימות", () => {
  it("3ש' no_slot (א׳ 09:00) לעולם לא due, גם בזמן מותר", () => {
    const start = ist(2026, 12, 6, 9, 0);
    const s = getReminderSchedule("3h", start, OLD, ist(2026, 12, 5, 12));
    expect(s.status).toBe("no_slot");
    for (let t = ist(2026, 12, 5, 12).getTime(); t < start.getTime(); t += 30 * MIN) {
      expect(isReminderDueNow(s, new Date(t))).toBe(false);
    }
  });

  it("לא זכאית (נקבעה אחרי מועד ה-24ש' + 30ד', תור ה׳ 20:00 שנקבע ד׳ 21:00) → לא due", () => {
    const start = ist(2026, 12, 10, 20, 0);
    const createdAt = ist(2026, 12, 9, 21, 0);
    const s = getReminderSchedule("24h", start, createdAt, createdAt);
    expect(s.eligible).toBe(false);
    expect(isReminderDueNow(s, createdAt)).toBe(false);
  });

  it("הזמן עבר את latestSendAt (24ש': startTime − 12ש') → לא due", () => {
    const start = ist(2026, 12, 10, 20, 0);
    const s = getReminderSchedule("24h", start, OLD, ist(2026, 12, 10, 9, 0));
    expect(isReminderDueNow(s, ist(2026, 12, 10, 9, 0))).toBe(false);
  });
});
