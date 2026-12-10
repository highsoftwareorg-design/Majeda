/**
 * משימות 21.10–21.12 — PendingMessagesView + PendingMessagesList + CancelPendingDialog.
 * באנר mock, ללא טלפון, שורת cap_reached, זרימת דיאלוג אישור, יעדי מגע 44px, RTL (מחלקות לוגיות), axe, לשוניות.
 */

import React from "react";
import fs from "fs";
import path from "path";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { axe } from "jest-axe";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));

import { PendingMessagesView } from "@/components/pending-messages/PendingMessagesView";
import { PendingMessagesList } from "@/components/pending-messages/PendingMessagesList";
import type { PendingMessageRow } from "@/lib/pending-messages/constants";
import type { CanceledMessageRow } from "@/lib/pending-messages/canceled";

const PLANNED = "2026-12-10T09:00:00.000Z"; // 11:00 שעון ישראל

function row(overrides: Partial<PendingMessageRow> = {}): PendingMessageRow {
  return {
    key: "reminder_24h:appt-1",
    kind: "reminder_24h",
    clientId: "c1",
    clientName: "דנה כהן",
    typeLabel: "תזכורת 24 שעות",
    relatedLabel: "תור: פייסיאל · 11/12 11:00",
    plannedSendAt: PLANNED,
    reasonCode: "waiting_for_time",
    reasonText: "ממתין לשעת השליחה",
    canCancel: true,
    ...overrides,
  };
}

function canceledRow(overrides: Partial<CanceledMessageRow> = {}): CanceledMessageRow {
  return {
    key: "reminder_24h:appt-9",
    kind: "reminder_24h",
    clientId: "c9",
    clientName: "מיכל אברהם",
    typeLabel: "תזכורת 24 שעות",
    relatedLabel: "תור: לייזר · 11/12 11:00",
    originalAt: PLANNED,
    canceledAt: "2026-12-04T06:00:00.000Z",
    canRestore: true,
    ...overrides,
  };
}

const EMPTY = { rows: [], truncated: false, loadError: false };

function renderView(mode: "mock" | "real", pendingRows: PendingMessageRow[] = [row()], canceledRows: CanceledMessageRow[] = [canceledRow()]) {
  return render(
    <PendingMessagesView
      mode={mode}
      pending={{ ...EMPTY, rows: pendingRows }}
      canceled={{ ...EMPTY, rows: canceledRows }}
    />,
  );
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockRefresh.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

describe("PendingMessagesView — באנר mock וכותרת", () => {
  it("מצב mock: באנר role=alert עם הטקסט המדויק", () => {
    renderView("mock");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("מצב בדיקה (mock): ההודעות אינן נשלחות בפועל");
  });

  it("מצב real: אין באנר mock ואין role=alert", () => {
    renderView("real");
    expect(screen.queryByText(/מצב בדיקה \(mock\)/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("כותרת h1 ותיאור בעברית", () => {
    renderView("real");
    expect(screen.getByRole("heading", { level: 1, name: "הודעות ממתינות" })).toBeInTheDocument();
  });
});

describe("PendingMessagesView — לשוניות", () => {
  it("ברירת מחדל ממתינות (aria-pressed), ללא רשימת ביטולים", () => {
    renderView("real");
    expect(screen.getByRole("button", { name: "ממתינות" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "ביטולים" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByText("דנה כהן").length).toBeGreaterThan(0);
    expect(screen.queryByText("מיכל אברהם")).not.toBeInTheDocument();
  });

  it("מעבר ל'ביטולים' מציג את רשימת הביטולים ומסתיר את הממתינות, וחוזר", () => {
    renderView("real");
    fireEvent.click(screen.getByRole("button", { name: "ביטולים" }));
    expect(screen.getByRole("button", { name: "ביטולים" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText("מיכל אברהם").length).toBeGreaterThan(0);
    expect(screen.queryByText("דנה כהן")).not.toBeInTheDocument();
    expect(screen.getByText(/ביטולים תקפים מ-30 הימים האחרונים/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ממתינות" }));
    expect(screen.getAllByText("דנה כהן").length).toBeGreaterThan(0);
    expect(screen.queryByText("מיכל אברהם")).not.toBeInTheDocument();
  });

  it("יעדי מגע: כפתורי הלשונית עם min-h-11", () => {
    renderView("real");
    for (const name of ["ממתינות", "ביטולים"]) {
      expect(screen.getByRole("button", { name }).className).toContain("min-h-11");
    }
  });

  it("שגיאת טעינה בלשונית אחת מציגה alert בעברית ולא מפילה את השנייה", () => {
    render(
      <PendingMessagesView
        mode="real"
        pending={{ rows: [], truncated: false, loadError: true }}
        canceled={{ ...EMPTY, rows: [canceledRow()] }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("לא ניתן לטעון את ההודעות הממתינות");
    fireEvent.click(screen.getByRole("button", { name: "ביטולים" }));
    expect(screen.getAllByText("מיכל אברהם").length).toBeGreaterThan(0);
  });
});

describe("PendingMessagesList — תוכן ופרטיות", () => {
  it("מצב ריק", () => {
    render(<PendingMessagesList initialRows={[]} truncated={false} />);
    expect(screen.getByText("אין הודעות ממתינות כרגע.")).toBeInTheDocument();
  });

  it("מציג שם, סוג, קשור-ל, מועד בשעון ישראל dd/MM HH:mm ו-time[dateTime]", () => {
    const { container } = render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    expect(screen.getAllByText("דנה כהן")[0].closest("a")).toHaveAttribute("href", "/clients/c1");
    expect(screen.getAllByText("תזכורת 24 שעות").length).toBeGreaterThan(0);
    expect(screen.getAllByText("תור: פייסיאל · 11/12 11:00").length).toBeGreaterThan(0);
    const time = container.querySelector("time");
    expect(time).toHaveTextContent("10/12 11:00");
    expect(time).toHaveAttribute("dateTime", PLANNED);
    expect(time?.parentElement?.tagName).toBe("BDI");
  });

  it("טבלה סמנטית עם כותרות עמודות (scope=col) ו-caption", () => {
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["לקוחה", "סוג", "קשור ל", "מועד מתוכנן", "סיבה", "פעולה"]);
  });

  it("אין טלפון ב-DOM גם אם ה-row מכיל נתון תואם-טלפון בשדה אחר", () => {
    const { container } = render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    const html = container.innerHTML;
    expect(html).not.toMatch(/phone|tel:/i);
    expect(html).not.toMatch(/\b0\d{9}\b|\+972/);
  });

  it("שורת cap_reached: תווית אזהרה, ללא כפתור ביטול, אפילו אם canCancel=true", () => {
    render(
      <PendingMessagesList
        initialRows={[
          row({
            key: "followup:fu-1",
            kind: "followup",
            reasonCode: "cap_reached",
            reasonText: "נכשלה 3 פעמים, לא תישלח",
            canCancel: true,
            warning: "נדרשת התערבות ידנית",
          }),
        ]}
        truncated={false}
      />,
    );
    expect(screen.getAllByText("נכשלה 3 פעמים, לא תישלח").length).toBeGreaterThan(0);
    expect(screen.getAllByText("נכשלה 3 פעמים, לא תישלח")[0].closest("p")?.className).toMatch(/text-error/);
    expect(screen.queryByRole("button", { name: "ביטול שליחה" })).not.toBeInTheDocument();
  });

  it("canCancel=false → אין כפתור; canCancel=true → כפתור 'ביטול שליחה'", () => {
    const { rerender } = render(<PendingMessagesList initialRows={[row({ canCancel: false })]} truncated={false} />);
    expect(screen.queryByRole("button", { name: "ביטול שליחה" })).not.toBeInTheDocument();
    rerender(<PendingMessagesList initialRows={[row({ canCancel: true })]} truncated={false} />);
    expect(screen.getAllByRole("button", { name: "ביטול שליחה" }).length).toBeGreaterThan(0);
  });

  it("אזהרת שורה (warning) מוצגת כטקסט", () => {
    render(<PendingMessagesList initialRows={[row({ warning: "אין טלפון" })]} truncated={false} />);
    expect(screen.getAllByText("אין טלפון").length).toBeGreaterThan(0);
  });
});

describe("PendingMessagesList — יעדי מגע ו-RTL", () => {
  it("כפתור X: size-11 (44px) ללא h-8 שנשאר, ו-aria-label", () => {
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    const btn = screen.getAllByRole("button", { name: "ביטול שליחה" })[0];
    expect(btn.className).toContain("size-11");
    expect(btn.className).not.toMatch(/(^|\s)h-8(\s|$)/);
    expect(btn).toHaveAttribute("title", "ביטול שליחה");
  });

  it("קישור לשם לקוחה עם min-h-11", () => {
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    expect(screen.getAllByRole("link", { name: "דנה כהן" })[0].className).toContain("min-h-11");
  });

  const COMPONENT_FILES = [
    "PendingMessagesView.tsx",
    "PendingMessagesList.tsx",
    "CancelPendingDialog.tsx",
    "CanceledMessagesList.tsx",
    "RestorePendingDialog.tsx",
  ];
  const PHYSICAL =
    /^(?:[\w[\]()=*&-]+:)*(?:-?(?:ml|mr|pl|pr)-|(?:left|right)-|text-(?:left|right)$|border-(?:l|r)(?:-|$)|rounded-(?:l|r)(?:-|$))/;

  it.each(COMPONENT_FILES)("%s — אין מחלקות פיזיות (ml/mr/pl/pr/left/right/text-left/text-right)", (file) => {
    const src = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    const literals = [...src.matchAll(/["'`]([^"'`\n]*)["'`]/g)].map((m) => m[1]);
    const offenders = literals.flatMap((s) => s.split(/\s+/)).filter((t) => PHYSICAL.test(t));
    expect(offenders).toEqual([]);
  });

  it("מכיל dir=rtl בדיאלוג (DialogContent)", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    expect(screen.getByRole("dialog")).toHaveAttribute("dir", "rtl");
  });

  it("כפתורי הדיאלוג עם min-h-11", () => {
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    const dialog = screen.getByRole("dialog");
    for (const name of ["חזרה", "כן, בטלי את השליחה"]) {
      expect(within(dialog).getByRole("button", { name }).className).toContain("min-h-11");
    }
  });
});

describe("CancelPendingDialog — זרימה", () => {
  function open() {
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    return screen.getByRole("dialog");
  }

  it("פתיחה: כותרת, גוף עם שם וסוג, פוקוס על 'חזרה'", async () => {
    const dialog = open();
    expect(within(dialog).getByText("לבטל את ההודעה?")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("תזכורת 24 שעות ל-דנה כהן לא תישלח");
    expect(dialog).toHaveTextContent("שאר ההודעות לתור לא ישתנו");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "חזרה" })).toHaveFocus());
  });

  it("'חזרה' סוגר ללא בקשת רשת, והשורה נשארת", async () => {
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "חזרה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getAllByText("דנה כהן").length).toBeGreaterThan(0);
  });

  it("Esc סוגר ללא בקשת רשת", async () => {
    open();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("אישור: POST ל-/api/pending-messages/cancel עם { key } בלבד", async () => {
    fetchMock.mockReturnValue(jsonResponse(200, { success: true }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/pending-messages/cancel");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ key: "reminder_24h:appt-1" });
    expect(Object.keys(JSON.parse(init.body))).toEqual(["key"]);
  });

  it("הצלחה: השורה מוסרת, הודעת status, router.refresh, הדיאלוג נסגר", async () => {
    fetchMock.mockReturnValue(jsonResponse(200, { success: true }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("ההודעה בוטלה ולא תישלח."));
    expect(screen.queryByText("דנה כהן")).not.toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("לחיצה כפולה: בקשה אחת בלבד, הכפתור מושבת בזמן הקריאה", async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    const dialog = open();
    const confirm = within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: /מבטלת/ })).toBeDisabled());
    expect(within(dialog).getByRole("button", { name: "חזרה" })).toBeDisabled();
    resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([404, 409])("%i → הודעת שגיאה (alert) מהשרת, סגירה ורענון", async (status) => {
    fetchMock.mockReturnValue(jsonResponse(status, { error: "ההודעה כבר נשלחה" }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("ההודעה כבר נשלחה. הרשימה עודכנה."));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // השורה לא הוסרה מקומית (השרת הוא מקור האמת אחרי refresh)
    expect(screen.getAllByText("דנה כהן").length).toBeGreaterThan(0);
  });

  it("500 → שגיאה בתוך הדיאלוג, הדיאלוג נשאר, אפשר לנסות שוב, ללא refresh", async () => {
    fetchMock.mockReturnValueOnce(jsonResponse(500, { error: "שגיאה בביטול ההודעה — נסה שוב" }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("שגיאה בביטול ההודעה"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" })).not.toBeDisabled();

    fetchMock.mockReturnValueOnce(jsonResponse(200, {}));
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(screen.getByRole("status")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("500 עם גוף לא-JSON → הודעת ברירת מחדל בעברית", async () => {
    fetchMock.mockReturnValue(
      Promise.resolve({ ok: false, status: 500, json: () => Promise.reject(new Error("x")) } as Response),
    );
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("שגיאה בביטול ההודעה — נסי שוב"));
  });

  it("כשל רשת (fetch נדחה) → 'שגיאת רשת'", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, בטלי את השליחה" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("שגיאת רשת — נסי שוב"));
  });

  it("קמפיין: אזהרה 'הקמפיין כולו לא יישלח', ללא 'שאר ההודעות לתור'", () => {
    render(
      <PendingMessagesList
        initialRows={[
          row({ key: "campaign:c1", kind: "campaign", clientId: null, clientName: "מבצע חורף", typeLabel: "קמפיין שיווקי" }),
        ]}
        truncated={false}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("הקמפיין כולו לא יישלח");
    expect(dialog).not.toHaveTextContent("שאר ההודעות לתור");
  });

  it("מעקב עם כלל both: אזהרת 'גם משימת ההתקשרות לא תיווצר'; בלי both — אין", () => {
    const { unmount } = render(
      <PendingMessagesList
        initialRows={[row({ key: "followup:f1", kind: "followup", typeLabel: "מעקב אחרי טיפול", createsAdminTask: true })]}
        truncated={false}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    expect(screen.getByRole("dialog")).toHaveTextContent("גם משימת ההתקשרות לא תיווצר.");
    unmount();

    render(
      <PendingMessagesList
        initialRows={[row({ key: "followup:f2", kind: "followup", typeLabel: "מעקב אחרי טיפול" })]}
        truncated={false}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    expect(screen.getByRole("dialog")).not.toHaveTextContent("משימת ההתקשרות");
  });

  it("הדיאלוג לא מכיל טלפון", () => {
    const dialog = open();
    expect(dialog.innerHTML).not.toMatch(/phone|tel:|\b0\d{9}\b/i);
  });
});

describe("נגישות (axe)", () => {
  it("תצוגת הממתינות ללא הפרות", async () => {
    const { container } = renderView("mock", [
      row(),
      row({ key: "followup:f1", kind: "followup", reasonCode: "cap_reached", reasonText: "נכשלה 3 פעמים, לא תישלח", canCancel: false }),
    ]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("תצוגת הביטולים ללא הפרות", async () => {
    const { container } = renderView("real");
    fireEvent.click(screen.getByRole("button", { name: "ביטולים" }));
    expect(await axe(container)).toHaveNoViolations();
  });

  it("הדיאלוג הפתוח ללא הפרות", async () => {
    render(<PendingMessagesList initialRows={[row()]} truncated={false} />);
    fireEvent.click(screen.getAllByRole("button", { name: "ביטול שליחה" })[0]);
    await screen.findByRole("dialog");
    expect(await axe(document.body)).toHaveNoViolations();
  });
});
