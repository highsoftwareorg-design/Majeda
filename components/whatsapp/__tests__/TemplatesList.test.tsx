/**
 * בדיקות ל-TemplatesList ו-TemplateEditor — משימה 14.8 (סטטוס אישור בתבניות).
 *
 * בודק:
 * 1. תג סטטוס לכל מצב (לא הוגשה / ממתינה / מאושרת / נדחתה / מושהית) — טקסט בעברית, לא צבע בלבד.
 * 2. סיבת דחייה מוצגת כשקיימת, contentSid מקוצר, ו"לא סונכרן" כשאין זמן סנכרון.
 * 3. אין כפתור הגשה ל-Meta; יש הערת עזר "הגשה לאישור מתבצעת ע\"י הבעלים".
 * 4. כפתור "סנכרון סטטוס" קורא ל-POST .../sync ומציג toast.
 * 5. TemplateEditor — תבנית מאושרת לקריאה בלבד עם הסבר בעברית.
 *
 * הרצה: `npx vitest run components/whatsapp/__tests__/TemplatesList.test.tsx`
 *
 * כל ה-fetch ממוק — אין קריאה לרשת / Twilio / DB.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/settings/templates",
}));

import {
  TemplatesList,
  ApprovalStatusBadge,
  approvalBadgeInfo,
  shortContentSid,
} from "@/components/whatsapp/TemplatesList";
import { TemplateEditor, type WhatsAppTemplateData } from "@/components/whatsapp/TemplateEditor";
import { ToastProvider } from "@/components/common/Toast";

// ---------------------------------------------------------------------------
// נתוני עזר
// ---------------------------------------------------------------------------

function makeTemplate(overrides: Partial<WhatsAppTemplateData> = {}): WhatsAppTemplateData {
  return {
    id: "tmpl-1",
    name: "appointment_reminder_24h",
    category: "UTILITY",
    body: "שלום {{1}}, תזכורת לתור שלך.",
    variables: ["firstName"],
    approvedByMeta: false,
    language: "he",
    isActive: true,
    createdAt: "2026-11-07T10:00:00.000Z",
    updatedAt: "2026-11-07T10:00:00.000Z",
    contentSid: null,
    approvalStatus: "NOT_SUBMITTED",
    rejectionReason: null,
    approvalSyncedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ templates: [] }),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// תג סטטוס
// ---------------------------------------------------------------------------

describe("ApprovalStatusBadge — תווית לכל סטטוס", () => {
  it.each([
    ["NOT_SUBMITTED", "לא הוגשה"],
    ["PENDING", "ממתינה"],
    ["APPROVED", "מאושרת"],
    ["REJECTED", "נדחתה"],
    ["PAUSED", "מושהית"],
  ])("סטטוס %s מציג את הטקסט \"%s\"", (status, label) => {
    render(<ApprovalStatusBadge status={status} />);
    const badge = screen.getByText(label);
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveAttribute("data-status", status);
  });

  it("סטטוס לא מוכר מציג \"לא ידוע\" (לא זורק)", () => {
    render(<ApprovalStatusBadge status="SOMETHING_NEW" />);
    expect(screen.getByText("לא ידוע")).toBeInTheDocument();
  });

  it("לכל סטטוס יש צבע שונה מהטקסט בלבד (מחלקת רקע וגבול)", () => {
    expect(approvalBadgeInfo("APPROVED").className).toMatch(/bg-green/);
    expect(approvalBadgeInfo("REJECTED").className).toMatch(/bg-red/);
    expect(approvalBadgeInfo("PENDING").className).toMatch(/bg-amber/);
  });
});

describe("shortContentSid", () => {
  it("מקצר מזהה ארוך ומשאיר מזהה קצר כמו שהוא", () => {
    expect(shortContentSid("HXabcdef0123456789")).toBe("HXabcdef…");
    expect(shortContentSid("HX123")).toBe("HX123");
  });
});

// ---------------------------------------------------------------------------
// רשימת התבניות
// ---------------------------------------------------------------------------

describe("TemplatesList — סטטוס אישור בטבלה", () => {
  it("מציג תג סטטוס לכל תבנית לפי approvalStatus", () => {
    render(
      <TemplatesList
        initialTemplates={[
          makeTemplate({ id: "a", name: "tpl_a", approvalStatus: "NOT_SUBMITTED" }),
          makeTemplate({ id: "b", name: "tpl_b", approvalStatus: "PENDING" }),
          makeTemplate({ id: "c", name: "tpl_c", approvalStatus: "APPROVED" }),
          makeTemplate({ id: "d", name: "tpl_d", approvalStatus: "REJECTED" }),
          makeTemplate({ id: "e", name: "tpl_e", approvalStatus: "PAUSED" }),
        ]}
      />,
    );
    expect(screen.getByText("לא הוגשה")).toBeInTheDocument();
    expect(screen.getByText("ממתינה")).toBeInTheDocument();
    expect(screen.getByText("מאושרת")).toBeInTheDocument();
    expect(screen.getByText("נדחתה")).toBeInTheDocument();
    expect(screen.getByText("מושהית")).toBeInTheDocument();
  });

  it("מציג סיבת דחייה כשקיימת", () => {
    render(
      <TemplatesList
        initialTemplates={[
          makeTemplate({
            approvalStatus: "REJECTED",
            rejectionReason: "Variable format is invalid",
          }),
        ]}
      />,
    );
    expect(screen.getByText(/סיבת הדחייה: Variable format is invalid/)).toBeInTheDocument();
  });

  it("מציג contentSid מקוצר (לא את המזהה המלא) וזמן סנכרון, או \"לא סונכרן\"", () => {
    const { unmount } = render(
      <TemplatesList
        initialTemplates={[
          makeTemplate({
            contentSid: "HX0123456789abcdef0123456789abcdef",
            approvalSyncedAt: "2026-11-21T10:30:00.000Z",
          }),
        ]}
      />,
    );
    expect(screen.getByText("HX012345…")).toBeInTheDocument();
    expect(screen.queryByText("HX0123456789abcdef0123456789abcdef")).not.toBeInTheDocument();
    expect(screen.getByText(/סנכרון אחרון:/)).toBeInTheDocument();
    unmount();

    render(<TemplatesList initialTemplates={[makeTemplate({ approvalSyncedAt: null })]} />);
    expect(screen.getByText(/לא סונכרן/)).toBeInTheDocument();
  });

  it("אין כפתור הגשה ל-Meta במסך; יש הערת עזר שההגשה ע\"י הבעלים", () => {
    render(<TemplatesList initialTemplates={[makeTemplate()]} />);
    expect(screen.queryByRole("button", { name: /הגש/ })).not.toBeInTheDocument();
    // מופיע גם בכותרת המשנה וגם בהערת העזר בתחתית המסך
    expect(screen.getAllByText(/הגשה לאישור מתבצעת ע"י הבעלים/).length).toBeGreaterThan(0);
  });

  it("כפתור סנכרון סטטוס מושבת לתבנית בלי contentSid", () => {
    render(<TemplatesList initialTemplates={[makeTemplate({ contentSid: null })]} />);
    expect(
      screen.getByRole("button", { name: /סנכרון סטטוס תבנית appointment_reminder_24h/ }),
    ).toBeDisabled();
  });

  it("לחיצה על סנכרון סטטוס קוראת ל-POST .../sync ומציגה toast הצלחה", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/sync") && init?.method === "POST") {
        return Promise.resolve({
          ok: true,
          json: async () => ({ approvalStatus: "APPROVED", rejectionReason: null, updatedCount: 1 }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ templates: [] }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ToastProvider>
        <TemplatesList
          initialTemplates={[makeTemplate({ id: "tmpl-9", contentSid: "HXabc123456789" })]}
        />
      </ToastProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /סנכרון סטטוס תבנית appointment_reminder_24h/ }),
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/whatsapp/templates/tmpl-9/sync",
        expect.objectContaining({ method: "POST" }),
      );
    });
    expect(await screen.findByText(/סטטוס התבנית עודכן: מאושרת/)).toBeInTheDocument();
  });

  it("שגיאת סנכרון מציגה toast שגיאה עם הודעת השרת", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: "סנכרון סטטוס האישור מול Twilio נכשל" }),
      }),
    );

    render(
      <ToastProvider>
        <TemplatesList initialTemplates={[makeTemplate({ contentSid: "HXabc123456789" })]} />
      </ToastProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /סנכרון סטטוס תבנית appointment_reminder_24h/ }),
    );
    expect(await screen.findByText("סנכרון סטטוס האישור מול Twilio נכשל")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// TemplateEditor — תבנית מאושרת לקריאה בלבד
// ---------------------------------------------------------------------------

describe("TemplateEditor — תבנית מאושרת (קריאה בלבד)", () => {
  it("מציג הסבר בעברית ואין שדות עריכה לגוף/קטגוריה/שפה/משתנים", () => {
    const approved = makeTemplate({
      approvalStatus: "APPROVED",
      body: "שלום {{1}}, תזכורת לתור.",
    });
    render(<TemplateEditor template={approved} onSave={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.getByText(/תבנית מאושרת אינה ניתנת לעריכה/)).toBeInTheDocument();
    expect(document.getElementById("template-body")?.tagName.toLowerCase()).toBe("div");
    expect(document.getElementById("template-category")?.tagName.toLowerCase()).toBe("div");
    expect(document.getElementById("template-language")?.tagName.toLowerCase()).toBe("div");
    expect(document.getElementById("template-variables")?.tagName.toLowerCase()).toBe("div");
    expect(screen.queryByRole("button", { name: "שמור" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "חזרה לרשימה" })).toBeInTheDocument();
  });

  it("תבנית שטרם אושרה נשארת ניתנת לעריכה (שדות טופס ושמור)", () => {
    render(
      <TemplateEditor
        template={makeTemplate({ approvalStatus: "PENDING" })}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText(/תבנית מאושרת אינה ניתנת לעריכה/)).not.toBeInTheDocument();
    expect(document.getElementById("template-body")?.tagName.toLowerCase()).toBe("textarea");
    expect(screen.getByRole("button", { name: "שמור" })).toBeInTheDocument();
  });

  it("אין במסך העורך כפתור הגשה ל-Meta", () => {
    render(<TemplateEditor onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /הגש/ })).not.toBeInTheDocument();
  });

  it("ברשימה: תבנית מאושרת נפתחת במצב צפייה (כפתור \"צפייה\")", () => {
    render(
      <TemplatesList
        initialTemplates={[makeTemplate({ approvalStatus: "APPROVED", contentSid: "HXabc123456789" })]}
      />,
    );
    const list = screen.getByRole("table");
    expect(within(list).getByRole("button", { name: /צפייה בתבנית/ })).toBeInTheDocument();
  });
});
