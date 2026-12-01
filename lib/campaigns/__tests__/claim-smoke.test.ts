/**
 * lib/campaigns/__tests__/claim-smoke.test.ts
 * Task 16.7 — בדיקת עשן לחסינות הכפילות של קמפיינים.
 * Task 16.7c — נעילת קמפיין ב-SENDING (lease על Campaign.updatedAt, ללא שינוי סכמה).
 *
 * הנחות שנבדקות:
 *   - תפיסת קמפיין מתוזמן (SCHEDULED → SENDING) היא claim אטומי
 *     `updateMany({ where: { id, status: "SCHEDULED" } })`. שתי ריצות מקבילות → רק אחת מקבלת count=1.
 *   - עיבוד קמפיין ב-SENDING נעול: `updateMany({ where: { id, status: "SENDING", updatedAt: observed } })`.
 *     ריצה מקבילה שראתה את אותו updatedAt מקבלת count=0; ריצה שמוצאת updatedAt טרי (פחות מ-LEASE_TTL_MS)
 *     לא מעבדת את הקמפיין. לכן נמען לא מקבל הודעה כפולה גם בריצות מקבילות.
 *
 * מסד בזיכרון (מוקים בלבד): updateMany רץ כגוף סינכרוני אחד, כמו עדכון מותנה אטומי ב-DB
 * (כולל שדה updatedAt שמתעדכן אוטומטית, כמו @updatedAt). אין שליחה אמיתית, אין רשת, אין DB אמיתי.
 *
 * הרצה: `npx vitest run lib/campaigns/__tests__/claim-smoke.test.ts`
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// vi.hoisted — מוקים לפני ה-import
// ---------------------------------------------------------------------------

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

vi.mock("@/lib/whatsapp/quiet-hours", () => ({
  isQuietHour: () => false,
  isShabbat: () => false,
  nextAllowedSendTime: () => new Date(),
}));

vi.mock("@/lib/whatsapp/template-lookup", () => ({
  getTemplateByName: mockGetTemplateByName,
  getTemplateById: vi.fn(async () => null),
}));

vi.mock("@/lib/whatsapp/index", () => ({
  whatsappService: {
    sendTemplate: mockWhatsappSendTemplate,
  },
}));

vi.mock("@/lib/campaigns/recipients", () => ({
  getSegmentRecipients: mockGetSegmentRecipients,
}));

// ---------------------------------------------------------------------------
// Import לאחר ה-mocks
// ---------------------------------------------------------------------------

import { processCampaigns, LEASE_TTL_MS } from "@/lib/campaigns/sender";

// ---------------------------------------------------------------------------
// מסד קמפיינים בזיכרון
// ---------------------------------------------------------------------------

type FakeCampaign = {
  id: string;
  status: string;
  scheduledAt: Date | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  segmentId: string | null;
  offerText: string;
  offerLink: string | null;
  template: { name: string } | null;
};

let campaigns: FakeCampaign[] = [];

function baseCampaign(overrides: Partial<FakeCampaign> = {}): FakeCampaign {
  return {
    id: "campaign-1",
    status: "SCHEDULED",
    scheduledAt: new Date(0), // מועד שכבר הגיע
    sentAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    segmentId: "seg-1",
    offerText: "10% הנחה על טיפולי פנים",
    offerLink: null,
    template: { name: "promo_general" },
    ...overrides,
  };
}

/** מסד הודעות בזיכרון — רק השדות שהשולח קורא/כותב */
type FakeMessage = {
  id: string;
  clientId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  status: string;
};
let messages: FakeMessage[] = [];

function installFakeCampaignStore() {
  mockCampaignFindMany.mockImplementation(
    async ({ where }: { where: { status?: string; scheduledAt?: { lte: Date } } }) =>
      campaigns
        .filter((c) => where.status === undefined || c.status === where.status)
        .filter(
          (c) =>
            where.scheduledAt === undefined ||
            (c.scheduledAt !== null && c.scheduledAt.getTime() <= where.scheduledAt.lte.getTime())
        )
        .map((c) => ({ ...c }))
  );

  // עדכון מותנה — גוף סינכרוני אחד (כמו UPDATE ... WHERE ... ב-DB). updatedAt מתעדכן אוטומטית (@updatedAt)
  mockCampaignUpdateMany.mockImplementation(
    async ({
      where,
      data,
    }: {
      where: { id: string; status: string; updatedAt?: Date };
      data: Partial<FakeCampaign>;
    }) => {
      const hits = campaigns.filter(
        (c) =>
          c.id === where.id &&
          c.status === where.status &&
          (where.updatedAt === undefined || c.updatedAt.getTime() === where.updatedAt.getTime())
      );
      for (const c of hits) Object.assign(c, { updatedAt: new Date(), ...data });
      return { count: hits.length };
    }
  );

  mockCampaignUpdate.mockImplementation(
    async ({ where, data }: { where: { id: string }; data: Partial<FakeCampaign> }) => {
      const c = campaigns.find((x) => x.id === where.id);
      if (c) Object.assign(c, { updatedAt: new Date() }, data);
      return c ?? {};
    }
  );
}

function installFakeMessageStore() {
  messages = [];
  let seq = 0;
  mockMessageCreate.mockImplementation(async ({ data }: { data: Partial<FakeMessage> }) => {
    const msg: FakeMessage = {
      id: `msg-${++seq}`,
      clientId: data.clientId ?? null,
      sourceType: data.sourceType ?? null,
      sourceId: data.sourceId ?? null,
      status: data.status ?? "PENDING",
    };
    messages.push(msg);
    return { id: msg.id };
  });
  mockMessageFindMany.mockImplementation(
    async ({ where }: { where: { sourceType: string; sourceId: string } }) =>
      messages
        .filter(
          (m) =>
            m.sourceType === where.sourceType && m.sourceId === where.sourceId && m.clientId !== null
        )
        .map((m) => ({ clientId: m.clientId }))
  );
  mockMessageCount.mockImplementation(
    async ({ where }: { where: { sourceType: string; sourceId: string; status?: unknown } }) =>
      messages.filter(
        (m) =>
          m.sourceType === where.sourceType &&
          m.sourceId === where.sourceId &&
          m.clientId !== null &&
          (where.status === undefined ||
            (typeof where.status === "string" ? m.status === where.status : m.status !== "FAILED"))
      ).length
  );
  mockMessageUpdate.mockResolvedValue({});
}

// ---------------------------------------------------------------------------
// בדיקות
// ---------------------------------------------------------------------------

describe("claim smoke — processCampaigns (16.7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    campaigns = [baseCampaign()];
    installFakeCampaignStore();
    installFakeMessageStore();

    // אין נמענים — הקמפיין נסגר בלי שליחה (בודקים רק את התפיסה והמעבר לסטטוסים)
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: [],
      summary: { total: 0, withConsent: 0, excluded: { noConsent: 0, archived: 0 } },
    });
    mockClientFindMany.mockResolvedValue([]);
    mockWhatsappSendTemplate.mockResolvedValue({ messageId: "wa-1" });
    mockGetTemplateByName.mockResolvedValue({
      name: "promo_general",
      approvalStatus: "APPROVED",
      contentSid: "HX_test_promo",
    });
  });

  it("ריצות מקבילות על קמפיין SCHEDULED אחד → התפיסה מצליחה פעם אחת בלבד", async () => {
    const [r1, r2] = await Promise.all([processCampaigns(), processCampaigns()]);

    expect(r1.claimed + r2.claimed).toBe(1);
    // ה-claim נכשל לריצה השנייה (count=0) — כלומר נוצר מעבר SCHEDULED→SENDING יחיד
    const claimCounts = await Promise.all(
      mockCampaignUpdateMany.mock.results.map((r) => r.value as Promise<{ count: number }>)
    );
    expect(claimCounts.filter((c) => c.count === 1)).toHaveLength(1);
    expect(campaigns[0].status).toBe("SENT");
  });

  it("ריצה שנייה אחרי שהקמפיין הושלם (SENT) → לא נתפס ולא מעובד", async () => {
    const first = await processCampaigns();
    expect(first.claimed).toBe(1);
    expect(campaigns[0].status).toBe("SENT");

    const updatesBefore = mockCampaignUpdate.mock.calls.length;
    const second = await processCampaigns();

    expect(second.claimed).toBe(0);
    expect(second.sent).toBe(0);
    expect(mockCampaignUpdate.mock.calls.length).toBe(updatesBefore);
    expect(campaigns[0].status).toBe("SENT");
  });

  it("קמפיין DRAFT (לא SCHEDULED) אינו נתפס גם בריצות מקבילות", async () => {
    campaigns = [baseCampaign({ status: "DRAFT", scheduledAt: null })];

    const [r1, r2] = await Promise.all([processCampaigns(), processCampaigns()]);

    expect(r1.claimed + r2.claimed).toBe(0);
    expect(campaigns[0].status).toBe("DRAFT");
  });
});

describe("נעילת קמפיין ב-SENDING — ללא שליחה כפולה (16.7c)", () => {
  const RECIPIENTS = [
    { id: "client-1", firstName: "נועה", lastName: "כהן", phone: "+972500000001" },
    { id: "client-2", firstName: "מיכל", lastName: "לוי", phone: "+972500000002" },
  ];

  /** קמפיין ב-SENDING (כבר נתפס בעבר) עם updatedAt נתון */
  function sendingCampaign(updatedAt: Date): FakeCampaign {
    return baseCampaign({ status: "SENDING", scheduledAt: null, sentAt: new Date(0), updatedAt });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    installFakeCampaignStore();
    installFakeMessageStore();
    mockWhatsappSendTemplate.mockResolvedValue({ messageId: "wa-1" });
    mockGetTemplateByName.mockResolvedValue({
      name: "promo_general",
      approvalStatus: "APPROVED",
      contentSid: "HX_test_promo",
    });
    mockGetSegmentRecipients.mockResolvedValue({
      eligible: RECIPIENTS,
      summary: { total: 2, withConsent: 2, excluded: { noConsent: 0, archived: 0 } },
    });
    // שני הנמענים מסכימים לדיוור שיווקי ולא מאורכבים
    mockClientFindMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      RECIPIENTS.filter((r) => where.id.in.includes(r.id)).map((r) => ({
        id: r.id,
        status: "active",
        marketingConsentChannel: "whatsapp",
      }))
    );
  });

  it("שתי ריצות מקבילות על קמפיין SENDING (updatedAt ישן) → כל נמען מקבל הודעה פעם אחת בלבד", async () => {
    campaigns = [sendingCampaign(new Date(0))];

    const [r1, r2] = await Promise.all([processCampaigns(), processCampaigns()]);

    // ריצה אחת בלבד מעבדת את הקמפיין
    expect(r1.sent + r2.sent).toBe(2);
    expect(mockWhatsappSendTemplate).toHaveBeenCalledTimes(2);
    const recipientsSent = mockWhatsappSendTemplate.mock.calls.map((c) => c[0].to).sort();
    expect(recipientsSent).toEqual(RECIPIENTS.map((r) => r.phone).sort());
    expect(messages.filter((m) => m.clientId !== null)).toHaveLength(2);
    expect(campaigns[0].status).toBe("SENT");
  });

  it("ריצה שמוצאת נעילה טרייה (updatedAt לפני פחות מ-LEASE_TTL_MS) → מדלגת ואינה שולחת", async () => {
    campaigns = [sendingCampaign(new Date(Date.now() - LEASE_TTL_MS / 2))];

    const result = await processCampaigns();

    expect(result.sent).toBe(0);
    expect(mockGetSegmentRecipients).not.toHaveBeenCalled();
    expect(mockWhatsappSendTemplate).not.toHaveBeenCalled();
    expect(campaigns[0].status).toBe("SENDING");
  });

  it("ריצה שנפלה (נעילה ישנה מעבר ל-LEASE_TTL_MS) → הקמפיין נלקח ומושלם", async () => {
    campaigns = [sendingCampaign(new Date(Date.now() - LEASE_TTL_MS - 60_000))];

    const result = await processCampaigns();

    expect(result.sent).toBe(2);
    expect(mockWhatsappSendTemplate).toHaveBeenCalledTimes(2);
    expect(campaigns[0].status).toBe("SENT");
  });

  it("קמפיין שנתפס בריצה הזו (SCHEDULED→SENDING) מעובד באותה ריצה, בלי תלות בנעילה", async () => {
    campaigns = [baseCampaign({ status: "SCHEDULED", scheduledAt: new Date(0) })];

    const result = await processCampaigns();

    expect(result.claimed).toBe(1);
    expect(result.sent).toBe(2);
    expect(campaigns[0].status).toBe("SENT");
  });

  it("ריצה שנייה שמגיעה אחרי שהריצה הראשונה סיימה → לא שולחת שוב (CAS על updatedAt)", async () => {
    campaigns = [sendingCampaign(new Date(0))];

    const first = await processCampaigns();
    const second = await processCampaigns();

    expect(first.sent).toBe(2);
    expect(second.sent).toBe(0);
    expect(mockWhatsappSendTemplate).toHaveBeenCalledTimes(2);
  });
});
