/**
 * בדיקות תוויות הודעה ב-MessageTimeline (task 24.4).
 *
 * בודק: כל ארבע התוויות הראשיות מוצגות בעברית; templateId גולמי אינו מופיע ב-DOM.
 *
 * הרצה: `npx vitest run components/clients/__tests__/MessageTimeline-labels.test.tsx`
 */

import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/clients/client-1",
}));

import { MessageTimeline } from "@/components/clients/MessageTimeline";

function msg(id: string, templateId: string | null, sourceType: string | null) {
  return {
    id,
    channel: "whatsapp",
    templateId,
    status: "SENT",
    sourceType,
    sentAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-12-01T10:00:00.000Z",
  };
}

describe("MessageTimeline — תוויות סוג הודעה", () => {
  it("כל ארבע התוויות הראשיות מוצגות", () => {
    render(
      <MessageTimeline
        messages={[
          msg("1", "appointment_confirmation", "appointment"),
          msg("2", "appointment_reminder_24h", "appointment"),
          msg("3", "appointment_reminder_3h", "appointment"),
          msg("4", "post_treatment_followup", "follow_up"),
        ]}
      />
    );
    expect(screen.getByText(/· אישור תור/)).toBeInTheDocument();
    expect(screen.getByText(/· תזכורת 24 שעות/)).toBeInTheDocument();
    expect(screen.getByText(/· תזכורת 3 שעות/)).toBeInTheDocument();
    expect(screen.getByText(/· מעקב אחרי טיפול/)).toBeInTheDocument();
  });

  it("אין templateId גולמי ב-DOM", () => {
    const { container } = render(
      <MessageTimeline
        messages={[
          msg("1", "appointment_confirmation", "appointment"),
          msg("2", "appointment_reminder_24h", "appointment"),
          msg("3", "appointment_reminder_3h", "appointment"),
          msg("4", "post_treatment_followup", "follow_up"),
          msg("5", "unknown_raw_template_xyz", null),
        ]}
      />
    );
    const html = container.innerHTML;
    expect(html).not.toContain("appointment_confirmation");
    expect(html).not.toContain("appointment_reminder_24h");
    expect(html).not.toContain("appointment_reminder_3h");
    expect(html).not.toContain("post_treatment_followup");
    expect(html).not.toContain("unknown_raw_template_xyz");
    expect(screen.getByText(/· הודעה/)).toBeInTheDocument();
  });
});
