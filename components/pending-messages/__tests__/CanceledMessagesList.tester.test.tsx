/**
 * משימה 21.14 — CanceledMessagesList + RestorePendingDialog.
 */

import React from "react";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));

import { CanceledMessagesList } from "@/components/pending-messages/CanceledMessagesList";
import type { CanceledMessageRow } from "@/lib/pending-messages/canceled";

function crow(overrides: Partial<CanceledMessageRow> = {}): CanceledMessageRow {
  return {
    key: "reminder_24h:appt-9",
    kind: "reminder_24h",
    clientId: "c9",
    clientName: "מיכל אברהם",
    typeLabel: "תזכורת 24 שעות",
    relatedLabel: "תור: לייזר · 11/12 11:00",
    originalAt: "2026-12-10T09:00:00.000Z",
    canceledAt: "2026-12-04T06:30:00.000Z",
    canRestore: true,
    ...overrides,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  mockRefresh.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response);
}

function open(rows: CanceledMessageRow[] = [crow()]) {
  render(<CanceledMessagesList initialRows={rows} truncated={false} />);
  fireEvent.click(screen.getAllByRole("button", { name: /שחזור/ })[0]);
  return screen.getByRole("dialog");
}

describe("CanceledMessagesList — תצוגה", () => {
  it("מצב ריק", () => {
    render(<CanceledMessagesList initialRows={[]} truncated={false} />);
    expect(screen.getByText("אין ביטולים ב-30 הימים האחרונים.")).toBeInTheDocument();
  });

  it("שורה: שם כקישור, סוג, מועד מקורי וזמן ביטול (שעון ישראל), כפתור שחזור 44px, ללא טלפון", () => {
    const { container } = render(<CanceledMessagesList initialRows={[crow()]} truncated={false} />);
    expect(screen.getAllByRole("link", { name: "מיכל אברהם" })[0]).toHaveAttribute("href", "/clients/c9");
    const times = [...container.querySelectorAll("time")].map((t) => t.textContent);
    expect(times).toContain("10/12 11:00");
    expect(times).toContain("04/12 08:30");
    const btn = screen.getAllByRole("button", { name: /שחזור/ })[0];
    expect(btn.className).toContain("min-h-11");
    expect(container.innerHTML).not.toMatch(/phone|tel:|\b0\d{9}\b|\+972/i);
  });

  it("כותרות טבלה בעברית", () => {
    render(<CanceledMessagesList initialRows={[crow()]} truncated={false} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "לקוחה", "סוג", "קשור ל", "מועד מקורי", "זמן הביטול", "פעולה",
    ]);
  });

  it("פריט שאינו ניתן לשחזור: הסבר בעברית וללא כפתור", () => {
    render(
      <CanceledMessagesList
        initialRows={[crow({ canRestore: false, restoreBlockedText: "התזכורת כבר נשלחה ולכן אינה ניתנת לשחזור" })]}
        truncated={false}
      />,
    );
    expect(screen.getAllByText("התזכורת כבר נשלחה ולכן אינה ניתנת לשחזור").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /שחזור/ })).not.toBeInTheDocument();
  });

  it("canRestore=false בלי טקסט → 'לא ניתן לשחזור'", () => {
    render(<CanceledMessagesList initialRows={[crow({ canRestore: false })]} truncated={false} />);
    expect(screen.getAllByText("לא ניתן לשחזור").length).toBeGreaterThan(0);
  });

  it("loadError → alert; truncated → הודעה", () => {
    const { rerender } = render(<CanceledMessagesList initialRows={[]} truncated={false} loadError />);
    expect(screen.getByRole("alert")).toHaveTextContent("לא ניתן לטעון את הביטולים");
    rerender(<CanceledMessagesList initialRows={[crow()]} truncated />);
    expect(screen.getByText(/יש ביטולים נוספים שלא הוצגו/)).toBeInTheDocument();
  });
});

describe("RestorePendingDialog — זרימה", () => {
  it("פתיחה: כותרת, שם וסוג, פוקוס על 'חזרה', dir=rtl", async () => {
    const dialog = open();
    expect(within(dialog).getByText("לשחזר את ההודעה?")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("תזכורת 24 שעות ל-מיכל אברהם תחזור לרשימת ההודעות הממתינות");
    expect(dialog).toHaveAttribute("dir", "rtl");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "חזרה" })).toHaveFocus());
    for (const name of ["חזרה", "כן, שחזרי את השליחה"]) {
      expect(within(dialog).getByRole("button", { name }).className).toContain("min-h-11");
    }
  });

  it("'חזרה' ו-Esc סוגרים ללא בקשת רשת", async () => {
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "חזרה" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getAllByRole("button", { name: /שחזור/ })[0]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("אישור: POST ל-/api/pending-messages/restore עם { key } בלבד", async () => {
    fetchMock.mockReturnValue(jsonResponse(200, { success: true }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/pending-messages/restore");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ key: "reminder_24h:appt-9" });
  });

  it("הצלחה: שורה מוסרת, status, refresh, דיאלוג נסגר", async () => {
    fetchMock.mockReturnValue(jsonResponse(200, { success: true, outcome: "already_restored" }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("ההודעה שוחזרה וחזרה לרשימת הממתינות."),
    );
    expect(screen.queryByText("מיכל אברהם")).not.toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("לחיצה כפולה: בקשה אחת", async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    const dialog = open();
    const confirm = within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: /משחזרת/ })).toBeDisabled());
    resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([404, 409])("%i → alert מהשרת, סגירה ורענון", async (status) => {
    fetchMock.mockReturnValue(jsonResponse(status, { error: "אישור התור פג תוקף" }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("אישור התור פג תוקף. הרשימה עודכנה."));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("500 → שגיאה בדיאלוג, נשאר פתוח, אפשר לנסות שוב", async () => {
    fetchMock.mockReturnValueOnce(jsonResponse(500, { error: "שגיאה בשחזור ההודעה — נסה שוב" }));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("שגיאה בשחזור ההודעה"));
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" })).not.toBeDisabled();
  });

  it("כשל רשת → 'שגיאת רשת'", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "כן, שחזרי את השליחה" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("שגיאת רשת — נסי שוב"));
  });
});
