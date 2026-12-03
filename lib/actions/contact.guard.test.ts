/**
 * בדיקות יחידה ל-`submitContactForm` (משימה 18.4) — ללא מסד נתונים אמיתי.
 * Prisma ו-`next/headers` מוקמים. הערכי טלפון/שם הם מדומים בלבד.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    client: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(),
}));

import { prisma } from "@/lib/db/prisma";
import { headers } from "next/headers";
import { submitContactForm } from "./contact";
import { CONTACT_NAME_MAX_LENGTH, CONTACT_NOTE_MAX_LENGTH } from "@/lib/validations/contact";

const db = vi.mocked(prisma.client);
const headersMock = vi.mocked(headers);

const FAKE_PHONE = "0501110099";

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    name: "לקוחה בדיקה",
    phone: FAKE_PHONE,
    treatmentId: "",
    note: "",
    marketingConsent: false,
    website: "",
    ...overrides,
  } as Parameters<typeof submitContactForm>[0];
}

/** IP שונה לכל בדיקה כדי שמונה ההגבלה לא ישפיע בין בדיקות */
let ipCounter = 0;
function useFreshIp() {
  ipCounter += 1;
  const ip = `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
  headersMock.mockResolvedValue(
    new Headers({ "x-vercel-forwarded-for": ip }) as unknown as Awaited<ReturnType<typeof headers>>
  );
}

const existingClient = (marketingConsentChannel: string) => ({
  id: "client-1",
  marketingConsentChannel,
});

beforeEach(() => {
  vi.resetAllMocks();
  db.findUnique.mockResolvedValue(null as never);
  db.create.mockResolvedValue({} as never);
  db.update.mockResolvedValue({} as never);
  useFreshIp();
});

describe("submitContactForm — honeypot (18.4)", () => {
  it("שדה website מלא → הצלחה מדומה בלי שום פעולת DB", async () => {
    const result = await submitContactForm(validInput({ website: "http://spam.example" }));

    expect(result).toEqual({ ok: true });
    expect(db.findUnique).not.toHaveBeenCalled();
    expect(db.create).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("honeypot מלא גובר גם על קלט לא תקין — התשובה זהה להצלחה", async () => {
    const result = await submitContactForm(
      validInput({ website: "bot", phone: "123", name: "" })
    );
    expect(result).toEqual({ ok: true });
    expect(db.create).not.toHaveBeenCalled();
  });
});

describe("submitContactForm — קלט וגבולות (18.4)", () => {
  it("קלט שאינו אובייקט → שגיאה כללית בלי DB", async () => {
    const result = await submitContactForm(null as unknown as Parameters<typeof submitContactForm>[0]);
    expect(result.ok).toBe(false);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("שדה שאינו מחרוזת → שגיאה כללית בלי DB", async () => {
    const result = await submitContactForm(validInput({ name: 42 }));
    expect(result).toEqual({ ok: false, message: "נא לתקן את השדות המסומנים ולנסות שוב." });
    expect(db.create).not.toHaveBeenCalled();
  });

  it("שם של 81 תווים נדחה, ללא חיתוך שקט", async () => {
    const result = await submitContactForm(
      validInput({ name: "א".repeat(CONTACT_NAME_MAX_LENGTH + 1) })
    );
    expect(result.ok).toBe(false);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("הערה של 501 תווים נדחית", async () => {
    const result = await submitContactForm(
      validInput({ note: "ב".repeat(CONTACT_NOTE_MAX_LENGTH + 1) })
    );
    expect(result.ok).toBe(false);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("רווחים בקצוות של שם נחתכים לפני השמירה", async () => {
    const result = await submitContactForm(validInput({ name: "   דנה   כהן   " }));

    expect(result).toEqual({ ok: true });
    expect(db.create).toHaveBeenCalledTimes(1);
    const data = db.create.mock.calls[0][0].data;
    expect(data.firstName).toBe("דנה");
    expect(data.lastName).toBe("כהן");
  });
});

describe("submitContactForm — לקוח/ה קיימ/ת: בלי דריסה (18.4)", () => {
  it("לקוח/ה קיימ/ת עם שם/הערה/מקור שונים → אף שדה לא נכתב", async () => {
    db.findUnique.mockResolvedValue(existingClient("whatsapp") as never);

    const result = await submitContactForm(
      validInput({ name: "שם אחר לגמרי", note: "הערה חדשה", treatmentId: "טיפול פנים" })
    );

    expect(result).toEqual({ ok: true });
    expect(db.create).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("קיימ/ת עם ערוץ קיים וה-checkbox לא מסומן → ללא שינוי ערוץ או חותמת", async () => {
    db.findUnique.mockResolvedValue(existingClient("whatsapp") as never);

    const result = await submitContactForm(validInput({ marketingConsent: false }));

    expect(result).toEqual({ ok: true });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("קיימ/ת עם ערוץ whatsapp וה-checkbox מסומן → לא דורסים ערוץ/חותמת", async () => {
    db.findUnique.mockResolvedValue(existingClient("whatsapp") as never);

    const result = await submitContactForm(validInput({ marketingConsent: true }));

    expect(result).toEqual({ ok: true });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("קיימ/ת עם none וה-checkbox מסומן → landing_page וחותמת חדשה", async () => {
    db.findUnique.mockResolvedValue(existingClient("none") as never);

    const before = Date.now();
    const result = await submitContactForm(validInput({ marketingConsent: true }));

    expect(result).toEqual({ ok: true });
    expect(db.update).toHaveBeenCalledTimes(1);
    const args = db.update.mock.calls[0][0];
    expect(args.where).toEqual({ id: "client-1" });
    expect(args.data.marketingConsentChannel).toBe("landing_page");
    expect(args.data.marketingConsentAt).toBeInstanceOf(Date);
    expect((args.data.marketingConsentAt as Date).getTime()).toBeGreaterThanOrEqual(before);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("קיימ/ת עם none וה-checkbox לא מסומן → אין כתיבה", async () => {
    db.findUnique.mockResolvedValue(existingClient("none") as never);

    const result = await submitContactForm(validInput({ marketingConsent: false }));

    expect(result).toEqual({ ok: true });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("מירוץ P2002 בזמן יצירה → מטופל כקיימ/ת, בלי החלפת פרטים", async () => {
    db.findUnique
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(existingClient("none") as never);
    db.create.mockRejectedValue({ code: "P2002" });

    const result = await submitContactForm(validInput({ marketingConsent: true }));

    expect(result).toEqual({ ok: true });
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.update.mock.calls[0][0].data.marketingConsentChannel).toBe("landing_page");
    expect(db.update.mock.calls[0][0].data).not.toHaveProperty("firstName");
    expect(db.update.mock.calls[0][0].data).not.toHaveProperty("note");
  });
});

describe("submitContactForm — לקוח/ה חדש/ה", () => {
  it("יצירה עם הסכמה → landing_page וחותמת; source של landing_page", async () => {
    const result = await submitContactForm(validInput({ marketingConsent: true }));

    expect(result).toEqual({ ok: true });
    const data = db.create.mock.calls[0][0].data;
    expect(data.marketingConsentChannel).toBe("landing_page");
    expect(data.marketingConsentAt).toBeInstanceOf(Date);
    expect(data.source).toBe("landing_page");
    expect(data.phone).toBe(FAKE_PHONE);
  });

  it("יצירה בלי הסכמה → none וחותמת null", async () => {
    await submitContactForm(validInput({ marketingConsent: false }));

    const data = db.create.mock.calls[0][0].data;
    expect(data.marketingConsentChannel).toBe("none");
    expect(data.marketingConsentAt).toBeNull();
  });

  it("טיפול מבוקש מתפריט נכנס לראש ההערה; 'other' לא נכנס", async () => {
    await submitContactForm(validInput({ treatmentId: "טיפול פנים", note: "שלום" }));
    expect(db.create.mock.calls[0][0].data.note).toBe("טיפול מבוקש: טיפול פנים\nשלום");
    expect(db.create.mock.calls[0][0].data.requestedTreatmentId).toBeNull();

    await submitContactForm(validInput({ treatmentId: "other", note: "" }));
    expect(db.create.mock.calls[1][0].data.note).toBeNull();
  });

  it("תשובת ההצלחה זהה בדיוק לקיימ/ת ולחדש/ה", async () => {
    const created = await submitContactForm(validInput({ phone: "0501110011" }));
    db.findUnique.mockResolvedValue(existingClient("whatsapp") as never);
    const existing = await submitContactForm(validInput({ phone: "0501110022" }));

    expect(created).toStrictEqual({ ok: true });
    expect(existing).toStrictEqual({ ok: true });
  });

  it("שגיאת DB שאינה P2002 → הודעה כללית בעברית ללא פרטי PII", async () => {
    db.create.mockRejectedValue(new Error("connection lost for 0501110099"));

    const result = await submitContactForm(validInput());

    expect(result).toEqual({
      ok: false,
      message: "אירעה שגיאה בשליחת הפרטים. נא לנסות שוב מאוחר יותר.",
    });
    expect(JSON.stringify(result)).not.toContain(FAKE_PHONE);
  });
});

describe("submitContactForm — הגבלת קצב לפי IP (18.4)", () => {
  it("5 בקשות תקינות מאותו IP מאושרות, ה-6 נחסמת בלי DB", async () => {
    headersMock.mockResolvedValue(
      new Headers({ "x-vercel-forwarded-for": "172.16.9.1" }) as unknown as Awaited<ReturnType<typeof headers>>
    );

    for (let i = 0; i < 5; i += 1) {
      const ok = await submitContactForm(validInput({ phone: `05011100${10 + i}` }));
      expect(ok).toEqual({ ok: true });
    }
    const createCallsBefore = db.create.mock.calls.length;

    const blocked = await submitContactForm(validInput({ phone: "0501110099" }));

    expect(blocked).toEqual({
      ok: false,
      message: "נשלחו יותר מדי בקשות. נא לנסות שוב מאוחר יותר.",
    });
    expect(db.create.mock.calls.length).toBe(createCallsBefore);
  });

  it("IP אחר אינו מושפע מחסימה של IP קודם", async () => {
    headersMock.mockResolvedValue(
      new Headers({ "x-vercel-forwarded-for": "172.16.9.2" }) as unknown as Awaited<ReturnType<typeof headers>>
    );
    for (let i = 0; i < 6; i += 1) {
      await submitContactForm(validInput({ phone: `05011100${20 + i}` }));
    }

    headersMock.mockResolvedValue(
      new Headers({ "x-vercel-forwarded-for": "172.16.9.3" }) as unknown as Awaited<ReturnType<typeof headers>>
    );
    expect(await submitContactForm(validInput({ phone: "0501110030" }))).toEqual({ ok: true });
  });

  it("בקשות שנדחו בוולידציה או honeypot אינן נספרות במכסה", async () => {
    headersMock.mockResolvedValue(
      new Headers({ "x-vercel-forwarded-for": "172.16.9.4" }) as unknown as Awaited<ReturnType<typeof headers>>
    );
    for (let i = 0; i < 10; i += 1) {
      await submitContactForm(validInput({ name: "" }));
      await submitContactForm(validInput({ website: "bot" }));
    }

    expect(await submitContactForm(validInput({ phone: "0501110040" }))).toEqual({ ok: true });
  });

  it("ללא IP ניתן לקביעה (למשל פיתוח מקומי) → אין הגבלה, והשגיאה לא נזרקת", async () => {
    headersMock.mockRejectedValue(new Error("headers unavailable"));

    for (let i = 0; i < 6; i += 1) {
      expect(await submitContactForm(validInput({ phone: `05011100${50 + i}` }))).toEqual({ ok: true });
    }
  });
});
