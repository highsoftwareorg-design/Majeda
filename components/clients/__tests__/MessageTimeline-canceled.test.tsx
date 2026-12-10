/**
 * Task 21.6 — תוויות CANCELED ("בוטלה") ו-RESTORED ("שוחזרה") ב-MessageTimeline:
 * צבע נייטרלי (לא אדום), ללא הצגה כ"נשלח"/"נכשל", RTL ו-axe.
 */

import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/clients/client-1",
}));

import { MessageTimeline } from "@/components/clients/MessageTimeline";

function msg(status: string, id = "m1") {
  return {
    id,
    channel: "whatsapp",
    templateId: "appointment_reminder_24h",
    status,
    sourceType: "appointment",
    sentAt: null,
    createdAt: "2026-12-07T10:00:00.000Z",
  };
}

describe("MessageTimeline — CANCELED / RESTORED", () => {
  it('CANCELED מוצג כ"בוטלה" ולא כ"נשלח"/"נכשל"', () => {
    render(<MessageTimeline messages={[msg("CANCELED")]} />);
    expect(screen.getByText("בוטלה")).toBeInTheDocument();
    expect(screen.queryByText("נשלח")).not.toBeInTheDocument();
    expect(screen.queryByText("נכשל")).not.toBeInTheDocument();
  });

  it('RESTORED מוצג כ"שוחזרה"', () => {
    render(<MessageTimeline messages={[msg("RESTORED")]} />);
    expect(screen.getByText("שוחזרה")).toBeInTheDocument();
  });

  it.each(["CANCELED", "RESTORED"])("%s בצבע נייטרלי (ללא red/green ב-label ובנקודה)", (status) => {
    const { container } = render(<MessageTimeline messages={[msg(status)]} />);
    const label = container.querySelector("span.rounded-full")!.parentElement!;
    expect(label.className).toContain("text-gray-");
    expect(label.className).not.toMatch(/red|green|orange/);
    const dot = container.querySelector("span.rounded-full")!;
    expect(dot.className).toContain("bg-gray-");
    expect(dot.className).not.toMatch(/red|green|orange/);
  });

  it("סטטוס FAILED נשאר אדום (אין רגרסיה)", () => {
    const { container } = render(<MessageTimeline messages={[msg("FAILED")]} />);
    expect(container.querySelector("span.rounded-full")!.parentElement!.className).toContain("text-red-600");
  });

  it("סטטוס לא מוכר מוצג כטקסט הגולמי (ללא קריסה)", () => {
    render(<MessageTimeline messages={[msg("WEIRD")]} />);
    expect(screen.getByText("WEIRD")).toBeInTheDocument();
  });

  it("שורה בסטטוס בוטלה אינה מכילה מחלקות פיזיות ml/mr/pl/pr (RTL)", () => {
    const { container } = render(<MessageTimeline messages={[msg("CANCELED"), msg("RESTORED", "m2")]} />);
    expect(container.innerHTML).not.toMatch(/\b(ml|mr|pl|pr)-\d/);
    expect(container.firstElementChild).toHaveAttribute("dir", "rtl");
  });

  it("axe — ללא הפרות", async () => {
    const { container } = render(<MessageTimeline messages={[msg("CANCELED"), msg("RESTORED", "m2")]} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
