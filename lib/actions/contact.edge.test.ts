/**
 * בדיקות קצה משלימות ל-`submitContactForm` (משימות 19.7, 19.16): קלט עוין, גבולות,
 * חיטוי ופרטיות. שולח ו-headers מוקמים; Prisma נכשל בכל שימוש ב-`client.*`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const noClientDb = vi.hoisted(() => {
  const forbid = () =>
    vi.fn(() => {
      throw new Error("prisma.client must never be called by the contact form");
    });
  return {
    client: {
      create: forbid(),
      update: forbid(),
      upsert: forbid(),
      findUnique: forbid(),
    },
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: noClientDb }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/leads/send-lead-to-owner", () => ({ sendLeadToOwner: vi.fn() }));

import { headers } from "next/headers";
import { sendLeadToOwner } from "@/lib/leads/send-lead-to-owner";
import { submitContactForm } from "./contact";

const headersMock = vi.mocked(headers);
const sender = vi.mocked(sendLeadToOwner);

type Input = Parameters<typeof submitContactForm>[0];

function input(overrides: Record<string, unknown> = {}): Input {
  return {
    name: "לקוחה בדיקה",
    phone: "0501110077",
    treatmentId: "",
    note: "",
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
  sender.mockResolvedValue({ delivered: true, reason: "sent" });
});

describe("קלט עוין", () => {
  it("honeypot של רווחים בלבד אינו honeypot: נשלח כרגיל", async () => {
    expect(await submitContactForm(input({ website: "   " }))).toEqual({ ok: true });
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it("website שאינו מחרוזת נדחה (לא honeypot, לא נשלח)", async () => {
    expect((await submitContactForm(input({ website: 5 }))).ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });

  it("treatmentId של 81 תווים נדחה", async () => {
    expect((await submitContactForm(input({ treatmentId: "א".repeat(81) }))).ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });

  it("גבולות מדויקים: שם 80 ו-note 500 מתקבלים, והערה נחתכת בהודעה ל-200", async () => {
    const r = await submitContactForm(input({ name: "א".repeat(80), note: "ב".repeat(500) }));
    expect(r).toEqual({ ok: true });
    const values = sender.mock.calls[0][0];
    expect(values.leadNote.length).toBeLessThanOrEqual(200);
    expect(values.leadNote.endsWith("…")).toBe(true);
  });

  it("שם של רווחים בלבד נדחה", async () => {
    expect((await submitContactForm(input({ name: "     " }))).ok).toBe(false);
  });

  it.each([
    ["name", ["x"]],
    ["phone", { a: 1 }],
    ["note", null],
    ["treatmentId", 5],
  ])("שדה %s מטיפוס שגוי: ok:false בלי שליחה", async (key, value) => {
    expect((await submitContactForm(input({ [key]: value }))).ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });

  it.each([true, false, "true", 1, null])(
    "marketingConsent שנשאר בקלט (%s) מתעלמים ממנו, לא נדחה",
    async (value) => {
      const r = await submitContactForm(input({ marketingConsent: value }));
      expect(r).toEqual({ ok: true });
      expect(JSON.stringify(sender.mock.calls.at(-1)?.[0])).not.toMatch(/marketing/i);
    }
  );

  it("קלט מערך / מחרוזת / undefined: ok:false בלי שליחה", async () => {
    for (const bad of [[], "x", undefined]) {
      expect((await submitContactForm(bad as unknown as Input)).ok).toBe(false);
    }
    expect(sender).not.toHaveBeenCalled();
  });

  it("שדות עודפים אינם מגיעים לשולח (רק ארבעת ערכי התבנית)", async () => {
    await submitContactForm(
      input({ source: "admin", marketingConsentChannel: "whatsapp", id: "x", isAdmin: true })
    );
    expect(Object.keys(sender.mock.calls[0][0]).sort()).toEqual([
      "leadName",
      "leadNote",
      "leadPhone",
      "leadTreatment",
    ]);
  });

  it("הודעת שגיאת ולידציה אינה מכילה את הקלט", async () => {
    const r = await submitContactForm(input({ phone: "SECRET-INPUT" }));
    expect(JSON.stringify(r)).not.toContain("SECRET-INPUT");
  });
});

describe("חיטוי ופרטיות", () => {
  it("הזרקת תחביר תבנית, שורות חדשות וקישורים בהערה מנוטרלים", async () => {
    await submitContactForm(
      input({ note: "a\r\nb\tc {{1}} www.evil.example mail me@evil.example" })
    );
    const { leadNote } = sender.mock.calls[0][0];
    expect(leadNote).not.toMatch(/[\r\n\t]|\{\{|\}\}|evil/);
    expect(leadNote).toContain("[קישור הוסר]");
  });

  it("טלפון בפורמט בינלאומי מנורמל ל-05XXXXXXXX", async () => {
    await submitContactForm(input({ phone: "+972501110077" }));
    expect(sender.mock.calls[0][0].leadPhone).toBe("0501110077");
  });

  it("כשל שולח אינו מדליף טלפון או שם בתשובה או בלוג", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    sender.mockRejectedValue(new Error("0501110077 לקוחה בדיקה"));
    const r = await submitContactForm(input());
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/0501110077|לקוחה בדיקה/);
    const logged = JSON.stringify([...errSpy.mock.calls, ...logSpy.mock.calls]);
    expect(logged).not.toMatch(/0501110077|לקוחה בדיקה/);
    errSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("אף שימוש ב-prisma.client גם בנתיבי כשל", async () => {
    sender.mockResolvedValue({ delivered: false, reason: "daily_cap" });
    await submitContactForm(input());
    sender.mockRejectedValue(new Error("x"));
    await submitContactForm(input());
    for (const fn of Object.values(noClientDb.client)) expect(fn).not.toHaveBeenCalled();
  });
});
