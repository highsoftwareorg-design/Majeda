/**
 * בדיקות לבחירת תבנית שיווק בטופס הקמפיין — משימה 14.8.
 *
 * בודק:
 * 1. ה-select מציג רק תבניות MARKETING + APPROVED (גם אם ה-API מחזיר תבניות אחרות).
 * 2. הודעת עזר בעברית כשאין תבניות מאושרות לבחירה.
 * 3. בקשת התבניות כוללת approvalStatus=APPROVED.
 * 4. נוסח הצעה: שדה חובה עם מונה תווים; קישור הצעה עם placeholder של ברירת המחדל.
 * 5. תצוגה מקדימה של גוף התבנית עם הערכים (פונקציה טהורה renderMarketingPreview).
 *
 * הרצה: `npx vitest run components/campaigns/__tests__/CampaignFormTemplates.test.tsx`
 * כל ה-fetch ממוק — אין קריאה לרשת / DB.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/campaigns/new",
}));

import {
  CampaignForm,
  isSelectableMarketingTemplate,
  renderMarketingPreview,
  type TemplateOption,
} from "@/components/campaigns/CampaignForm";
import { CLINIC_WHATSAPP_URL } from "@/lib/whatsapp/template-definitions";

// ---------------------------------------------------------------------------
// נתוני עזר
// ---------------------------------------------------------------------------

const MIXED_TEMPLATES: TemplateOption[] = [
  {
    id: "t-approved",
    name: "promo_general",
    body: "שלום {{1}}, יש לנו הצעה: {{2}}. לפרטים: {{3}}.",
    category: "MARKETING",
    approvalStatus: "APPROVED",
  },
  {
    id: "t-pending",
    name: "promo_pending_tpl",
    body: "טיוטה",
    category: "MARKETING",
    approvalStatus: "PENDING",
  },
  {
    id: "t-rejected",
    name: "promo_rejected_tpl",
    body: "נדחתה",
    category: "MARKETING",
    approvalStatus: "REJECTED",
  },
  {
    id: "t-utility",
    name: "reminder_approved_tpl",
    body: "תזכורת",
    category: "UTILITY",
    approvalStatus: "APPROVED",
  },
];

function mockFetch(templates: TemplateOption[]) {
  const fetchMock = vi.fn().mockImplementation((url: string) => {
    if (url.includes("/api/segments")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ segments: [{ id: "seg-1", name: "לקוחות VIP" }] }),
      });
    }
    if (url.includes("/api/whatsapp/templates")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ templates }),
      });
    }
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** מזין שם + סגמנט ועובר לשלב 2 */
async function goToStep2() {
  await waitFor(() => {
    expect(document.getElementById("campaign-segment")).not.toBeDisabled();
  });
  fireEvent.change(document.getElementById("campaign-name")!, {
    target: { value: "מבצע חורף" },
  });
  fireEvent.change(document.getElementById("campaign-segment")!, {
    target: { value: "seg-1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "הבא" }));
  await waitFor(() => {
    expect(document.getElementById("campaign-template")).not.toBeDisabled();
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// סינון
// ---------------------------------------------------------------------------

describe("isSelectableMarketingTemplate", () => {
  it("מקבל רק MARKETING + APPROVED", () => {
    expect(isSelectableMarketingTemplate(MIXED_TEMPLATES[0])).toBe(true);
    expect(isSelectableMarketingTemplate(MIXED_TEMPLATES[1])).toBe(false);
    expect(isSelectableMarketingTemplate(MIXED_TEMPLATES[2])).toBe(false);
    expect(isSelectableMarketingTemplate(MIXED_TEMPLATES[3])).toBe(false);
  });
});

describe("CampaignForm — בחירת תבנית מאושרת בלבד", () => {
  it("ה-select מציג רק את התבנית השיווקית המאושרת", async () => {
    mockFetch(MIXED_TEMPLATES);
    render(<CampaignForm costPerMessageIls={0.3} />);
    await goToStep2();

    const select = document.getElementById("campaign-template") as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toEqual(["", "t-approved"]);
    expect(screen.queryByRole("option", { name: "promo_pending_tpl" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "promo_rejected_tpl" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "reminder_approved_tpl" })).not.toBeInTheDocument();
  });

  it("בקשת התבניות כוללת category=MARKETING ו-approvalStatus=APPROVED", async () => {
    const fetchMock = mockFetch(MIXED_TEMPLATES);
    render(<CampaignForm costPerMessageIls={0.3} />);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/whatsapp/templates?category=MARKETING&approvalStatus=APPROVED",
      );
    });
  });

  it("כשאין תבניות מאושרות — מוצגת הודעת עזר בעברית", async () => {
    mockFetch([MIXED_TEMPLATES[1], MIXED_TEMPLATES[2]]);
    render(<CampaignForm costPerMessageIls={0.3} />);
    await goToStep2();

    expect(
      screen.getByText(/אין תבניות שיווק מאושרות לבחירה/),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// נוסח הצעה וקישור
// ---------------------------------------------------------------------------

describe("CampaignForm — נוסח הצעה וקישור הצעה", () => {
  it("מונה תווים מתעדכן בזמן הקלדה (מתוך 200)", async () => {
    mockFetch(MIXED_TEMPLATES);
    render(<CampaignForm costPerMessageIls={0.3} />);
    await goToStep2();

    fireEvent.change(document.getElementById("campaign-offer-text")!, {
      target: { value: "10% הנחה" },
    });
    expect(screen.getByText("8/200 תווים · שורה אחת בלבד")).toBeInTheDocument();
  });

  it("שדה קישור ההצעה מציג placeholder של ברירת המחדל", async () => {
    mockFetch(MIXED_TEMPLATES);
    render(<CampaignForm costPerMessageIls={0.3} />);
    await goToStep2();

    const linkInput = document.getElementById("campaign-offer-link") as HTMLInputElement;
    expect(linkInput.placeholder).toContain(CLINIC_WHATSAPP_URL);
  });

  it("תצוגה מקדימה מציגה את הגוף עם הערכים (שם לדוגמה, נוסח ההצעה, קישור ברירת מחדל)", async () => {
    mockFetch(MIXED_TEMPLATES);
    render(<CampaignForm costPerMessageIls={0.3} />);
    await goToStep2();

    fireEvent.change(document.getElementById("campaign-template")!, {
      target: { value: "t-approved" },
    });
    fireEvent.change(document.getElementById("campaign-offer-text")!, {
      target: { value: "10% הנחה" },
    });

    const preview = screen.getByRole("region", { name: "תצוגה מקדימה של תבנית השיווק" });
    expect(preview).toHaveTextContent("שלום שרה, יש לנו הצעה: 10% הנחה. לפרטים: " + CLINIC_WHATSAPP_URL + ".");
  });
});

describe("renderMarketingPreview — פונקציה טהורה", () => {
  it("ממפה {{n}} לפי variableMap של ההגדרה", () => {
    const out = renderMarketingPreview(
      "שלום {{1}}, הצעה: {{2}}. קישור: {{3}}",
      "promo_general",
      "משלוח חינם",
      "",
    );
    expect(out).toBe(`שלום שרה, הצעה: משלוח חינם. קישור: ${CLINIC_WHATSAPP_URL}`);
  });

  it("תבנית ללא הגדרה — הגוף נשאר כמו שהוא", () => {
    expect(renderMarketingPreview("גוף {{1}}", "unknown_tpl", "", "")).toBe("גוף {{1}}");
  });

  it("נוסח הצעה ריק — placeholder ברור במקום ערך ריק", () => {
    expect(
      renderMarketingPreview("הצעה: {{2}}", "promo_general", "  ", "https://example.com"),
    ).toBe("הצעה: [נוסח ההצעה]");
  });
});
