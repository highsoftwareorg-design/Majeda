/**
 * בדיקות ל-lib/campaigns/sender.ts — task 14.7 (תבנית שיווק, הסכמה ברגע השליחה, שעות שקט).
 *
 * בודק:
 * 1. נמען שהסיר הסכמה (marketingConsentChannel=none) או אורכב בין חישוב הנמענים לשליחה — לא מקבל דבר.
 * 2. תבנית לא מאושרת / נוסח הצעה חסר → אין שליחה, אין Message, הקמפיין חוזר ל-DRAFT (לא SENT).
 * 3. ערכי התבנית: firstName (עם "לקוחה יקרה" כברירת מחדל), offerText, offerLink (ברירת מחדל: קישור הקליניקה),
 *    contentSid כ-Message.templateId.
 * 4. שעות שקט: המחזור נדחה — לא נתפס קמפיין ולא נשלחת הודעה.
 *
 * כל השליחות ממוקות (whatsappService.sendTemplate) — אין קריאה ל-Twilio או לרשת.
 *
 * הרצה: `npx vitest run lib/campaigns/__tests__/sender-marketing.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const {
  mockCampaignFindMany,
  mockCampaignUpdateMany,
  mockCampaignUpdate,
  mockMessageFindMany,
  mockMessageCreate,
  mockMessageUpdate,
  mockMessageCount,
  mockClientFindMany,
  mockWhatsappSendTemplate,
  mockGetSegmentRecipients,
  mockGetTemplateByName,
  mockIsQuietHour,
} = vi.hoisted(() => ({
  mockCampaignFindMany: vi.fn(),
  mockCampaignUpdateMany: vi.fn(),
  mockCampaignUpdate: vi.fn(),
  mockMessageFindMany: vi.fn(),
  mockMessageCreate: vi.fn(),
  mockMessageUpdate: vi.fn(),
  mockMessageCount: vi.fn(),
  mockClientFindMany: vi.fn(),
  mockWhatsappSendTemplate: vi.fn(),
  mockGetSegmentRecipients: vi.fn(),
  mockGetTemplateByName: vi.fn(),
  mockIsQuietHour: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    campaign: {
      findMany: mockCampaignFindMany,
      updateMany: mockCampaignUpdateMany,
      update: mockCampaignUpdate,
    },
    message: {
      findMany: mockMessageFindMany,
      create: mockMessageCreate,
      update: mockMessageUpdate,
      count: mockMessageCount,
    },
    client: {
      findMany: mockClientFindMany,
    },
  },
}));

vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: {
    sendTemplate: mockWhatsappSendTemplate,
  },
}));

vi.mock("@/lib/campaigns/recipients", () => ({
  getSegmentRecipients: mockGetSegmentRecipients,
}));

vi.mock("@/lib/whatsapp/template-lookup", () => ({
  getTemplateByName: mockGetTemplateByName,
  getTemplateById: vi.fn(async () => null),
}));

vi.mock("@/lib/whatsapp/quiet-hours", () => ({
  isQuietHour: (...args: unknown[]) => mockIsQuietHour(...args),
  isShabbat: () => false,
  nextAllowedSendTime: () => new Date(),
}));

import { processCampaigns } from "@/lib/campaigns/sender";
import { CLINIC_WHATSAPP_URL } from "@/lib/whatsapp/template-definitions";

const APPROVED_TEMPLATE = {
  name: "promo_general",
  approvalStatus: "APPROVED",
  contentSid: "HX_test_promo",
};

const CAMPAIGN = {
  id: "campaign-1",
  segmentId: "seg-1",
  offerText: "10% הנחה על טיפולי פנים",
  offerLink: null,
  updatedAt: new Date(0), // נעילה לא טרייה (16.7c)
  template: { name: "promo_general" },
};

function recipient(id: string, firstName = "שרה") {
  return { id, firstName, lastName: "לוי", phone: "0501234567" };
}

/** מגדיר מחזור שליחה אחד: קמפיין SCHEDULED שהגיע מועדו, ואז אותו קמפיין ב-SENDING */
function queueDueCampaign() {
  mockCampaignFindMany.mockResolvedValueOnce([{ id: "campaign-1" }]);
  mockCampaignUpdateMany.mockResolvedValue({ count: 1 });
  mockCampaignFindMany.mockResolvedValueOnce([CAMPAIGN]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockIsQuietHour.mockReturnValue(false);
  mockGetTemplateByName.mockResolvedValue(APPROVED_TEMPLATE);
  mockMessageFindMany.mockResolvedValue([]);
  mockMessageCreate.mockImplementation(async () => ({ id: `msg-${Math.random()}` }));
  mockWhatsappSendTemplate.mockResolvedValue({ externalId: "SM_test" });
  mockMessageCount.mockResolvedValue(0);
  mockMessageUpdate.mockResolvedValue({});
  mockCampaignUpdate.mockResolvedValue({});
});

describe("הסכמה ברגע השליחה — נמען שהסיר הסכמה לא מקבל הודעה", () => {
  it("marketingConsentChannel=none בזמן השליחה → לא נוצר Message ולא נקרא sendTemplate לנמען הזה", async () => {
    queueDueCampaign();
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: [recipient("client-ok"), recipient("client-optout")],
      summary: { total: 2, withConsent: 2, excluded: { noConsent: 0, archived: 0 } },
    });
    // בין חישוב הנמענים לשליחה הלקוחה הסירה הסכמה
    mockClientFindMany.mockResolvedValue([
      { id: "client-ok", status: "active", marketingConsentChannel: "whatsapp" },
      { id: "client-optout", status: "active", marketingConsentChannel: "none" },
    ]);

    await processCampaigns();

    expect(mockWhatsappSendTemplate).toHaveBeenCalledTimes(1);
    expect(mockWhatsappSendTemplate.mock.calls[0][0].to).toBe("0501234567");
    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
    expect(mockMessageCreate.mock.calls[0][0].data.clientId).toBe("client-ok");
  });

  it("לקוחה שאורכבה בין חישוב הנמענים לשליחה → לא מקבלת הודעה", async () => {
    queueDueCampaign();
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: [recipient("client-archived")],
      summary: { total: 1, withConsent: 1, excluded: { noConsent: 0, archived: 0 } },
    });
    mockClientFindMany.mockResolvedValue([
      { id: "client-archived", status: "archived", marketingConsentChannel: "whatsapp" },
    ]);

    await processCampaigns();

    expect(mockWhatsappSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });
});

describe("תבנית לא מאושרת — אין שליחה, הקמפיין חוזר לטיוטה", () => {
  it("תבנית NOT_SUBMITTED → לא נשלח דבר, אין Message, הקמפיין מעודכן ל-DRAFT (לא SENT)", async () => {
    queueDueCampaign();
    mockGetTemplateByName.mockResolvedValue({
      name: "promo_general",
      approvalStatus: "NOT_SUBMITTED",
      contentSid: null,
    });
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: [recipient("client-1")],
      summary: { total: 1, withConsent: 1, excluded: { noConsent: 0, archived: 0 } },
    });

    const result = await processCampaigns();

    expect(mockWhatsappSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockCampaignUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "campaign-1" },
        data: expect.objectContaining({ status: "DRAFT" }),
      })
    );
    const statuses = mockCampaignUpdate.mock.calls.map((c) => c[0].data.status);
    expect(statuses).not.toContain("SENT");
    expect(result.returnedToDraft).toBe(1);
  });

  it("תבנית לא נמצאת במסד (null) → כמו לא מאושרת: אין שליחה", async () => {
    queueDueCampaign();
    mockGetTemplateByName.mockResolvedValue(null);

    await processCampaigns();

    expect(mockWhatsappSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it("נוסח הצעה חסר → אין שליחה והקמפיין חוזר לטיוטה", async () => {
    mockCampaignFindMany.mockResolvedValueOnce([{ id: "campaign-1" }]);
    mockCampaignUpdateMany.mockResolvedValue({ count: 1 });
    mockCampaignFindMany.mockResolvedValueOnce([{ ...CAMPAIGN, offerText: "   " }]);

    await processCampaigns();

    expect(mockWhatsappSendTemplate).not.toHaveBeenCalled();
    expect(mockCampaignUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "DRAFT" }) })
    );
  });
});

describe("ערכי התבנית ו-Message.templateId", () => {
  it("תבנית מאושרת → sendTemplate עם contentSid ו-contentVariables {1: שם, 2: הצעה, 3: קישור ברירת מחדל}", async () => {
    queueDueCampaign();
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: [recipient("client-1", "דנה")],
      summary: { total: 1, withConsent: 1, excluded: { noConsent: 0, archived: 0 } },
    });
    mockClientFindMany.mockResolvedValue([
      { id: "client-1", status: "active", marketingConsentChannel: "whatsapp" },
    ]);

    await processCampaigns();

    expect(mockWhatsappSendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        templateName: "promo_general",
        contentSid: "HX_test_promo",
        contentVariables: {
          "1": "דנה",
          "2": "10% הנחה על טיפולי פנים",
          "3": CLINIC_WHATSAPP_URL,
        },
      })
    );
    expect(mockMessageCreate.mock.calls[0][0].data.templateId).toBe("HX_test_promo");
  });

  it("שם לקוחה חסר → {1} = 'לקוחה יקרה' (ערך לא ריק); offerLink שנשמר בקמפיין נשלח כמות שהוא", async () => {
    mockCampaignFindMany.mockResolvedValueOnce([{ id: "campaign-1" }]);
    mockCampaignUpdateMany.mockResolvedValue({ count: 1 });
    mockCampaignFindMany.mockResolvedValueOnce([
      { ...CAMPAIGN, offerLink: "https://example.com/offer" },
    ]);
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: [recipient("client-1", "   ")],
      summary: { total: 1, withConsent: 1, excluded: { noConsent: 0, archived: 0 } },
    });
    mockClientFindMany.mockResolvedValue([
      { id: "client-1", status: "active", marketingConsentChannel: "whatsapp" },
    ]);

    await processCampaigns();

    const vars = mockWhatsappSendTemplate.mock.calls[0][0].contentVariables;
    expect(vars["1"]).toBe("לקוחה יקרה");
    expect(vars["3"]).toBe("https://example.com/offer");
  });
});

describe("שעות שקט — גם לקמפיינים שיווקיים", () => {
  it("מחוץ לשעות המותרות → המחזור נדחה: לא נתפס קמפיין, לא נשלחת הודעה, אין שינוי סטטוס", async () => {
    mockIsQuietHour.mockReturnValue(true);
    mockCampaignFindMany.mockResolvedValue([{ id: "campaign-1" }]);

    const result = await processCampaigns();

    expect(result.deferredQuietHours).toBe(true);
    expect(mockCampaignUpdateMany).not.toHaveBeenCalled();
    expect(mockCampaignUpdate).not.toHaveBeenCalled();
    expect(mockWhatsappSendTemplate).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });
});
