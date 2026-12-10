/**
 * בדיקות לטוסט אחרי שמירת תור (משימה 24.9, §24).
 *
 * בודק (fake timers + fetch ממוקד):
 * 1. כל חמשת המצבים של האישור מוצגים בנוסח העברי הנכון (נשלחה, מושהית עם מועד, נכשלה, מצב בדיקה, חסר טלפון).
 * 2. ה-poll נעצר אחרי 3 ניסיונות (ולא ממשיך).
 * 3. כשל ב-poll לא מציג שגיאה, והתור נשאר שמור.
 * 4. הטוסט לא מכיל טלפון או שם משפחה.
 * 5. ניקוי טיימרים ב-unmount (אין poll אחרי יציאה מהרכיב).
 *
 * הרצה: ראו memory/vitest-sandbox-workaround (PowerShell בלבד).
 */

import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WeeklyCalendar, type TreatmentOption } from "../WeeklyCalendar";
import type {
  AppointmentMessageStatusItem,
  AppointmentMessageSummary,
} from "@/lib/messages/appointment-message-status";

const WEEK_START = "2027-11-01";
const TREATMENTS: TreatmentOption[] = [
  { id: "t1", name: "הסרת שיער בלייזר", durationMinutes: 60, color: "#FF5733" },
];
const MOCK_CLIENT = { id: "client-1", firstName: "שרה", lastName: "כהן", phone: "0501234567" };
const MOCK_CLIENT_NO_PHONE = { id: "client-2", firstName: "דנה", lastName: "לוי", phone: "" };
const NEW_APT_ID = "new-apt-1";
const MESSAGES_URL = `/api/appointments/${NEW_APT_ID}/messages`;

/** מועד קבוע: 2027-11-01 12:00 בשעון ישראל (IST = UTC+2). */
const FIXED_NOW = new Date("2027-11-01T10:00:00Z");

function makeItem(
  state: AppointmentMessageStatusItem["state"],
  text: string,
  extra: Partial<AppointmentMessageStatusItem> = {}
): AppointmentMessageStatusItem {
  return { state, text, errorCode: null, retryable: false, deferredUntil: null, ...extra };
}

function makeSummary(confirmation: AppointmentMessageStatusItem): AppointmentMessageSummary {
  const none = makeItem("none", "אין הודעה");
  return { confirmation, reminder24h: none, reminder3h: none };
}

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

interface SetupOptions {
  client?: typeof MOCK_CLIENT;
  /** רצף תשובות ל-GET של סטטוס ההודעות (הערך האחרון נשאר לאחר שהרצף נגמר). */
  messageResponses?: Array<{ status: number; body: unknown } | "reject">;
}

/** fetch מדומה: לקוחות, POST תור, GET סטטוס הודעות, ושאר ה-GET של היומן. */
function installFetch({ client = MOCK_CLIENT, messageResponses = [] }: SetupOptions = {}) {
  let messageCall = 0;
  const fetchMock = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
    const method = options?.method ?? "GET";
    if (typeof url === "string" && url.includes("/api/clients")) {
      return Promise.resolve(jsonResponse(200, { clients: [client] }));
    }
    if (url === "/api/appointments" && method === "POST") {
      return Promise.resolve(jsonResponse(201, { appointment: { id: NEW_APT_ID } }));
    }
    if (url === MESSAGES_URL) {
      const idx = Math.min(messageCall, Math.max(messageResponses.length - 1, 0));
      messageCall += 1;
      const planned = messageResponses[idx];
      if (planned === "reject" || planned === undefined) {
        return planned === "reject"
          ? Promise.reject(new Error("network"))
          : Promise.resolve(jsonResponse(500, { error: "x" }));
      }
      return Promise.resolve(jsonResponse(planned.status, planned.body));
    }
    return Promise.resolve(jsonResponse(200, { appointments: [] }));
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function countMessageCalls(fetchMock: ReturnType<typeof vi.fn>): number {
  return fetchMock.mock.calls.filter((call: unknown[]) => call[0] === MESSAGES_URL).length;
}

/** פתיחת הדיאלוג, בחירת לקוח/ה, מילוי הטופס ושמירה. */
async function saveNewAppointment(client = MOCK_CLIENT) {
  fireEvent.click(screen.getByRole("button", { name: "פתח דיאלוג הוספת תור חדש" }));
  const dialog = screen.getByRole("dialog");

  fireEvent.change(within(dialog).getByLabelText("חיפוש לקוח/ה לפי שם או טלפון"), {
    target: { value: client.firstName },
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(350);
  });
  const listbox = screen.getByRole("listbox", { name: "תוצאות חיפוש לקוחות" });
  fireEvent.click(within(listbox).getByRole("option"));

  fireEvent.change(within(dialog).getByLabelText(/מטפל\/ת/), { target: { value: "מג'ידה" } });
  fireEvent.change(within(dialog).getByLabelText(/תאריך/), { target: { value: "2027-11-10" } });
  fireEvent.change(within(dialog).getByLabelText(/שעת התחלה/), { target: { value: "09:00" } });
  fireEvent.change(within(dialog).getByLabelText(/שעת סיום/), { target: { value: "10:00" } });

  fireEvent.click(within(dialog).getByRole("button", { name: /שמור תור/ }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
}

/** מתקדמים בזמן כדי לכסות את כל ניסיונות ה-poll (השהייה 1.5 שניות לכל ניסיון). */
async function advancePolls(ms = 1500) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(FIXED_NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// 1. נוסח לפי מצב האישור
// ---------------------------------------------------------------------------

describe("WeeklyCalendar — 24.9: נוסח הטוסט לפי מצב", () => {
  it("sent — 'אישור נשלח ל{שם פרטי}' בלי טלפון ובלי שם משפחה", async () => {
    installFetch({
      messageResponses: [{ status: 200, body: makeSummary(makeItem("sent", "נשלחה")) }],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls();

    const toast = screen.getByText("תור נשמר. אישור נשלח לשרה");
    expect(toast).toBeInTheDocument();
    expect(toast.closest('[role="status"]')?.textContent).not.toMatch(/0501234567|כהן/);
  });

  it("pending_deferred למחר — 'האישור יישלח מחר ב-08:00 (מחוץ לשעות שליחה)'", async () => {
    installFetch({
      messageResponses: [
        {
          status: 200,
          // 2027-11-02 08:00 IST = 06:00Z
          body: makeSummary(
            makeItem("pending_deferred", "ממתינה לשעת שליחה (08:00)", {
              deferredUntil: new Date("2027-11-02T06:00:00.000Z"),
            })
          ),
        },
      ],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls();

    expect(
      screen.getByText("תור נשמר. האישור יישלח מחר ב-08:00 (מחוץ לשעות שליחה)")
    ).toBeInTheDocument();
  });

  it("pending_deferred ליום אחר — מציין את שם היום ('ביום שישי')", async () => {
    installFetch({
      messageResponses: [
        {
          status: 200,
          // 2027-11-05 (יום שישי) 17:55 IST = 15:55Z
          body: makeSummary(
            makeItem("pending_deferred", "ממתינה לשעת שליחה (17:55)", {
              deferredUntil: new Date("2027-11-05T15:55:00.000Z"),
            })
          ),
        },
      ],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls();

    expect(
      screen.getByText("תור נשמר. האישור יישלח ביום שישי ב-17:55 (מחוץ לשעות שליחה)")
    ).toBeInTheDocument();
  });

  it("failed — 'תור נשמר, אך שליחת האישור נכשלה — אפשר לנסות שוב מפרטי התור'", async () => {
    installFetch({
      messageResponses: [{ status: 200, body: makeSummary(makeItem("failed", "נכשלה")) }],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls();

    expect(
      screen.getByText("תור נשמר, אך שליחת האישור נכשלה — אפשר לנסות שוב מפרטי התור")
    ).toBeInTheDocument();
  });

  it("mock — 'תור נשמר (מצב בדיקה – לא נשלח אישור)'", async () => {
    installFetch({
      messageResponses: [{ status: 200, body: makeSummary(makeItem("mock", "מצב בדיקה – לא נשלחה")) }],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls();

    expect(screen.getByText("תור נשמר (מצב בדיקה – לא נשלח אישור)")).toBeInTheDocument();
  });

  it("none ללקוחה ללא טלפון — 'תור נשמר. לא נשלח אישור (חסר מספר טלפון)'", async () => {
    installFetch({
      client: MOCK_CLIENT_NO_PHONE,
      messageResponses: [{ status: 200, body: makeSummary(makeItem("none", "אין הודעה")) }],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment(MOCK_CLIENT_NO_PHONE);
    await advancePolls(4500);

    expect(
      screen.getByText("תור נשמר. לא נשלח אישור (חסר מספר טלפון)")
    ).toBeInTheDocument();
  });

  it("none ללקוחה עם טלפון — 'תור נשמר. האישור בשליחה'", async () => {
    installFetch({
      messageResponses: [{ status: 200, body: makeSummary(makeItem("none", "אין הודעה")) }],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls(4500);

    expect(screen.getByText("תור נשמר. האישור בשליחה")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 2. עצירת ה-poll
// ---------------------------------------------------------------------------

describe("WeeklyCalendar — 24.9: מספר ניסיונות ה-poll", () => {
  it("נעצר אחרי 3 ניסיונות גם כשהסטטוס עדיין none/sending", async () => {
    const fetchMock = installFetch({
      messageResponses: [{ status: 200, body: makeSummary(makeItem("sending", "בשליחה")) }],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls(1500 * 3 + 100);
    expect(countMessageCalls(fetchMock)).toBe(3);

    await advancePolls(10_000);
    expect(countMessageCalls(fetchMock)).toBe(3);
    expect(screen.getByText("תור נשמר. האישור בשליחה")).toBeInTheDocument();
  });

  it("נעצר מוקדם כשהסטטוס מתייצב (sent בניסיון השני)", async () => {
    const fetchMock = installFetch({
      messageResponses: [
        { status: 200, body: makeSummary(makeItem("sending", "בשליחה")) },
        { status: 200, body: makeSummary(makeItem("sent", "נשלחה")) },
      ],
    });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls(1500 * 2 + 100);
    await advancePolls(10_000);

    expect(countMessageCalls(fetchMock)).toBe(2);
    expect(screen.getByText("תור נשמר. אישור נשלח לשרה")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 3. כשל ב-poll לא שובר את השמירה
// ---------------------------------------------------------------------------

describe("WeeklyCalendar — 24.9: כשל poll", () => {
  it("שגיאת רשת ב-poll: התור נשמר, הטוסט 'תור נשמר.' ואין הודעת alert", async () => {
    const fetchMock = installFetch({ messageResponses: ["reject"] });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls(1500 * 3 + 100);

    // השמירה הצליחה: POST נשלח פעם אחת והדיאלוג נסגר
    const postCalls = fetchMock.mock.calls.filter(
      (call: unknown[]) => (call[1] as RequestInit | undefined)?.method === "POST"
    );
    expect(postCalls).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(screen.getByText("תור נשמר.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("תשובת 500 ב-poll: אותה התנהגות — אין שגיאה על שמירת התור", async () => {
    installFetch({ messageResponses: [{ status: 500, body: { error: "x" } }] });
    render(<WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />);

    await saveNewAppointment();
    await advancePolls(1500 * 3 + 100);

    expect(screen.getByText("תור נשמר.")).toBeInTheDocument();
    expect(screen.queryByText(/נכשל/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 4. ניקוי טיימרים ב-unmount
// ---------------------------------------------------------------------------

describe("WeeklyCalendar — 24.9: ניקוי ב-unmount", () => {
  it("יציאה מהיומן לפני ה-poll הראשון — אין קריאות סטטוס נוספות", async () => {
    const fetchMock = installFetch({
      messageResponses: [{ status: 200, body: makeSummary(makeItem("sent", "נשלחה")) }],
    });
    const { unmount } = render(
      <WeeklyCalendar initialAppointments={[]} initialWeekStart={WEEK_START} treatments={TREATMENTS} />
    );

    await saveNewAppointment();
    unmount();
    await advancePolls(10_000);

    expect(countMessageCalls(fetchMock)).toBe(0);
  });
});
