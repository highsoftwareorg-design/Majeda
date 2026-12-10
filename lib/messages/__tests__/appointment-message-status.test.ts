/**
 * בדיקות ל-summarizeAppointmentMessages (task 24.5) — טבלאי.
 *
 * כל התאריכים נקבעים במפורש ב-UTC (ישראל בחורף = UTC+2), כך שהתוצאה אינה תלויה ב-TZ של המכונה.
 * מומלץ להריץ פעמיים: `TZ=UTC` ו-`TZ=Asia/Jerusalem` (ב-PowerShell: `$env:TZ='UTC'; npx vitest run ...`).
 *
 * הרצה: `npx vitest run lib/messages/__tests__/appointment-message-status.test.ts`
 */

import { vi, describe, it, expect } from "vitest";

// מונע טעינת Prisma דרך retry-cap (נדרש רק לבדיקת השוויון של רשימת הקודים החסומים).
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import {
  summarizeAppointmentMessages,
  RETRY_BLOCKED_ERROR_CODES,
  type AppointmentMessageRow,
} from "@/lib/messages/appointment-message-status";
import { CAP_EXCLUDED_ERROR_CODES } from "@/lib/whatsapp/retry-cap";

// שעון ישראל בחורף = UTC+2.
const NOW_TUE_NOON_IL = new Date("2026-12-08T10:00:00Z"); // שלישי 12:00 — שעות שליחה
const NOW_SAT_NOON_IL = new Date("2026-12-05T10:00:00Z"); // שבת 12:00 — שבת
const NOW_TUE_2230_IL = new Date("2026-12-08T20:30:00Z"); // שלישי 22:30 — שעות שקט
const SUN_0800_IL = new Date("2026-12-06T06:00:00Z"); // ראשון 08:00
const WED_0800_IL = new Date("2026-12-09T06:00:00Z"); // רביעי 08:00

const T0 = new Date("2026-12-07T09:00:00Z");
const T1 = new Date("2026-12-07T09:05:00Z");
const T2 = new Date("2026-12-07T09:10:00Z");

function row(
  templateId: string | null,
  status: string,
  createdAt: Date = T0,
  errorCode: string | null = null,
): AppointmentMessageRow {
  return { templateId, status, errorCode, createdAt };
}

const CONF = "appointment_confirmation";
const R24 = "appointment_reminder_24h";
const R3 = "appointment_reminder_3h";

describe("summarizeAppointmentMessages — מצבים בסיסיים", () => {
  it("אין שורות → none לכל הסוגים", () => {
    const s = summarizeAppointmentMessages([], NOW_TUE_NOON_IL);
    for (const k of ["confirmation", "reminder24h", "reminder3h"] as const) {
      expect(s[k].state).toBe("none");
      expect(s[k].text).toBe("אין הודעה");
      expect(s[k].retryable).toBe(false);
      expect(s[k].deferredUntil).toBeNull();
    }
  });

  it.each([
    ["SENT", "sent", "נשלחה"],
    ["DELIVERED", "sent", "נשלחה"],
    ["READ", "sent", "נשלחה"],
    ["MOCK", "mock", "מצב בדיקה – לא נשלחה"],
    ["SENDING", "sending", "בשליחה"],
    ["CANCELED", "canceled", "בוטלה"],
  ])("סטטוס %s → state %s, טקסט %s", (status, state, text) => {
    const s = summarizeAppointmentMessages([row(CONF, status)], NOW_TUE_NOON_IL);
    expect(s.confirmation.state).toBe(state);
    expect(s.confirmation.text).toBe(text);
  });

  it("PENDING בשעות מותרות → sending", () => {
    const s = summarizeAppointmentMessages([row(CONF, "PENDING")], NOW_TUE_NOON_IL);
    expect(s.confirmation.state).toBe("sending");
    expect(s.confirmation.text).toBe("בשליחה");
    expect(s.confirmation.deferredUntil).toBeNull();
  });

  it("FAILED → failed עם errorCode", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "FAILED", T0, "twilio_error")],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("failed");
    expect(s.confirmation.text).toBe("נכשלה");
    expect(s.confirmation.errorCode).toBe("twilio_error");
  });
});

describe("summarizeAppointmentMessages — PENDING מחוץ לשעות שליחה", () => {
  it("PENDING בשבת → pending_deferred, deferredUntil = ראשון 08:00 (שעון ישראל)", () => {
    const s = summarizeAppointmentMessages([row(R24, "PENDING")], NOW_SAT_NOON_IL);
    expect(s.reminder24h.state).toBe("pending_deferred");
    expect(s.reminder24h.deferredUntil?.getTime()).toBe(SUN_0800_IL.getTime());
    expect(s.reminder24h.text).toBe("ממתינה לשעת שליחה (08:00)");
  });

  it("PENDING בשעות שקט (22:30) → deferredUntil = רביעי 08:00", () => {
    const s = summarizeAppointmentMessages([row(R3, "PENDING")], NOW_TUE_2230_IL);
    expect(s.reminder3h.state).toBe("pending_deferred");
    expect(s.reminder3h.deferredUntil?.getTime()).toBe(WED_0800_IL.getTime());
    expect(s.reminder3h.text).toBe("ממתינה לשעת שליחה (08:00)");
  });
});

describe("summarizeAppointmentMessages — בחירת השורה האחרונה", () => {
  it("FAILED ואז SENT → sent (הצלחה מאוחרת גוברת)", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "FAILED", T0, "twilio_error"), row(CONF, "SENT", T1)],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("sent");
    expect(s.confirmation.retryable).toBe(false);
  });

  it("SENT ואז FAILED → failed (הכשל המאוחר גובר)", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "SENT", T0), row(CONF, "FAILED", T1, "twilio_error")],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("failed");
  });

  it("שני FAILED → failed (מהשורה המאוחרת)", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "FAILED", T0, "a"), row(CONF, "FAILED", T1, "b")],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("failed");
    expect(s.confirmation.errorCode).toBe("b");
  });

  it("הסדר במערך אינו משנה — נבחר לפי createdAt", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "SENT", T1), row(CONF, "FAILED", T0, "x")],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("sent");
  });

  it("RESTORED כשורה האחרונה → none", () => {
    const s = summarizeAppointmentMessages(
      [row(R24, "CANCELED", T0), row(R24, "RESTORED", T1)],
      NOW_TUE_NOON_IL,
    );
    expect(s.reminder24h.state).toBe("none");
  });

  it("סוגים בלתי תלויים זה בזה", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "SENT", T0), row(R24, "FAILED", T1, "twilio_error"), row(R3, "MOCK", T2)],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("sent");
    expect(s.reminder24h.state).toBe("failed");
    expect(s.reminder3h.state).toBe("mock");
  });
});

describe("summarizeAppointmentMessages — retryable", () => {
  it("אישור FAILED עם קוד רגיל → retryable", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "FAILED", T0, "twilio_error")],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.retryable).toBe(true);
  });

  it("אישור FAILED ללא errorCode → retryable", () => {
    const s = summarizeAppointmentMessages([row(CONF, "FAILED", T0, null)], NOW_TUE_NOON_IL);
    expect(s.confirmation.retryable).toBe(true);
  });

  it.each(RETRY_BLOCKED_ERROR_CODES.map((c) => [c]))(
    "אישור FAILED עם קוד חסום %s → לא retryable",
    (code) => {
      const s = summarizeAppointmentMessages([row(CONF, "FAILED", T0, code)], NOW_TUE_NOON_IL);
      expect(s.confirmation.state).toBe("failed");
      expect(s.confirmation.retryable).toBe(false);
    },
  );

  it("תזכורת 24ש' FAILED → לא retryable (ה-cron מנסה אוטומטית)", () => {
    const s = summarizeAppointmentMessages([row(R24, "FAILED", T0, "twilio_error")], NOW_TUE_NOON_IL);
    expect(s.reminder24h.state).toBe("failed");
    expect(s.reminder24h.retryable).toBe(false);
  });

  it("תזכורת 3ש' FAILED → לא retryable", () => {
    const s = summarizeAppointmentMessages([row(R3, "FAILED", T0, null)], NOW_TUE_NOON_IL);
    expect(s.reminder3h.retryable).toBe(false);
  });
});

describe("summarizeAppointmentMessages — התעלמות משורות לא רלוונטיות", () => {
  it("תבנית לא מוכרת ו-templateId null מתעלמים", () => {
    const s = summarizeAppointmentMessages(
      [row("some_other_template", "SENT", T1), row(null, "SENT", T2)],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("none");
    expect(s.reminder24h.state).toBe("none");
    expect(s.reminder3h.state).toBe("none");
  });

  it("סטטוס לא מוכר מתעלם ולא דורס שורה קודמת", () => {
    const s = summarizeAppointmentMessages(
      [row(CONF, "SENT", T0), row(CONF, "WEIRD_STATUS", T1)],
      NOW_TUE_NOON_IL,
    );
    expect(s.confirmation.state).toBe("sent");
  });

  it("הטקסט אינו כולל את מזהה התבנית הגולמי", () => {
    const s = summarizeAppointmentMessages([row(R24, "SENT")], NOW_TUE_NOON_IL);
    expect(JSON.stringify(s)).not.toContain("appointment_reminder_24h");
  });
});

describe("RETRY_BLOCKED_ERROR_CODES — שוויון ל-CAP_EXCLUDED_ERROR_CODES", () => {
  it("אותה רשימה כמו בתקרת הכשלונות (lib/whatsapp/retry-cap.ts)", () => {
    expect([...RETRY_BLOCKED_ERROR_CODES].sort()).toEqual([...CAP_EXCLUDED_ERROR_CODES].sort());
  });

  it("כוללת את שלושת קודי הסגירה של אישור תור", () => {
    expect(RETRY_BLOCKED_ERROR_CODES).toEqual(
      expect.arrayContaining(["appointment_not_eligible", "confirmation_expired", "duplicate_run"]),
    );
  });
});
