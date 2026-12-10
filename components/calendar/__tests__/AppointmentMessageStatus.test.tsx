/**
 * בדיקות RTL ל-AppointmentMessageStatus (משימה 24.8, §24).
 *
 * בודק:
 * 1. כל מצב הודעה מוצג בטקסט העברי הנכון, עם תווית סוג ההודעה.
 * 2. נטען פעם אחת מ-GET /api/appointments/[id]/messages.
 * 3. כפתור "שליחה חוזרת" מוצג רק ל-failed + retryable.
 * 4. לחיצה שולחת POST פעם אחת; הכפתור מושבת בזמן הבקשה; הצלחה מעדכנת את הצ'יפ.
 * 5. תגובת 409 מציגה את הודעת השרת בעברית.
 * 6. כשל טעינה לא שובר את הרכיב.
 * 7. נגישות (axe) ומטרת מגע מינימלית.
 *
 * הרצה: ראו memory/vitest-sandbox-workaround (PowerShell בלבד).
 */

import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { axe } from "jest-axe";
import { AppointmentMessageStatus } from "../AppointmentMessageStatus";
import type {
  AppointmentMessageStatusItem,
  AppointmentMessageSummary,
} from "@/lib/messages/appointment-message-status";

const APPOINTMENT_ID = "apt-1";
const MESSAGES_URL = `/api/appointments/${APPOINTMENT_ID}/messages`;
const RETRY_URL = `/api/appointments/${APPOINTMENT_ID}/messages/retry`;

function makeItem(
  state: AppointmentMessageStatusItem["state"],
  text: string,
  extra: Partial<AppointmentMessageStatusItem> = {}
): AppointmentMessageStatusItem {
  return { state, text, errorCode: null, retryable: false, deferredUntil: null, ...extra };
}

function makeSummary(
  overrides: Partial<AppointmentMessageSummary> = {}
): AppointmentMessageSummary {
  return {
    confirmation: makeItem("none", "אין הודעה"),
    reminder24h: makeItem("none", "אין הודעה"),
    reminder3h: makeItem("none", "אין הודעה"),
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

/** fetch מדומה: GET מחזיר את הסיכום הנתון; POST לא מוגדר כאן (נקבע בכל בדיקה). */
function mockGetSummary(summary: AppointmentMessageSummary) {
  const fetchMock = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
    if (url === MESSAGES_URL && (!options || !options.method || options.method === "GET")) {
      return Promise.resolve(jsonResponse(200, summary));
    }
    return Promise.reject(new Error(`unexpected ${url}`));
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// 1. תוויות מצב
// ---------------------------------------------------------------------------

describe("AppointmentMessageStatus — 24.8: תצוגת מצבים", () => {
  it.each([
    ["sent", "נשלחה"],
    ["pending_deferred", "ממתינה לשעת שליחה (17:55)"],
    ["sending", "בשליחה"],
    ["failed", "נכשלה"],
    ["mock", "מצב בדיקה – לא נשלחה"],
    ["canceled", "בוטלה"],
    ["none", "אין הודעה"],
  ] as const)("מצב %s מוצג בטקסט '%s'", async (state, text) => {
    mockGetSummary(makeSummary({ confirmation: makeItem(state, text) }));

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);

    // "אין הודעה" מופיע בשלושת הסוגים כשאין הודעות — לכן findAll
    const matches = await screen.findAllByText(text);
    expect(matches.length).toBeGreaterThan(0);
  });

  it("מציג את שלוש התוויות העבריות של סוגי ההודעות", async () => {
    mockGetSummary(makeSummary());

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);

    expect(await screen.findByText("אישור תור:")).toBeInTheDocument();
    expect(screen.getByText("תזכורת 24 שעות:")).toBeInTheDocument();
    expect(screen.getByText("תזכורת 3 שעות:")).toBeInTheDocument();
  });

  it("נטען פעם אחת בלבד מ-GET /api/appointments/[id]/messages", async () => {
    const fetchMock = mockGetSummary(makeSummary());

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    await screen.findByText("אישור תור:");

    const getCalls = fetchMock.mock.calls.filter(
      (call: unknown[]) => call[0] === MESSAGES_URL
    );
    expect(getCalls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 3. נראות כפתור שליחה חוזרת
// ---------------------------------------------------------------------------

describe("AppointmentMessageStatus — 24.8: כפתור שליחה חוזרת", () => {
  it("מוצג ל-failed + retryable", async () => {
    mockGetSummary(
      makeSummary({
        confirmation: makeItem("failed", "נכשלה", { retryable: true, errorCode: "twilio_error" }),
      })
    );

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);

    expect(await screen.findByRole("button", { name: "שליחה חוזרת" })).toBeInTheDocument();
  });

  it("אינו מוצג ל-failed שאינו retryable", async () => {
    mockGetSummary(
      makeSummary({
        confirmation: makeItem("failed", "נכשלה", { retryable: false, errorCode: "appointment_not_eligible" }),
      })
    );

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    await screen.findByText("נכשלה");

    expect(screen.queryByRole("button", { name: "שליחה חוזרת" })).not.toBeInTheDocument();
  });

  it("אינו מוצג לתזכורות שנכשלו (אין שליחה חוזרת ידנית לתזכורות)", async () => {
    mockGetSummary(
      makeSummary({
        reminder24h: makeItem("failed", "נכשלה", { retryable: false }),
        reminder3h: makeItem("failed", "נכשלה", { retryable: false }),
      })
    );

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    await screen.findAllByText("נכשלה");

    expect(screen.queryByRole("button", { name: "שליחה חוזרת" })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 4 + 5. פעולת שליחה חוזרת
// ---------------------------------------------------------------------------

describe("AppointmentMessageStatus — 24.8: שליחה חוזרת", () => {
  const FAILED_SUMMARY = makeSummary({
    confirmation: makeItem("failed", "נכשלה", { retryable: true, errorCode: "twilio_error" }),
  });

  it("לחיצה שולחת POST פעם אחת, מושבתת בזמן הבקשה, ומעדכנת את הצ'יפ בהצלחה", async () => {
    let resolvePost: (value: unknown) => void = () => {};
    const postPromise = new Promise((resolve) => {
      resolvePost = resolve;
    });
    const fetchMock = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
      if (url === MESSAGES_URL) return Promise.resolve(jsonResponse(200, FAILED_SUMMARY));
      if (url === RETRY_URL && options?.method === "POST") return postPromise;
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    const button = await screen.findByRole("button", { name: "שליחה חוזרת" });

    fireEvent.click(button);
    const busy = await screen.findByRole("button", { name: "שולחים..." });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute("aria-busy", "true");

    // לחיצה כפולה בזמן הבקשה לא שולחת POST נוסף
    fireEvent.click(busy);
    const postCalls = fetchMock.mock.calls.filter(
      (call: unknown[]) => call[0] === RETRY_URL
    );
    expect(postCalls).toHaveLength(1);

    resolvePost(
      jsonResponse(
        200,
        makeSummary({ confirmation: makeItem("sent", "נשלחה") })
      )
    );

    expect(await screen.findByText("נשלחה")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "שליחה חוזרת" })).not.toBeInTheDocument();
    expect(screen.getByText(/בוצעה בקשה לשליחה חוזרת/)).toBeInTheDocument();
  });

  it("תגובת 409 מציגה את הודעת השרת בעברית (role=alert)", async () => {
    const message = "הגעת למספר הניסיונות המרבי לאישור תור זה";
    const fetchMock = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
      if (url === MESSAGES_URL) return Promise.resolve(jsonResponse(200, FAILED_SUMMARY));
      if (url === RETRY_URL && options?.method === "POST") {
        return Promise.resolve(jsonResponse(409, { error: message }));
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "שליחה חוזרת" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    // הכפתור נשאר (הכשל עדיין קיים) ואינו נתקע במצב טעינה
    expect(screen.getByRole("button", { name: "שליחה חוזרת" })).not.toBeDisabled();
  });

  it("ניתוק רשת בשליחה חוזרת מציג הודעת שגיאה כללית בעברית", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
      if (url === MESSAGES_URL) return Promise.resolve(jsonResponse(200, FAILED_SUMMARY));
      if (url === RETRY_URL && options?.method === "POST") {
        return Promise.reject(new Error("network"));
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "שליחה חוזרת" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "אירעה שגיאה בשליחה חוזרת — נא לנסות שוב"
    );
  });
});

// ---------------------------------------------------------------------------
// 6. כשל טעינה לא שובר
// ---------------------------------------------------------------------------

describe("AppointmentMessageStatus — 24.8: כשל טעינה", () => {
  it("תגובת 500 מציגה הודעת טעינה בעברית ולא הודעת alert", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse(500, { error: "x" })) as unknown as typeof fetch;

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);

    expect(
      await screen.findByText("לא ניתן לטעון את סטטוס ההודעות כרגע")
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("תשובה בצורה לא תקינה מוצגת כשגיאת טעינה", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { foo: "bar" })) as unknown as typeof fetch;

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);

    expect(
      await screen.findByText("לא ניתן לטעון את סטטוס ההודעות כרגע")
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 7. נגישות + מטרת מגע
// ---------------------------------------------------------------------------

describe("AppointmentMessageStatus — 24.8: נגישות", () => {
  it("כפתור שליחה חוזרת בגובה מטרת מגע של 44px לפחות", async () => {
    mockGetSummary(
      makeSummary({
        confirmation: makeItem("failed", "נכשלה", { retryable: true }),
      })
    );

    render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    const button = await screen.findByRole("button", { name: "שליחה חוזרת" });

    expect(button.className).toContain("min-h-[44px]");
  });

  it("אין הפרות axe במצב מלא (כולל כפתור שליחה חוזרת)", async () => {
    mockGetSummary(
      makeSummary({
        confirmation: makeItem("failed", "נכשלה", { retryable: true }),
        reminder24h: makeItem("sent", "נשלחה"),
        reminder3h: makeItem("pending_deferred", "ממתינה לשעת שליחה (08:00)"),
      })
    );

    const { container } = render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    await screen.findByRole("button", { name: "שליחה חוזרת" });

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("כל הטקסטים הגלויים בעברית (ללא טלפון או מזהה גולמי)", async () => {
    mockGetSummary(makeSummary({ confirmation: makeItem("sent", "נשלחה") }));

    const { container } = render(<AppointmentMessageStatus appointmentId={APPOINTMENT_ID} />);
    await screen.findByText("נשלחה");

    const section = within(container).getByRole("region", { name: "סטטוס הודעות לתור" });
    expect(section.textContent).not.toMatch(/appointment_|0\d{9}/);
  });
});
