/**
 * lib/whatsapp/__tests__/reminder-send-time.test.ts
 * §23 (23.2) — computeReminderSendTime (פונקציה טהורה). מועדים כ-UTC מפורש; ללא תלות באזור המכונה
 * (להרצה גם עם TZ=UTC וגם עם TZ=Asia/Jerusalem). השוואות "אותו יום" נעשות ב-Intl ולא בקוד המימוש.
 *
 * דצמבר 2026: ישראל = UTC+2. 2026-12-04 שישי; 12-05 שבת; 12-06 ראשון; 12-07 שני; 12-10 חמישי; 12-11 שישי.
 */

import { describe, it, expect } from "vitest";
import {
  computeReminderSendTime,
  MAX_24H_EARLINESS_MS,
  MIN_LEAD_3H_MS,
} from "@/lib/whatsapp/reminder-send-time";
import { isAllowedSendTime } from "@/lib/whatsapp/quiet-hours";

const HOUR = 60 * 60 * 1000;

/** שעון ישראל בדצמבר (UTC+2) → Date. */
const ist = (y: number, m: number, d: number, h: number, min = 0): Date =>
  new Date(Date.UTC(y, m - 1, d, h - 2, min));

/** יום קלנדרי ישראלי (YYYY-MM-DD) — Intl, בלתי תלוי במימוש. */
const israelDay = (d: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(d);

describe("24ש' — ללא הזזה / הזזה קדימה-אחורה", () => {
  it("תור ב׳ 08:00 → א׳ 08:00 (האידיאלי מותר, ללא הזזה)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 7, 8));
    expect(r.idealAt).toEqual(ist(2026, 12, 6, 8));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
    expect(r).toMatchObject({ status: "ok", shift: "none", shiftReason: null, outsideAllowedHours: false });
  });

  it("תור א׳ 09:00 → שישי 18:00 (earlier, shabbat; נקודת תכנון = סוף חלון)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 9));
    expect(r.idealAt).toEqual(ist(2026, 12, 5, 9));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 18));
    expect(r).toMatchObject({ status: "ok", shift: "earlier", shiftReason: "shabbat" });
  });

  it("תור א׳ 08:00 → שישי 18:00", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 8));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 18));
    expect(r.shift).toBe("earlier");
  });

  it("תור שבת 10:00 → שישי 10:00 (האידיאלי מותר, ללא הזזה)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 5, 10));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 10));
    expect(r.shift).toBe("none");
  });

  it("תור ה׳ 20:50 → ד׳ 20:50 (מותר, ללא הזזה)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 10, 20, 50));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 9, 20, 50));
    expect(r.shift).toBe("none");
  });

  it("תור ה׳ 21:30 → ד׳ 21:30 שקט → ד׳ 21:00 (earlier, quiet_hours)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 10, 21, 30));
    expect(r.idealAt).toEqual(ist(2026, 12, 9, 21, 30));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 9, 21, 0));
    expect(r).toMatchObject({ status: "ok", shift: "earlier", shiftReason: "quiet_hours" });
  });

  it("תור ב׳ 07:00 (האידיאלי א׳ 07:00 שקט; סוף החלון הקודם שישי 18:00 חסום בתקרה) → דחייה לא׳ 08:00 (later, quiet_hours)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 7, 7));
    expect(r.idealAt).toEqual(ist(2026, 12, 6, 7));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
    expect(r).toMatchObject({ status: "ok", shift: "later", shiftReason: "quiet_hours", outsideAllowedHours: false });
  });

  it("תור א׳ 21:00 (האידיאלי שבת 21:00; סוף החלון שישי 18:00 חסום בתקרה) → דחייה לא׳ 08:00 (later, shabbat)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 21, 0));
    expect(r.idealAt).toEqual(ist(2026, 12, 5, 21, 0));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
    expect(r).toMatchObject({ status: "ok", shift: "later", shiftReason: "shabbat" });
  });

  it("כלל 2א — דחייה לחלון הבא רק אם לא מאוחר מ-startTime−2ש': תור א׳ 20:00 → ok (08:00 ≤ 18:00)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 20, 0));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
    expect(r.shift).toBe("later");
  });

  it("כלל 2א (תיקון מנהל) — תור א׳ 19:00 → ok later, 08:00 א׳ (08:00 ≤ 17:00); לא no_slot", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 19, 0));
    expect(r).toMatchObject({ status: "ok", shift: "later", shiftReason: "shabbat", outsideAllowedHours: false });
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
  });

  it("כלל 2א (תיקון מנהל) — תור א׳ 18:01 (ראשון הראשון מעל התקרה) → ok later, 08:00 א׳", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 18, 1));
    expect(r).toMatchObject({ status: "ok", shift: "later" });
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
  });

  it("כלל 2א — תור א׳ 18:00 בדיוק: עדיין earlier לשישי 18:00 (תקרה 48ש' כוללת), לא later", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 18, 0));
    expect(r).toMatchObject({ status: "ok", shift: "earlier" });
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 18, 0));
  });

  it("כלל 2א — תור א׳ 19:59 → ok later, 08:00 א׳ (גבול העליון של הטווח שנפתח בתיקון)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 19, 59));
    expect(r).toMatchObject({ status: "ok", shift: "later" });
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
  });

  it("כלל 2א — תור שני 07:00 → שליחה ביום א׳ 08:00 (דוגמת הבעלת: בוקר שני → ראשון בבוקר)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 7, 7));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
    expect(israelDay(r.effectiveAt!)).toBe("2026-12-06");
  });

  it("תקרת 48ש' — בדיוק 48ש' לפני התור עדיין מותר (תור א׳ 18:00 → שישי 18:00)", () => {
    const start = ist(2026, 12, 6, 18);
    const r = computeReminderSendTime("24h", start);
    expect(start.getTime() - r.effectiveAt!.getTime()).toBe(MAX_24H_EARLINESS_MS);
    expect(r.status).toBe("ok");
  });
});

describe("24ש' — DST (המרווח הוא 24 שעות מוחלטות)", () => {
  it("שישי 2027-03-26 08:30 IDT → האידיאלי חמישי 07:30 IST (שקט) → רביעי 21:00 IST", () => {
    const start = new Date(Date.UTC(2027, 2, 26, 5, 30));
    const r = computeReminderSendTime("24h", start);
    expect(r.idealAt).toEqual(new Date(Date.UTC(2027, 2, 25, 5, 30)));
    expect(r.effectiveAt).toEqual(new Date(Date.UTC(2027, 2, 24, 19, 0)));
    expect(r.shift).toBe("earlier");
  });

  it("ראשון 2027-10-31 08:30 IST → האידיאלי שבת (IDT) → שישי 18:00 IDT (15:00Z)", () => {
    const start = new Date(Date.UTC(2027, 9, 31, 6, 30));
    const r = computeReminderSendTime("24h", start);
    expect(r.effectiveAt).toEqual(new Date(Date.UTC(2027, 9, 29, 15, 0)));
    expect(r).toMatchObject({ status: "ok", shiftReason: "shabbat" });
  });
});

describe("כלל 12 — שליחה מיידית (24ש' בלבד)", () => {
  it("תור א׳ 07:30 שנקבע במוצ״ש 23:30 → immediate, effectiveAt = bookedAt, מחוץ לשעות", () => {
    const start = ist(2026, 12, 6, 7, 30);
    const bookedAt = ist(2026, 12, 5, 23, 30);
    const r = computeReminderSendTime("24h", start, { bookedAt });
    expect(r).toMatchObject({
      status: "ok",
      shift: "immediate",
      shiftReason: "no_window",
      outsideAllowedHours: true,
    });
    expect(r.effectiveAt).toEqual(bookedAt);
  });

  it("אותו תור שנקבע בחלון מותר (שישי 10:00) → אין immediate; הזזה רגילה לשישי 18:00", () => {
    const start = ist(2026, 12, 6, 7, 30);
    const r = computeReminderSendTime("24h", start, { bookedAt: ist(2026, 12, 4, 10) });
    expect(r.shift).toBe("earlier");
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 18));
    expect(r.outsideAllowedHours).toBe(false);
  });

  it("ללא bookedAt — כלל 12 לא נבדק (אין immediate)", () => {
    const r = computeReminderSendTime("24h", ist(2026, 12, 6, 7, 30));
    expect(r.shift).not.toBe("immediate");
  });
});

describe("3ש' — מועד מותר קרוב, באותו יום, מינימום שעתיים", () => {
  it("תור א׳ 10:00 → א׳ 08:00 (later, quiet_hours)", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 6, 10));
    expect(r.idealAt).toEqual(ist(2026, 12, 6, 7));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
    expect(r).toMatchObject({ status: "ok", shift: "later", shiftReason: "quiet_hours" });
  });

  it("תור א׳ 10:30 → א׳ 08:00 (later)", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 6, 10, 30));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 6, 8));
  });

  it("גבול מינימום השעתיים כולל: תור א׳ 10:00 בדיוק → ok (08:00 = 10:00 − 2ש')", () => {
    expect(computeReminderSendTime("3h", ist(2026, 12, 6, 10)).status).toBe("ok");
  });

  it.each([
    [8, 0],
    [8, 30],
    [9, 0],
    [9, 59],
  ])("תור א׳ %i:%s → no_slot too_early_in_day (לא נשלחת)", (h, min) => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 6, h, min));
    expect(r.status).toBe("no_slot");
    expect(r.noSlotReason).toBe("too_early_in_day");
    expect(r.effectiveAt).toBeNull();
    expect(r.shift).toBe("none");
  });

  it("תור ה׳ 23:50 → ה׳ 20:50 (מותר, ללא הזזה)", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 10, 23, 50));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 10, 20, 50));
    expect(r.shift).toBe("none");
  });

  it("תור ו׳ 22:00 → ו׳ 18:00 (earlier, shabbat; באותו יום)", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 4, 22));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 18));
    expect(r).toMatchObject({ shift: "earlier", shiftReason: "shabbat" });
  });

  it("תור ו׳ 18:30 → ו׳ 15:30 (מותר, ללא הזזה)", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 4, 18, 30));
    expect(r.effectiveAt).toEqual(ist(2026, 12, 4, 15, 30));
    expect(r.shift).toBe("none");
  });

  it("תור ב׳ 00:30 (האידיאלי ראשון-שני בלילה, יום קלנדרי אחר) → no_slot", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 7, 0, 30));
    expect(r.status).toBe("no_slot");
    expect(r.noSlotReason).toBe("too_early_in_day");
  });

  it("תור ב׳ 08:00 → no_slot (אין מועמד באותו יום)", () => {
    expect(computeReminderSendTime("3h", ist(2026, 12, 7, 8)).status).toBe("no_slot");
  });

  it("3ש' לעולם לא immediate, גם כשאין חלון מותר (תור א׳ 07:30 שנקבע במוצ״ש 23:30)", () => {
    const r = computeReminderSendTime("3h", ist(2026, 12, 6, 7, 30), { bookedAt: ist(2026, 12, 5, 23, 30) });
    expect(r.shift).not.toBe("immediate");
    expect(r.status).toBe("no_slot");
  });

  it("DST: שישי 2027-03-26 10:00 IDT → שישי 08:00 IDT (later, באותו יום)", () => {
    const r = computeReminderSendTime("3h", new Date(Date.UTC(2027, 2, 26, 7, 0)));
    expect(r.effectiveAt).toEqual(new Date(Date.UTC(2027, 2, 26, 5, 0)));
    expect(r.shift).toBe("later");
  });

  it("DST: ראשון 2027-10-31 10:00 IST → ראשון 08:00 IST (later)", () => {
    const r = computeReminderSendTime("3h", new Date(Date.UTC(2027, 9, 31, 8, 0)));
    expect(r.effectiveAt).toEqual(new Date(Date.UTC(2027, 9, 31, 6, 0)));
  });
});

describe("תכונות על מטריצה (כל יום בשבוע × שעות × 24ש'/3ש')", () => {
  it("כל התוצאות מקיימות את חוקי הגבולות", () => {
    let cases = 0;
    for (let day = 6; day <= 12; day++) {
      for (let h = 0; h < 24; h++) {
        for (const min of [0, 30]) {
          const start = ist(2026, 12, day, h, min);

          const r24 = computeReminderSendTime("24h", start);
          cases++;
          expect(r24.idealAt.getTime()).toBe(start.getTime() - 24 * HOUR);
          if (r24.status === "ok") {
            // earlier: לא מאוחר מהאידיאלי. later (כלל 2א, נסיגה לחלון הבא): לא מוקדם מהאידיאלי ולא מאוחר מ-startTime−2ש' (MIN_LEAD_3H_MS).
            if (r24.shift !== "later") {
              expect(r24.effectiveAt!.getTime()).toBeLessThanOrEqual(r24.idealAt.getTime());
            } else {
              expect(r24.effectiveAt!.getTime()).toBeGreaterThan(r24.idealAt.getTime());
              expect(r24.effectiveAt!.getTime()).toBeLessThanOrEqual(start.getTime() - MIN_LEAD_3H_MS);
            }
            expect(r24.effectiveAt!.getTime()).toBeGreaterThanOrEqual(start.getTime() - MAX_24H_EARLINESS_MS);
            if (r24.shift === "none") expect(r24.effectiveAt).toEqual(r24.idealAt);
            if (r24.shift === "later") expect(isAllowedSendTime(r24.effectiveAt!)).toBe(true);
            if (r24.shift === "earlier") expect(isAllowedSendTime(r24.effectiveAt!)).toBe(false);
          } else {
            expect(r24.effectiveAt).toBeNull();
          }

          const r3 = computeReminderSendTime("3h", start);
          cases++;
          if (r3.status === "ok") {
            expect(r3.effectiveAt!.getTime()).toBeLessThanOrEqual(start.getTime() - MIN_LEAD_3H_MS);
            expect(israelDay(r3.effectiveAt!)).toBe(israelDay(start));
            if (r3.shift === "none") expect(r3.effectiveAt).toEqual(r3.idealAt);
            if (r3.shift === "later") expect(isAllowedSendTime(r3.effectiveAt!)).toBe(true);
            if (r3.shift === "earlier") expect(isAllowedSendTime(r3.effectiveAt!)).toBe(false);
          } else {
            expect(r3.noSlotReason).toBe("too_early_in_day");
            expect(r3.effectiveAt).toBeNull();
          }
        }
      }
    }
    expect(cases).toBe(7 * 24 * 2 * 2);
  });
});
