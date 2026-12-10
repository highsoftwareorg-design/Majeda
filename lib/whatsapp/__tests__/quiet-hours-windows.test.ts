/**
 * lib/whatsapp/__tests__/quiet-hours-windows.test.ts
 * §23 (23.1) — עזרי חלונות שליחה מותרים (טהורים). מועדים מוגדרים כ-UTC מפורש, כך שהבדיקות
 * לא תלויות באזור הזמן של המכונה: הרצה גם עם TZ=UTC וגם עם TZ=Asia/Jerusalem.
 *
 * דצמבר 2026 = שעון חורף (ישראל = UTC+2). 2026-12-04 = שישי; 12-05 שבת; 12-06 ראשון; 12-07 שני.
 * מעברי DST (ישראל, אומתו מול Intl): שישי 2027-03-26 02:00 IST→IDT (UTC+3); ראשון 2027-10-31 02:00 IDT→IST (UTC+2).
 */

import { describe, it, expect } from "vitest";
import {
  isAllowedSendTime,
  getAllowedWindowEndAtOrBefore,
  getAllowedWindowStartAtOrAfter,
  hasAllowedInstantBetween,
} from "@/lib/whatsapp/quiet-hours";

/** שעון ישראל בדצמבר (UTC+2) → Date. */
const ist = (y: number, m: number, d: number, h: number, min = 0): Date =>
  new Date(Date.UTC(y, m - 1, d, h - 2, min));

describe("isAllowedSendTime — ימי א׳–ה׳ (גבולות בדיוק, ללא שוליים)", () => {
  // שני 2026-12-07
  it.each([
    [7, 59, false],
    [8, 0, true],
    [20, 59, true],
    [21, 0, false],
  ])("שני %i:%s IST → %s", (h, min, expected) => {
    expect(isAllowedSendTime(ist(2026, 12, 7, h, min))).toBe(expected);
  });

  it("20:59:59.999 מותר; 21:00:00.000 אסור (ללא שוליים של 15 דקות)", () => {
    expect(isAllowedSendTime(new Date(ist(2026, 12, 7, 21, 0).getTime() - 1))).toBe(true);
    expect(isAllowedSendTime(ist(2026, 12, 7, 21, 0))).toBe(false);
    expect(isAllowedSendTime(ist(2026, 12, 7, 20, 45))).toBe(true);
  });
});

describe("isAllowedSendTime — שישי (חלון עד 18:00) ושבת", () => {
  it.each([
    [17, 59, true],
    [18, 0, false],
  ])("שישי %i:%s IST → %s", (h, min, expected) => {
    expect(isAllowedSendTime(ist(2026, 12, 4, h, min))).toBe(expected);
  });

  it("שישי 08:00 מותר (תחילת החלון)", () => {
    expect(isAllowedSendTime(ist(2026, 12, 4, 8, 0))).toBe(true);
  });

  it.each([
    [0, 0],
    [12, 0],
    [22, 59],
    [23, 0],
  ])("שבת %i:%s IST → אסור", (h, min) => {
    expect(isAllowedSendTime(ist(2026, 12, 5, h, min))).toBe(false);
  });
});

describe("isAllowedSendTime — ראשון", () => {
  it.each([
    [7, 59, false],
    [8, 0, true],
  ])("ראשון %i:%s IST → %s", (h, min, expected) => {
    expect(isAllowedSendTime(ist(2026, 12, 6, h, min))).toBe(expected);
  });
});

describe("getAllowedWindowEndAtOrBefore", () => {
  it("date מותר → מחזיר את date עצמו", () => {
    const d = ist(2026, 12, 7, 10, 0);
    expect(getAllowedWindowEndAtOrBefore(d)).toEqual(d);
  });

  it("אחרי 21:00 ביום א׳–ה׳ → סוף החלון = 21:00 בדיוק (ללא שוליים)", () => {
    expect(getAllowedWindowEndAtOrBefore(ist(2026, 12, 7, 21, 30))).toEqual(ist(2026, 12, 7, 21, 0));
  });

  it("שבת → סוף החלון הקודם = שישי 18:00", () => {
    expect(getAllowedWindowEndAtOrBefore(ist(2026, 12, 5, 12, 0))).toEqual(ist(2026, 12, 4, 18, 0));
  });

  it("בוקר ראשון מוקדם (07:30) → סוף החלון הקודם = שישי 18:00 (שבת + שעות שקט)", () => {
    expect(getAllowedWindowEndAtOrBefore(ist(2026, 12, 6, 7, 30))).toEqual(ist(2026, 12, 4, 18, 0));
  });

  it("שני 07:00 (בתוך שעות שקט) → סוף החלון הקודם = ראשון 21:00 (החלון 08:00–21:00 של ראשון)", () => {
    expect(getAllowedWindowEndAtOrBefore(ist(2026, 12, 7, 7, 0))).toEqual(ist(2026, 12, 6, 21, 0));
  });

  it("ראשון 07:59 → סוף החלון הקודם = שישי 18:00 (שבת וש' שקט בין לבין)", () => {
    expect(getAllowedWindowEndAtOrBefore(ist(2026, 12, 6, 7, 59))).toEqual(ist(2026, 12, 4, 18, 0));
  });

  it("סוף חלון מדויק למילישנייה: 2 דקות אחרי 21:00 → 21:00", () => {
    expect(getAllowedWindowEndAtOrBefore(ist(2026, 12, 9, 21, 2))).toEqual(ist(2026, 12, 9, 21, 0));
  });
});

describe("getAllowedWindowStartAtOrAfter", () => {
  it("date מותר → מחזיר את date עצמו", () => {
    const d = ist(2026, 12, 9, 9, 0);
    expect(getAllowedWindowStartAtOrAfter(d)).toEqual(d);
  });

  it("בלילה (שני 23:00) → תחילת החלון הבא = שלישי 08:00", () => {
    expect(getAllowedWindowStartAtOrAfter(ist(2026, 12, 7, 23, 0))).toEqual(ist(2026, 12, 8, 8, 0));
  });

  it("שבת → תחילת החלון הבא = ראשון 08:00", () => {
    expect(getAllowedWindowStartAtOrAfter(ist(2026, 12, 5, 12, 0))).toEqual(ist(2026, 12, 6, 8, 0));
  });

  it("שישי 18:00 (תחילת שבת) → ראשון 08:00", () => {
    expect(getAllowedWindowStartAtOrAfter(ist(2026, 12, 4, 18, 0))).toEqual(ist(2026, 12, 6, 8, 0));
  });
});

describe("hasAllowedInstantBetween", () => {
  it("טווח לילי בלבד (שני 21:00 → שלישי 08:00 בדיוק, בלעדי) → false", () => {
    expect(hasAllowedInstantBetween(ist(2026, 12, 7, 21, 0), ist(2026, 12, 8, 8, 0))).toBe(false);
  });

  it("טווח לילי שמסתיים ב-08:00:00.001 → true (הרגע 08:00:00.000 נכלל)", () => {
    expect(
      hasAllowedInstantBetween(ist(2026, 12, 7, 21, 0), new Date(ist(2026, 12, 8, 8, 0).getTime() + 1)),
    ).toBe(true);
  });

  it("טווח שחוצה 08:00 → true", () => {
    expect(hasAllowedInstantBetween(ist(2026, 12, 7, 7, 0), ist(2026, 12, 7, 9, 0))).toBe(true);
  });

  it("from מותר → true", () => {
    expect(hasAllowedInstantBetween(ist(2026, 12, 7, 10, 0), ist(2026, 12, 7, 10, 1))).toBe(true);
  });

  it("טווח ריק (from >= to) → false", () => {
    expect(hasAllowedInstantBetween(ist(2026, 12, 7, 10, 0), ist(2026, 12, 7, 10, 0))).toBe(false);
  });

  it("שבת מלאה (שישי 18:00 → ראשון 07:59) → false", () => {
    expect(hasAllowedInstantBetween(ist(2026, 12, 4, 18, 0), ist(2026, 12, 6, 7, 59))).toBe(false);
  });
});

describe("מעברי DST של ישראל (ללא תלות באזור המכונה)", () => {
  // שישי 2027-03-26: IDT (UTC+3) מ-02:00. 08:00 IDT = 05:00Z; 18:00 IDT = 15:00Z.
  it("שישי 2027-03-26: 07:59 IDT אסור, 08:00 IDT מותר", () => {
    expect(isAllowedSendTime(new Date(Date.UTC(2027, 2, 26, 4, 59)))).toBe(false);
    expect(isAllowedSendTime(new Date(Date.UTC(2027, 2, 26, 5, 0)))).toBe(true);
  });

  it("שישי 2027-03-26: 17:59 IDT מותר, 18:00 IDT אסור", () => {
    expect(isAllowedSendTime(new Date(Date.UTC(2027, 2, 26, 14, 59)))).toBe(true);
    expect(isAllowedSendTime(new Date(Date.UTC(2027, 2, 26, 15, 0)))).toBe(false);
  });

  it("סוף חלון שישי 2027-03-26 = 18:00 IDT (15:00Z), וזה אותו רגע גם ב-UTC וגם ב-Asia/Jerusalem", () => {
    expect(getAllowedWindowEndAtOrBefore(new Date(Date.UTC(2027, 2, 26, 16, 0)))).toEqual(
      new Date(Date.UTC(2027, 2, 26, 15, 0)),
    );
  });

  // ראשון 2027-10-31: IST (UTC+2) מ-02:00 IDT (=23:00Z שבת). 08:00 IST = 06:00Z.
  it("ראשון 2027-10-31: 07:59 IST אסור, 08:00 IST מותר", () => {
    expect(isAllowedSendTime(new Date(Date.UTC(2027, 9, 31, 5, 59)))).toBe(false);
    expect(isAllowedSendTime(new Date(Date.UTC(2027, 9, 31, 6, 0)))).toBe(true);
  });

  it("תחילת החלון אחרי השבת של 2027-10-31 (ראשון 08:00 IST) נמצאת נכון", () => {
    expect(getAllowedWindowStartAtOrAfter(new Date(Date.UTC(2027, 9, 30, 12, 0)))).toEqual(
      new Date(Date.UTC(2027, 9, 31, 6, 0)),
    );
  });
});
