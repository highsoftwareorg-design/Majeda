/**
 * בדיקת אינטגרציה (19.16): `submitContactForm` -> `buildLeadTemplateValues` -> `sendLeadToOwner` האמיתי,
 * כשהגבולות החיצוניים מוקמים: Prisma (בזיכרון בלבד), `sendTemplatedMessage` (ללא Twilio/Meta) ו-headers.
 * אין חיבור למסד הנתונים (לא Neon) ואין שליחה אמיתית; נתוני דמה בלבד.
 * הטופס אינו יוצר Client: כל שימוש ב-`prisma.client.*` נכשל.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => {
  const forbid = () =>
    vi.fn(() => {
      throw new Error("prisma.client must never be called by the contact form");
    });
  return {
    client: { create: forbid(), update: forbid(), upsert: forbid(), findUnique: forbid() },
    message: { create: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/followups/admin-recipient", () => ({ getAdminWhatsAppRecipient: vi.fn() }));
vi.mock("@/lib/whatsapp/send-with-template", () => ({ sendTemplatedMessage: vi.fn() }));

import { headers } from "next/headers";
import { getAdminWhatsAppRecipient } from "@/lib/followups/admin-recipient";
import { sendTemplatedMessage } from "@/lib/whatsapp/send-with-template";
import { submitContactForm } from "./contact";

const sendMock = vi.mocked(sendTemplatedMessage);
const FAKE_PHONE = "0501110099";
const OWNER = "+972501110000";

type Input = Parameters<typeof submitContactForm>[0];
const form = (o: Record<string, unknown> = {}): Input =>
  ({
    name: "דנה בדיקה",
    phone: FAKE_PHONE,
    treatmentId: "טיפול פנים",
    note: "הערה",
    website: "",
    ...o,
  }) as Input;

let n = 0;
beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(db.client)) {
    fn.mockImplementation(() => {
      throw new Error("prisma.client must never be called by the contact form");
    });
  }
  n += 1;
  vi.mocked(headers).mockResolvedValue(
    new Headers({ "x-vercel-forwarded-for": `10.7.${Math.floor(n / 250)}.${n % 250}` }) as never
  );
  db.message.create.mockResolvedValue({ id: "msg-1" });
  db.message.count.mockResolvedValue(0);
  db.message.findFirst.mockResolvedValue(null);
  sendMock.mockResolvedValue({ ok: true } as never);
  vi.mocked(getAdminWhatsAppRecipient).mockReturnValue(OWNER);
  vi.stubEnv("LEAD_HASH_SECRET", "");
  vi.stubEnv("WHATSAPP_MODE", "real");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("submitContactForm (integration, mocked boundaries)", () => {
  it("מצב real: נשלחת הודעה אחת לבעלים עם ערכי התבנית, ו-Client לא נוצר", async () => {
    const r = await submitContactForm(form());
    expect(r).toEqual({ ok: true });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0][0]).toMatchObject({
      to: OWNER,
      templateName: "admin_new_lead",
      values: {
        leadName: "דנה בדיקה",
        leadPhone: FAKE_PHONE,
        leadTreatment: "טיפול פנים",
        leadNote: "הערה",
      },
    });
    for (const fn of Object.values(db.client)) expect(fn).not.toHaveBeenCalled();
  });

  it("יומן Message לא מכיל PII (content/clientId ריקים)", async () => {
    await submitContactForm(form());
    const data = db.message.create.mock.calls[0][0].data;
    expect(data.clientId).toBeNull();
    expect(data).not.toHaveProperty("content");
    expect(JSON.stringify(data)).not.toContain(FAKE_PHONE);
  });

  it("תקרה יומית שהושגה: ok:false + fallback, בלי שליחה", async () => {
    db.message.count.mockResolvedValue(20);
    const r = await submitContactForm(form());
    expect(r).toMatchObject({ ok: false, fallback: true });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("אין נמען: ok:false + fallback", async () => {
    vi.mocked(getAdminWhatsAppRecipient).mockReturnValue(null);
    const r = await submitContactForm(form());
    expect(r).toMatchObject({ ok: false, fallback: true });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("כשל קבוע של התבנית: ok:false + fallback, ניסיון יחיד", async () => {
    sendMock.mockResolvedValue({ ok: false, errorCode: "no_approved_template" } as never);
    const r = await submitContactForm(form());
    expect(r).toMatchObject({ ok: false, fallback: true });
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("mock (WHATSAPP_MODE לא real): לא נשלח; בטסט ok:true, ושורת MOCK אחת", async () => {
    vi.stubEnv("WHATSAPP_MODE", "mock");
    const r = await submitContactForm(form());
    expect(r).toEqual({ ok: true });
    expect(sendMock).not.toHaveBeenCalled();
    expect(db.message.create).toHaveBeenCalledTimes(1);
    expect(db.message.create.mock.calls[0][0].data.status).toBe("MOCK");
  });

  it("mock בפרודקשן: ok:false + fallback", async () => {
    vi.stubEnv("WHATSAPP_MODE", "mock");
    vi.stubEnv("NODE_ENV", "production");
    const r = await submitContactForm(form());
    expect(r).toMatchObject({ ok: false, fallback: true });
  });

  it("dedupe (עם LEAD_HASH_SECRET): פנייה כפולה נראית כהצלחה ולא נשלחת שוב", async () => {
    vi.stubEnv("LEAD_HASH_SECRET", "test-secret-not-real");
    db.message.findFirst.mockResolvedValue({ createdAt: new Date() });
    const r = await submitContactForm(form());
    expect(r).toStrictEqual({ ok: true });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("כשל DB ביומן ההודעות: ok:false + fallback, לא נזרק", async () => {
    db.message.create.mockRejectedValue(new Error("db down"));
    const r = await submitContactForm(form());
    expect(r).toMatchObject({ ok: false, fallback: true });
  });
});
