/**
 * בדיקות רינדור ל-FailedMessagesList — משימה 24.10 (עברית, RTL, מצב ריק, ללא PII, נגישות).
 */

import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { axe } from "jest-axe";
import {
  FailedMessagesList,
  type FailedMessageItem,
} from "@/components/followups/FailedMessagesList";
import { readFileSync } from "node:fs";
import path from "node:path";

const items: FailedMessageItem[] = [
  { key: "a1:confirmation", clientId: "c1", clientName: "דנה כהן", kindLabel: "אישור תור", appointmentDateTime: "06/12/2026 10:30" },
  { key: "a2:reminder24h", clientId: "c2", clientName: "מיה לוי", kindLabel: "תזכורת 24 שעות", appointmentDateTime: "07/12/2026 12:00" },
];

const renderRtl = (list: FailedMessageItem[]) =>
  render(
    <div dir="rtl" lang="he">
      <FailedMessagesList items={list} />
    </div>,
  );

describe("FailedMessagesList", () => {
  it("מציג כותרת בעברית, מונה ופריטים", () => {
    renderRtl(items);
    expect(screen.getByRole("heading", { level: 2, name: "הודעות שנכשלו" })).toBeInTheDocument();
    expect(screen.getByLabelText("2 הודעות שנכשלו")).toHaveTextContent("2");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("heading", { level: 3, name: "דנה כהן" })).toBeInTheDocument();
    expect(screen.getByText("אישור תור")).toBeInTheDocument();
    expect(screen.getByText("06/12/2026 10:30")).toBeInTheDocument();
  });

  it("כל הטקסט הגלוי בעברית (למעט מספרים/תאריכים)", () => {
    const { container } = renderRtl(items);
    const text = (container.textContent ?? "").replace(/[0-9/:\s.!]/g, "");
    expect(text).toMatch(/[א-ת]/);
    expect(text).not.toMatch(/[A-Za-z]/);
  });

  it("סטטוס 'נכשלה' מוצג בטקסט (לא צבע בלבד)", () => {
    renderRtl(items);
    expect(screen.getAllByText("נכשלה")).toHaveLength(2);
  });

  it("קישור לפרופיל הלקוחה לכל פריט", () => {
    renderRtl(items);
    const links = screen.getAllByRole("link", { name: "צפייה בפרופיל הלקוחה" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/clients/c1", "/clients/c2"]);
  });

  it("יעד מגע >=44px (min-h-11) ופריסה מותאמת לנייד", () => {
    renderRtl(items);
    for (const link of screen.getAllByRole("link")) {
      expect(link.className).toMatch(/min-h-11/);
      expect(link.className).toMatch(/w-full/);
    }
  });

  it("מצב ריק: הודעה בעברית, מונה 0, בלי רשימה", () => {
    renderRtl([]);
    expect(screen.getByText("אין הודעות שנכשלו לתורים הקרובים.")).toBeInTheDocument();
    expect(screen.getByLabelText("0 הודעות שנכשלו")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("אין כפתורים (תצוגה בלבד, ללא פעולות כתיבה)", () => {
    renderRtl(items);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryAllByRole("form")).toHaveLength(0);
  });

  it("לא מציג טלפון/תוכן/קוד שגיאה גם אם הועברו שדות עודפים", () => {
    const dirty = items.map((i) => ({
      ...i,
      phone: "0501234567",
      content: "תוכן הודעה סודי",
      errorCode: "63016",
      errorMessage: "raw-error",
    })) as FailedMessageItem[];
    const { container } = renderRtl(dirty);
    const html = container.innerHTML;
    for (const leaked of ["0501234567", "תוכן הודעה סודי", "63016", "raw-error"]) {
      expect(html).not.toContain(leaked);
    }
  });

  it("RTL: אין מחלקות פיזיות שמשברות RTL ואין dir=ltr", () => {
    const { container } = renderRtl(items);
    expect(container.querySelector('[dir="ltr"]')).toBeNull();
    const src = readFileSync(path.resolve(__dirname, "../FailedMessagesList.tsx"), "utf8");
    expect(src).not.toMatch(/\b(ml|mr|pl|pr)-\d|text-(left|right)\b|\b(left|right)-\d/);
  });

  it("הסעיף מקושר לכותרת (aria-labelledby)", () => {
    renderRtl(items);
    const region = screen.getByRole("region", { name: "הודעות שנכשלו" });
    expect(within(region).getAllByRole("listitem")).toHaveLength(2);
  });

  it("axe: 0 הפרות — עם פריטים ובמצב ריק", async () => {
    const full = renderRtl(items);
    expect((await axe(full.container)).violations).toHaveLength(0);
    full.unmount();
    const empty = renderRtl([]);
    expect((await axe(empty.container)).violations).toHaveLength(0);
  });
});
