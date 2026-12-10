/**
 * lib/whatsapp/__tests__/reminders-schedule.test.ts
 * Task 21.2 — בדיקות ל-getReminderSchedule (עזר טהור) עם שעון קבוע ועם quiet-hours האמיתי (לא ממוק).
 *
 * התאריכים: דצמבר 2026 (שעון חורף, ישראל = UTC+2). 2026-12-04 = יום שישי; 12-05 שבת; 12-06 ראשון;
 * 12-09 רביעי; 12-10 חמישי.
 */

import { vi, describe, it, expect } from "vitest";

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: { sendTemplate: vi.fn(), parseWebhookEvent: vi.fn() },
}));

import {
  getReminderSchedule,
  getReminderWindow,
  getReminderEligibility,
  isBookedTooLateForReminder,
  REMINDER_WINDOW_SLACK_MS,
  type ReminderKind,
} from "@/lib/whatsapp/reminders";

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;
const OLD = new Date("2026-01-01T00:00:00Z");
const NOMINAL: Record<ReminderKind, number> = { "24h": 24 * HOUR, "3h": 3 * HOUR };
const CUTOFF: Record<ReminderKind, number> = { "24h": 12 * HOUR, "3h": 1 * HOUR };

describe("getReminderSchedule — תור בעוד 3 ימים (24h)", () => {
  // חמישי 10.12 10:00 ישראל
  const start = new Date("2026-12-10T08:00:00Z");
  const now = new Date("2026-12-07T09:00:00Z");

  it("earliest = נומינלי; ללא דחייה; eligible; לא מדולג", () => {
    const s = getReminderSchedule("24h", start, OLD, now);
    expect(s.eligible).toBe(true);
    expect(s.earliestSendAt).toEqual(new Date("2026-12-09T08:00:00Z"));
    expect(s.plannedSendAt).toEqual(s.earliestSendAt);
    expect(s.latestSendAt).toEqual(new Date(start.getTime() - 12 * HOUR));
    expect(s.deferral).toBeNull();
    expect(s.willBeSkipped).toBe(false);
  });

  it("3h: אותו תור — nominal/latest של 3h/1h (הנומינלי 07:00 ישראל = שעות שקט -> 08:00, עדיין לפני ה-cutoff)", () => {
    const s = getReminderSchedule("3h", start, OLD, now);
    expect(s.earliestSendAt).toEqual(new Date(start.getTime() - 3 * HOUR));
    // שונה ב-23.3: latestSendAt של 3ש' = startTime − MIN_LEAD (שעתיים), לא startTime − 1ש'
    expect(s.latestSendAt).toEqual(new Date(start.getTime() - 2 * HOUR));
    expect(s.deferral).toBe("quiet_hours");
    expect(s.plannedSendAt).toEqual(new Date("2026-12-10T06:00:00Z"));
    expect(s.willBeSkipped).toBe(false);
  });

  it("הנומינלי כבר עבר (catch-up): earliest = now", () => {
    const lateNow = new Date("2026-12-09T08:20:00Z"); // בתוך החלון, אחרי הנומינלי
    const s = getReminderSchedule("24h", start, OLD, lateNow);
    // שונה ב-23.3: earliestSendAt = idealAt (לא now); הזמן כבר עבר — הריצה הבאה (מותרת) שולחת
    expect(s.earliestSendAt).toEqual(new Date("2026-12-09T08:00:00Z"));
    expect(s.plannedSendAt).toEqual(s.earliestSendAt);
    expect(s.willBeSkipped).toBe(false);
  });
});

describe("getReminderSchedule — נקבע מאוחר", () => {
  it("תור בעוד 20 שעות ל-24h (נקבע עכשיו): eligible=false, willBeSkipped=true", () => {
    const now = new Date("2026-12-09T08:00:00Z");
    const start = new Date(now.getTime() + 20 * HOUR);
    const s = getReminderSchedule("24h", start, now, now);
    expect(s.eligible).toBe(false);
    expect(s.willBeSkipped).toBe(true);
    // הסכמה עם העזר הקיים
    expect(isBookedTooLateForReminder("24h", start, now)).toBe(true);
  });

  it("תור בעוד 20 שעות ל-3h: כן eligible (הנומינלי כבר עבר אבל נקבע לפני גבול החלון)", () => {
    const now = new Date("2026-12-09T08:00:00Z");
    const start = new Date(now.getTime() + 20 * HOUR);
    const s = getReminderSchedule("3h", start, now, now);
    expect(s.eligible).toBe(true);
  });

  it("נקבע בדיוק בגבול העליון (startTime - נומינלי + 30ד') -> עדיין eligible; דקה אחריו -> לא", () => {
    const start = new Date("2026-12-10T08:00:00Z");
    const edge = new Date(start.getTime() - 24 * HOUR + REMINDER_WINDOW_SLACK_MS);
    const now = new Date(edge.getTime());
    expect(getReminderSchedule("24h", start, edge, now).eligible).toBe(true);
    expect(getReminderSchedule("24h", start, new Date(edge.getTime() + MIN), now).eligible).toBe(false);
  });
});

describe("getReminderSchedule — דחייה לשעות שקט", () => {
  it("נומינלי ב-22:00 ישראל -> 08:00 למחרת, deferral=quiet_hours", () => {
    // חמישי 10.12 22:00 ישראל = 20:00Z; הנומינלי: רביעי 22:00 ישראל = 20:00Z 9.12
    const start = new Date("2026-12-10T20:00:00Z");
    const now = new Date("2026-12-08T10:00:00Z");
    const s = getReminderSchedule("24h", start, OLD, now);
    expect(s.earliestSendAt).toEqual(new Date("2026-12-09T20:00:00Z"));
    expect(s.deferral).toBe("quiet_hours");
    // שונה ב-23.3: הקדמה לסוף החלון (ד׳ 21:00 ישראל) במקום דחייה לבוקר (ה׳ 08:00)
    expect(s.plannedSendAt).toEqual(new Date("2026-12-09T19:00:00Z"));
    expect(s.latestSendAt).toEqual(new Date("2026-12-10T08:00:00Z")); // 10:00 ישראל
    expect(s.willBeSkipped).toBe(false);
  });

  it("3h: נומינלי בשעות שקט ואין מועמד מותר באותו יום (התור ב-02:00) -> no_slot, willBeSkipped=true (eligible עדיין true)", () => {
    // שונה ב-23.3: חמישי 10.12 02:00 ישראל = 00:00Z. אין מועמד באותו יום (08:00 מאוחר מ-שעתיים לפני) → no_slot
    const start = new Date("2026-12-10T00:00:00Z");
    const now = new Date("2026-12-09T12:00:00Z");
    const s = getReminderSchedule("3h", start, OLD, now);
    expect(s.status).toBe("no_slot");
    expect(s.noSlotReason).toBe("too_early_in_day");
    expect(s.deferral).toBeNull();
    expect(s.eligible).toBe(true);
    expect(s.willBeSkipped).toBe(true);
  });

  it("בלי דחייה: בדיוק ב-08:00 ובדיוק לפני 21:00 ישראל מותר", () => {
    // 3h: נומינלי = 08:00 ישראל (06:00Z) ; start = 11:00 ישראל = 09:00Z
    const s1 = getReminderSchedule("3h", new Date("2026-12-10T09:00:00Z"), OLD, new Date("2026-12-10T03:00:00Z"));
    expect(s1.deferral).toBeNull();
    // 3h: נומינלי = 20:59 ישראל
    const s2 = getReminderSchedule("3h", new Date("2026-12-10T21:59:00Z"), OLD, new Date("2026-12-10T10:00:00Z"));
    expect(s2.deferral).toBeNull();
  });
});

describe("getReminderSchedule — דחייה לשבת", () => {
  it("נומינלי בשבת 21:00 ישראל -> ראשון 08:00 (כלל 2א: תקרת 48ש' חסמה את שישי 18:00), deferral=shabbat", () => {
    // ראשון 6.12 21:00 ישראל = 19:00Z; נומינלי 24h = שבת 5.12 21:00 ישראל = 19:00Z
    const start = new Date("2026-12-06T19:00:00Z");
    const now = new Date("2026-12-02T10:00:00Z");
    const s = getReminderSchedule("24h", start, OLD, now);
    // שונה ב-§23 (תיקון מנהל, כלל 2א): שישי 18:00 מחוץ לתקרת 48ש' → נסיגה לתחילת החלון הבא (ראשון 08:00),
    // כי 08:00 לא מאוחר מ-startTime−2ש' (ראשון 19:00). לא no_slot. (לאישור הבעלת — ראו Notes §23.)
    // latestSendAt של נסיגה (`later`) = startTime−2ש' (לא −12ש').
    expect(s.earliestSendAt).toEqual(new Date("2026-12-05T19:00:00Z"));
    expect(s.plannedSendAt).toEqual(new Date("2026-12-06T06:00:00Z")); // ראשון 08:00 ישראל
    expect(s.shift).toBe("later");
    expect(s.status).toBe("ok");
    expect(s.deferral).toBe("shabbat");
    expect(s.willBeSkipped).toBe(false);
  });

  it("כלל 2א (תיקון מנהל) — ראשון 19:00 ישראל: 08:00 לא מאוחר מ-startTime−2ש' (17:00) → later, לא no_slot, willBeSkipped=false", () => {
    const start = new Date("2026-12-06T17:00:00Z"); // ראשון 19:00 ישראל
    const s = getReminderSchedule("24h", start, OLD, new Date("2026-12-02T10:00:00Z"));
    expect(s.status).toBe("ok");
    expect(s.shift).toBe("later");
    expect(s.plannedSendAt).toEqual(new Date("2026-12-06T06:00:00Z")); // ראשון 08:00 ישראל
    expect(s.latestSendAt).toEqual(new Date("2026-12-06T15:00:00Z")); // ראשון 17:00 ישראל = startTime−2ש'
    expect(s.willBeSkipped).toBe(false);
  });

  it("כלל 2א — ראשון 19:59 ישראל: מועד 08:00 ו-latestSendAt = startTime−2ש' (17:59 ישראל)", () => {
    const start = new Date("2026-12-06T17:59:00Z"); // ראשון 19:59 ישראל
    const s = getReminderSchedule("24h", start, OLD, new Date("2026-12-02T10:00:00Z"));
    expect(s.shift).toBe("later");
    expect(s.plannedSendAt).toEqual(new Date("2026-12-06T06:00:00Z"));
    expect(s.latestSendAt).toEqual(new Date("2026-12-06T15:59:00Z"));
  });

  it("שבת קודמת לשעות שקט כשחופפות (שישי 19:00 ישראל)", () => {
    // שבת 5.12 19:00 ישראל = 17:00Z; נומינלי = שישי 19:00 ישראל = 17:00Z 4.12 (שבת + שעות שקט? 19:00 אינו שקט)
    const start = new Date("2026-12-05T17:00:00Z");
    const now = new Date("2026-12-01T10:00:00Z");
    const s = getReminderSchedule("24h", start, OLD, now);
    expect(s.earliestSendAt).toEqual(new Date("2026-12-04T17:00:00Z"));
    expect(s.deferral).toBe("shabbat");
  });

  it("שישי 22:00 ישראל (גם שקט וגם שבת) -> deferral=shabbat", () => {
    const start = new Date("2026-12-05T20:00:00Z"); // שבת 22:00 ישראל; נומינלי שישי 22:00
    const s = getReminderSchedule("24h", start, OLD, new Date("2026-12-01T10:00:00Z"));
    expect(s.deferral).toBe("shabbat");
  });

  it("נומינלי בשבת והמועד שנדחה אחרי ה-cutoff -> willBeSkipped=true", () => {
    // שבת 5.12 14:00 ישראל = 12:00Z => נומינלי 24h = שישי 14:00 (מותר). נבחר 3h: start = שבת 14:00; נומינלי = שבת 11:00 ישראל
    const start = new Date("2026-12-05T12:00:00Z");
    const s = getReminderSchedule("3h", start, OLD, new Date("2026-12-04T10:00:00Z"));
    // שונה ב-23.3: שבת 14:00 (3ש'): אין מועמד באותו יום → no_slot במקום דחייה לראשון
    expect(s.status).toBe("no_slot");
    expect(s.deferral).toBeNull();
    expect(s.willBeSkipped).toBe(true);
  });
});

describe("getReminderSchedule — אחרי ה-cutoff", () => {
  it("now אחרי latestSendAt -> eligible=false, willBeSkipped=true", () => {
    const start = new Date("2026-12-10T08:00:00Z");
    const s = getReminderSchedule("24h", start, OLD, new Date(start.getTime() - 11 * HOUR));
    expect(s.eligible).toBe(false);
    expect(s.willBeSkipped).toBe(true);
  });

  it("now בדיוק ב-latestSendAt -> עדיין eligible", () => {
    const start = new Date("2026-12-10T08:00:00Z");
    const s = getReminderSchedule("24h", start, OLD, new Date(start.getTime() - 12 * HOUR));
    expect(s.eligible).toBe(true);
  });
});

describe("getReminderSchedule — התאמה ל-getReminderWindow / getReminderEligibility", () => {
  const start = new Date("2026-12-10T08:00:00Z");

  for (const kind of ["24h", "3h"] as ReminderKind[]) {
    it(`${kind}: latestSendAt הוא גבול החלון (from) — התור זכאי ב-latest ולא אחריו`, () => {
      const s = getReminderSchedule(kind, start, OLD, new Date(start.getTime() - NOMINAL[kind]));
      if (kind === "24h") {
        expect(getReminderWindow(kind, s.latestSendAt).from).toEqual(start);
        expect(getReminderEligibility(kind, start, s.latestSendAt)).toBe(true);
        expect(getReminderEligibility(kind, start, new Date(s.latestSendAt.getTime() + 1))).toBe(false);
      } else {
        // שונה ב-23.3: 3ש' latest = startTime − שעתיים (MIN_LEAD); חלון §17 הישן (startTime − 1ש') כבר לא תואם
        expect(s.latestSendAt).toEqual(new Date(start.getTime() - 2 * HOUR));
        expect(getReminderSchedule(kind, start, OLD, s.latestSendAt).eligible).toBe(true);
        expect(getReminderSchedule(kind, start, OLD, new Date(s.latestSendAt.getTime() + 1)).eligible).toBe(false);
      }
    });

    it(`${kind}: eligible תואם getReminderEligibility לכל now מפתיחת החלון ואילך (תור ותיק)`, () => {
      const windowOpens = start.getTime() - NOMINAL[kind] - REMINDER_WINDOW_SLACK_MS;
      for (let offset = 0; offset <= NOMINAL[kind]; offset += 15 * MIN) {
        const now = new Date(windowOpens + offset);
        if (kind === "24h") {
          expect(getReminderSchedule(kind, start, OLD, now).eligible).toBe(getReminderEligibility(kind, start, now));
        } else {
          // שונה ב-23.3: 3ש' זכאי עד startTime − שעתיים (לא עד שעה לפני)
          expect(getReminderSchedule(kind, start, OLD, now).eligible).toBe(
            now.getTime() <= start.getTime() - 2 * HOUR,
          );
        }
      }
      // מעבר לגבול ה-cutoff שניהם false
      const past = new Date(start.getTime() - CUTOFF[kind] + 5 * MIN);
      expect(getReminderSchedule(kind, start, OLD, past).eligible).toBe(false);
      if (kind === "24h") expect(getReminderEligibility(kind, start, past)).toBe(false);
    });

    it(`${kind}: eligible לפי כלל 7 (createdAt <= effectiveAt + 30ד')`, () => {
      const nowInWindow = new Date(start.getTime() - NOMINAL[kind]);
      for (const delta of [-HOUR, 0, REMINDER_WINDOW_SLACK_MS, REMINDER_WINDOW_SLACK_MS + MIN, HOUR]) {
        const createdAt = new Date(start.getTime() - NOMINAL[kind] + delta);
        if (kind === "24h") {
          // 24ש': effectiveAt = idealAt (מותר בתור הנבדק), ולכן זהה ל-isBookedTooLateForReminder
          const tooLate = isBookedTooLateForReminder(kind, start, createdAt);
          expect(getReminderSchedule(kind, start, createdAt, nowInWindow).eligible).toBe(!tooLate);
        } else {
          // שונה ב-23.3: 3ש' — effectiveAt = 08:00 ישראל (start − 2ש'), לכן זכאי עד effectiveAt + 30ד'
          const expected = createdAt.getTime() <= start.getTime() - 2 * HOUR + REMINDER_WINDOW_SLACK_MS;
          expect(getReminderSchedule(kind, start, createdAt, nowInWindow).eligible).toBe(expected);
        }
      }
    });
  }

  it("earliestSendAt של 24h מאוחר ב-30 דקות מפתיחת חלון ה-cron (פער מתועד, OQ בסעיף 21)", () => {
    const s = getReminderSchedule("24h", start, OLD, new Date("2026-12-01T00:00:00Z"));
    const windowOpensAt = start.getTime() - NOMINAL["24h"] - REMINDER_WINDOW_SLACK_MS;
    expect(s.earliestSendAt.getTime() - windowOpensAt).toBe(30 * MIN);
  });
});
