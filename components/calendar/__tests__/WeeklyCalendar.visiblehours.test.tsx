/**
 * בדיקות רינדור לטווח השעות הנראה ביומן — משימה 24.11.
 *
 * בודק:
 * 1. תור 06:30 ותור 22:15 (שעון ישראל) → תוויות 06:00 ו-23:00 מופיעות, והכרטיסים נראים.
 * 2. מיקום הכרטיס מחושב בשעון ישראל (06:30 → top 41px = 30 דק' × 80/60 + 1px שוליים).
 * 3. ללא תורים חריגים → הטווח הרגיל 08:00–21:00.
 * 4. נייד (viewport צר, matchMedia מדומה): תצוגת היום נפתחת ברשימה; גריד היום
 *    מציג את הטווח המורחב בתוך אזור גלילה אנכי (ללא קיטוע).
 *
 * הערה: jsdom אינו מחשב פריסה — בדיקת "בלי גלישה אופקית" היא מבנית (אזור גלילה
 * `overflow-auto` והגריד בעל רוחב מינימלי בתוכו); בדיקה חזותית נשארת ל-tester בדפדפן.
 *
 * הרצה: ראו PLAN.md 24.11 (vitest דרך PowerShell בלבד).
 */

import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WeeklyCalendar, type SerializedAppointment } from "../WeeklyCalendar";

const WEEK_START = "2026-11-01";

function makeAppointment(
  id: string,
  startTime: string,
  endTime: string,
  treatmentName: string
): SerializedAppointment {
  return {
    id,
    clientId: `client-${id}`,
    client: { id: `client-${id}`, firstName: "לקוחה", lastName: id, phone: "0501234567" },
    treatmentId: `treatment-${id}`,
    treatment: {
      id: `treatment-${id}`,
      name: treatmentName,
      durationMinutes: 60,
      color: "#D2AB2E",
    },
    therapist: "מטפלת א",
    room: null,
    startTime,
    endTime,
    status: "SCHEDULED",
    notes: null,
    statusHistory: [],
    createdAt: "2026-11-01T08:00:00+02:00",
    updatedAt: "2026-11-01T08:00:00+02:00",
  };
}

/** תור מוקדם 06:30–07:30 ותור מאוחר 21:15–22:15 (שעון ישראל, חורף +02:00) */
const EARLY_APT = makeAppointment(
  "early",
  "2026-11-02T06:30:00+02:00",
  "2026-11-02T07:30:00+02:00",
  "טיפול מוקדם ייחודי"
);
const LATE_APT = makeAppointment(
  "late",
  "2026-11-02T21:15:00+02:00",
  "2026-11-02T22:15:00+02:00",
  "טיפול מאוחר ייחודי"
);

function installFetch() {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ appointments: [] }),
  }) as unknown as typeof fetch;
}

/** matchMedia מדומה: רק שאילתת הנייד מתאימה */
function installMobileMatchMedia(isMobile: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: isMobile && query === "(max-width: 767px)",
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

/**
 * מחזיר את הכרטיס (אלמנט עם style inline) שמכיל את טקסט הטיפול בתוך אזור הגריד.
 * בתצוגת שבוע הרשימה הנייד נמצאת גם היא ב-DOM, לכן מצמצמים לגריד.
 */
function cardFor(treatmentName: string, scope: HTMLElement = document.body): HTMLElement {
  const el = within(scope).getByText(treatmentName).closest("[style]") as HTMLElement | null;
  if (!el) throw new Error(`card not found for ${treatmentName}`);
  return el;
}

beforeEach(() => {
  installFetch();
});

afterEach(() => {
  vi.useRealTimers();
  // @ts-expect-error — ניקוי ה-matchMedia המדומה בין הבדיקות
  delete window.matchMedia;
});

describe("WeeklyCalendar — טווח שעות נראה (24.11)", () => {
  it("תור 06:30 ותור 22:15 → תוויות 06:00 ו-23:00 מופיעות והכרטיסים נראים", () => {
    installMobileMatchMedia(false);
    render(
      <WeeklyCalendar
        initialAppointments={[EARLY_APT, LATE_APT]}
        initialWeekStart={WEEK_START}
        treatments={[]}
      />
    );

    const grid = screen.getByRole("region", { name: "תצוגת יומן שבועי" });
    expect(within(grid).getAllByText("06:00").length).toBeGreaterThan(0);
    expect(within(grid).getAllByText("23:00").length).toBeGreaterThan(0);
    expect(within(grid).getByText("טיפול מוקדם ייחודי")).toBeInTheDocument();
    expect(within(grid).getByText("טיפול מאוחר ייחודי")).toBeInTheDocument();
  });

  it("מיקום הכרטיס המוקדם נמדד בשעון ישראל: התחלה 06:30 בשורה של 06:00 → top 41px", () => {
    installMobileMatchMedia(false);
    render(
      <WeeklyCalendar
        initialAppointments={[EARLY_APT]}
        initialWeekStart={WEEK_START}
        treatments={[]}
      />
    );

    // 30 דקות × (80px/60) = 40px, בתוספת 1px שוליים עליונים (ראו calcPosition)
    const grid = screen.getByRole("region", { name: "תצוגת יומן שבועי" });
    expect(cardFor("טיפול מוקדם ייחודי", grid).style.top).toBe("41px");
  });

  it("ללא תורים חריגים → הטווח הרגיל 08:00–21:00 (בלי 06:00 ו-23:00)", () => {
    installMobileMatchMedia(false);
    render(
      <WeeklyCalendar
        initialAppointments={[]}
        initialWeekStart={WEEK_START}
        treatments={[]}
      />
    );

    expect(screen.getAllByText("08:00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("21:00").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("06:00")).toHaveLength(0);
    expect(screen.queryAllByText("23:00")).toHaveLength(0);
  });

  describe("נייד (viewport צר)", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-02T10:00:00+02:00"));
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
      installMobileMatchMedia(true);
    });

    it("תצוגת היום נפתחת ברשימה, וגריד היום מציג את הטווח המורחב בתוך אזור גלילה", () => {
      render(
        <WeeklyCalendar
          initialAppointments={[EARLY_APT, LATE_APT]}
          initialWeekStart={WEEK_START}
          treatments={[]}
        />
      );

      fireEvent.click(screen.getByRole("button", { name: "תצוגת יום" }));
      // ברירת מחדל בנייד: רשימה — אין גריד שעות
      expect(screen.queryAllByText("06:00")).toHaveLength(0);

      fireEvent.click(screen.getByRole("button", { name: "גריד יום" }));

      expect(screen.getAllByText("06:00").length).toBeGreaterThan(0);
      expect(screen.getAllByText("23:00").length).toBeGreaterThan(0);
      expect(cardFor("טיפול מוקדם ייחודי").style.top).toBe("41px");
      expect(screen.getByText("טיפול מאוחר ייחודי")).toBeInTheDocument();

      // מבנה: הגריד בתוך אזור גלילה אנכי, עם רוחב מינימלי פנימי (אין קיטוע רוחב)
      const region = screen.getByRole("region", { name: /^תצוגת יום/ });
      expect(region.className).toContain("overflow-auto");
      expect(region.querySelector(".min-w-\\[320px\\]")).not.toBeNull();
    });

    it("נייד בלי תורים חריגים: גריד היום נשאר 08:00–21:00", () => {
      render(
        <WeeklyCalendar
          initialAppointments={[]}
          initialWeekStart={WEEK_START}
          treatments={[]}
        />
      );

      fireEvent.click(screen.getByRole("button", { name: "תצוגת יום" }));
      fireEvent.click(screen.getByRole("button", { name: "גריד יום" }));

      expect(screen.getAllByText("08:00").length).toBeGreaterThan(0);
      expect(screen.getAllByText("21:00").length).toBeGreaterThan(0);
      expect(screen.queryAllByText("06:00")).toHaveLength(0);
      expect(screen.queryAllByText("23:00")).toHaveLength(0);
    });
  });
});
