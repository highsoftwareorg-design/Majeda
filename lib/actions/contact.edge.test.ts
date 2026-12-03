/**
 * בדיקות קצה משלימות ל-`submitContactForm` (משימה 18.4) — מוקי Prisma בלבד, נתוני דמה.
 * מתמקדות בכלל "הסכמה לעולם לא מורדת", בקלט עוין, ובמירוץ P2002.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: { client: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

import { prisma } from "@/lib/db/prisma";
import { headers } from "next/headers";
import { submitContactForm } from "./contact";

const db = vi.mocked(prisma.client);
const headersMock = vi.mocked(headers);

type Input = Parameters<typeof submitContactForm>[0];

function input(overrides: Record<string, unknown> = {}): Input {
  return {
    name: "לקוחה בדיקה",
    phone: "0501110077",
    treatmentId: "",
    note: "",
    marketingConsent: false,
    website: "",
    ...overrides,
  } as Input;
}

let n = 0;
beforeEach(() => {
  vi.resetAllMocks();
  n += 1;
  headersMock.mockResolvedValue(
    new Headers({ "x-vercel-forwarded-for": `10.9.${Math.floor(n / 250)}.${n % 250}` }) as never
  );
  db.findUnique.mockResolvedValue(null as never);
  db.create.mockResolvedValue({} as never);
  db.update.mockResolvedValue({} as never);
});

const existing = (ch: string) => ({ id: "c1", marketingConsentChannel: ch }) as never;

describe("הסכמה קיימת לעולם לא מורדת/נדרסת (18.4)", () => {
  it.each(["whatsapp", "sms", "email", "landing_page", "manual"])(
    "קיימ/ת עם ערוץ %s + checkbox מסומן/לא מסומן → אין update",
    async (channel) => {
      for (const consent of [true, false]) {
        db.findUnique.mockResolvedValue(existing(channel));
        const r = await submitContactForm(input({ marketingConsent: consent }));
        expect(r).toEqual({ ok: true });
      }
      expect(db.update).not.toHaveBeenCalled();
      expect(db.create).not.toHaveBeenCalled();
    }
  );

  it("קיימ/ת: update (אם קורה) מכיל רק ערוץ וחותמת, לא פרטים אישיים", async () => {
    db.findUnique.mockResolvedValue(existing("none"));
    await submitContactForm(input({ marketingConsent: true, name: "אחר", note: "x" }));
    expect(db.update).toHaveBeenCalledTimes(1);
    const data = (db.update.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(Object.keys(data).sort()).toEqual(["marketingConsentAt", "marketingConsentChannel"]);
    expect(data.marketingConsentChannel).toBe("landing_page");
  });

  it("חיפוש הקיים נעשה לפי הטלפון המנורמל (+972 ורווחים)", async () => {
    await submitContactForm(input({ phone: "+972 50-111-0077" }));
    expect(db.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { phone: "0501110077" } })
    );
  });
});

describe("מירוץ P2002 (18.4)", () => {
  const p2002 = Object.assign(new Error("dup"), { code: "P2002" });

  it("P2002 ואז הקיים עם none + הסכמה → שדרוג הסכמה בלבד, ok:true", async () => {
    db.findUnique
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(existing("none"));
    db.create.mockRejectedValue(p2002);
    const r = await submitContactForm(input({ marketingConsent: true }));
    expect(r).toEqual({ ok: true });
    expect(db.update).toHaveBeenCalledTimes(1);
  });

  it("P2002 ואז הקיים עם whatsapp + הסכמה → ללא update", async () => {
    db.findUnique
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(existing("whatsapp"));
    db.create.mockRejectedValue(p2002);
    const r = await submitContactForm(input({ marketingConsent: true }));
    expect(r).toEqual({ ok: true });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("P2002 ואז הרשומה נעלמה → עדיין ok:true", async () => {
    db.create.mockRejectedValue(p2002);
    expect(await submitContactForm(input())).toEqual({ ok: true });
  });

  it("P2002 ואז שליפה נכשלת → הודעת שגיאה כללית ללא PII", async () => {
    db.findUnique
      .mockResolvedValueOnce(null as never)
      .mockRejectedValueOnce(new Error("0501110077 boom"));
    db.create.mockRejectedValue(p2002);
    const r = await submitContactForm(input());
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("0501110077");
  });
});

describe("קלט עוין (18.4)", () => {
  it("honeypot מכיל רווחים בלבד → לא נחשב honeypot, נשמר כרגיל", async () => {
    const r = await submitContactForm(input({ website: "   " }));
    expect(r).toEqual({ ok: true });
    expect(db.create).toHaveBeenCalledTimes(1);
  });

  it("treatmentId של 81 תווים נדחה", async () => {
    const r = await submitContactForm(input({ treatmentId: "א".repeat(81) }));
    expect(r.ok).toBe(false);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("גבולות מדויקים: שם 80 ו-note 500 מתקבלים", async () => {
    const r = await submitContactForm(
      input({ name: "א".repeat(80), note: "ב".repeat(500) })
    );
    expect(r).toEqual({ ok: true });
  });

  it("שם של רווחים בלבד נדחה", async () => {
    expect((await submitContactForm(input({ name: "     " }))).ok).toBe(false);
  });

  it.each([
    ["name", ["x"]],
    ["phone", { a: 1 }],
    ["note", null],
    ["treatmentId", 5],
    ["marketingConsent", "true"],
    ["marketingConsent", 1],
  ])("שדה %s מטיפוס שגוי → ok:false בלי DB", async (key, value) => {
    const r = await submitContactForm(input({ [key]: value }));
    expect(r.ok).toBe(false);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("קלט מערך / מחרוזת / undefined → ok:false בלי DB", async () => {
    for (const bad of [[], "x", undefined]) {
      const r = await submitContactForm(bad as unknown as Input);
      expect(r.ok).toBe(false);
    }
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("שדות עודפים (source, marketingConsentChannel) אינם נכתבים", async () => {
    await submitContactForm(
      input({ source: "admin", marketingConsentChannel: "whatsapp", id: "x", isAdmin: true })
    );
    const data = (db.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.source).toBe("landing_page");
    expect(data.marketingConsentChannel).toBe("none");
    expect(data).not.toHaveProperty("id");
    expect(data).not.toHaveProperty("isAdmin");
  });

  it("הודעת שגיאת ולידציה אינה מכילה את הקלט", async () => {
    const r = await submitContactForm(input({ phone: "SECRET-INPUT" }));
    expect(JSON.stringify(r)).not.toContain("SECRET-INPUT");
  });
});
