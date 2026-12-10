/**
 * §23 (23.8) — PendingMessagesList: מועד שליחה, מועד אידיאלי, שורת no_slot (ללא מועד ללא ביטול), axe.
 * נתוני הבדיקה פיקטיביים. שעון ישראל: 2026-12-10 09:00Z = 11:00.
 */

import React from "react";
import { vi, describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { axe } from "jest-axe";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { PendingMessagesList } from "@/components/pending-messages/PendingMessagesList";
import type { PendingMessageRow } from "@/lib/pending-messages/constants";

const PLANNED = "2026-12-10T09:00:00.000Z"; // 11:00 שעון ישראל
const IDEAL = "2026-12-09T19:00:00.000Z"; // 21:00 שעון ישראל (דוגמה להזזה מוקדמת)

function row(overrides: Partial<PendingMessageRow> = {}): PendingMessageRow {
  return {
    key: "reminder_24h:appt-1",
    kind: "reminder_24h",
    clientId: "c1",
    clientName: "דנה כהן",
    typeLabel: "תזכורת 24 שעות",
    relatedLabel: "תור: טיפול בדיקה",
    plannedSendAt: PLANNED,
    reasonCode: "waiting_for_time",
    reasonText: "ממתין לשעת השליחה",
    canCancel: true,
    ...overrides,
  };
}

/** ה-DOM כולל גם כרטיסי נייד וגם טבלת דסקטופ (מוסתרת בCSS); בודקים בתוך שניהם. */
function renderList(rows: PendingMessageRow[]) {
  return render(<PendingMessagesList initialRows={rows} truncated={false} />);
}

describe("PendingMessagesList — מועד שליחה והערת מועד אידיאלי (23.8)", () => {
  it("שורה רגילה: מוצג מועד השליחה בפועל ואין הערת מועד אידיאלי", () => {
    const { container } = renderList([row()]);
    expect(container.querySelectorAll(`time[datetime="${PLANNED}"]`).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/המועד האידיאלי היה/).length).toBe(0);
  });

  it("moved_earlier: מוצג המועד בפועל והערה עם המועד האידיאלי", () => {
    const { container } = renderList([
      row({ reasonCode: "moved_earlier", reasonText: "הוקדמה לשעת שליחה מותרת (שעות שקט/שבת)", idealSendAt: IDEAL }),
    ]);
    expect(container.querySelectorAll(`time[datetime="${PLANNED}"]`).length).toBeGreaterThan(0);
    expect(container.querySelectorAll(`time[datetime="${IDEAL}"]`).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/המועד האידיאלי היה/).length).toBeGreaterThan(0);
  });

  it("too_early_in_day: בלי מועד שליחה, בלי כפתור ביטול, עם הטקסט המדויק", () => {
    const { container } = renderList([
      row({
        reasonCode: "too_early_in_day",
        reasonText: "לא תישלח – מוקדם מדי ביום (תזכורת 3 שעות נשלחת רק באותו יום; תזכורת 24 שעות ואישור התור נשלחים)",
        canCancel: false,
        noSendTime: true,
      }),
    ]);
    expect(container.querySelectorAll(`time[datetime="${PLANNED}"]`).length).toBe(0);
    expect(screen.getAllByText(/^לא תישלח – מוקדם מדי ביום/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "ביטול שליחה" })).toBeNull();
  });

  it("earliness_cap: בלי מועד שליחה ובלי כפתור ביטול", () => {
    const { container } = renderList([
      row({
        reasonCode: "earliness_cap",
        reasonText: "לא תישלח – אין שעת שליחה מותרת בתוך 48 שעות לפני התור",
        canCancel: false,
        noSendTime: true,
      }),
    ]);
    expect(container.querySelectorAll(`time[datetime="${PLANNED}"]`).length).toBe(0);
    expect(screen.queryByRole("button", { name: "ביטול שליחה" })).toBeNull();
  });

  it("immediate_outside_hours: הטקסט מוצג", () => {
    renderList([
      row({
        reasonCode: "immediate_outside_hours",
        reasonText: "תישלח מיד – אין שעת שליחה מותרת לפני התור (מחוץ לשעות שקט, לפי החלטת הבעלת)",
      }),
    ]);
    expect(screen.getAllByText(/^תישלח מיד – אין שעת שליחה מותרת/).length).toBeGreaterThan(0);
  });

  it("no_send row: מופיע בתוך כרטיס הנייד בלי dl של מועד שליחה", () => {
    const { container } = renderList([
      row({ reasonCode: "too_early_in_day", reasonText: "לא תישלח – מוקדם מדי ביום", canCancel: false, noSendTime: true }),
    ]);
    const list = container.querySelector('ul[aria-label="הודעות ממתינות"]') as HTMLElement;
    expect(within(list).queryByText("מועד שליחה מתוכנן")).toBeNull();
    expect(within(list).getByText("לא תישלח – מוקדם מדי ביום")).toBeTruthy();
  });

  it("axe: ללא הפרות לשורות מסוגים שונים", async () => {
    const { container } = renderList([
      row(),
      row({
        key: "reminder_3h:appt-2",
        kind: "reminder_3h",
        reasonCode: "moved_earlier",
        reasonText: "הוקדמה לשעת שליחה מותרת (שעות שקט/שבת)",
        idealSendAt: IDEAL,
      }),
      row({
        key: "reminder_3h:appt-3",
        kind: "reminder_3h",
        reasonCode: "too_early_in_day",
        reasonText: "לא תישלח – מוקדם מדי ביום",
        canCancel: false,
        noSendTime: true,
      }),
    ]);
    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});
