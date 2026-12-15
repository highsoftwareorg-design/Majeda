/**
 * בדיקות יחידה ל-`submitContactForm` (משימות 19.7, 19.16) — ללא DB וללא שליחה אמיתית.
 * `sendLeadToOwner` ו-`next/headers` מוקמים; Prisma מוקם כך שכל שימוש ב-`client.*` נכשל.
 * נתוני דמה בלבד.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
      findFirst: forbid(),
    },
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: noClientDb }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/leads/send-lead-to-owner", () => ({ sendLeadToOwner: vi.fn() }));

import { headers } from "next/headers";
import { sendLeadToOwner } from "@/lib/leads/send-lead-to-owner";
import { buildLeadTemplateValues } from "@/lib/leads/lead-message-values";
import { submitContactForm } from "./contact";
import { CONTACT_NAME_MAX_LENGTH, CONTACT_NOTE_MAX_LENGTH } from "@/lib/validations/contact";

const headersMock = vi.mocked(headers);
const sender = vi.mocked(sendLeadToOwner);

const FAKE_PHONE = "0501110099";
const VALIDATION_MESSAGE = "נא לתקן את השדות המסומנים ולנסות שוב.";
const SEND_FAILED_MESSAGE = "אירעה שגיאה בשליחת הפרטים. נא לפנות אלינו ישירות דרך WhatsApp.";
const RATE_MESSAGE = "נשלחו יותר מדי בקשות. נא לנסות שוב מאוחר יותר.";

type Input = Parameters<typeof submitContactForm>[0];

function validInput(overrides: Record<string, unknown> = {}): Input {
  return {
    name: "לקוחה בדיקה",
    phone: FAKE_PHONE,
    treatmentId: "",
    note: "",
    website: "",
    ...overrides,
  } as Input;
}

function setIp(ip: string) {
  headersMock.mockResolvedValue(
    new Headers({ "x-vercel-forwarded-for": ip }) as unknown as Awaited<ReturnType<typeof headers>>
  );
}

let ipCounter = 0;
function useFreshIp() {
  ipCounter += 1;
  setIp(`10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`);
}

function expectNoClientDb() {
  for (const fn of Object.values(noClientDb.client)) expect(fn).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(noClientDb.client)) {
    fn.mockImplementation(() => {
      throw new Error("prisma.client must never be called by the contact form");
    });
  }
  sender.mockResolvedValue({ delivered: true, reason: "sent" });
  useFreshIp();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("submitContactForm - honeypot", () => {
  it("website מלא: הצלחה מדומה בלי שולח ובלי DB", async () => {
    const result = await submitContactForm(validInput({ website: "http://spam.example" }));
    expect(result).toEqual({ ok: true });
    expect(sender).not.toHaveBeenCalled();
    expectNoClientDb();
  });

  it("honeypot מלא גובר גם על קלט לא תקין", async () => {
    const result = await submitContactForm(validInput({ website: "bot", phone: "123", name: "" }));
    expect(result).toEqual({ ok: true });
    expect(sender).not.toHaveBeenCalled();
  });
});

describe("submitContactForm - ולידציה: אין שליחה", () => {
  it("קלט שאינו אובייקט", async () => {
    const result = await submitContactForm(null as unknown as Input);
    expect(result).toEqual({ ok: false, code: "validation", message: VALIDATION_MESSAGE });
    expect(sender).not.toHaveBeenCalled();
  });

  it("שדה שאינו מחרוזת", async () => {
    const result = await submitContactForm(validInput({ name: 42 }));
    expect(result).toEqual({ ok: false, code: "validation", message: VALIDATION_MESSAGE });
    expect(sender).not.toHaveBeenCalled();
  });

  it("טלפון לא תקין", async () => {
    const result = await submitContactForm(validInput({ phone: "12345" }));
    expect(result).toEqual({ ok: false, code: "validation", message: VALIDATION_MESSAGE });
    expect(sender).not.toHaveBeenCalled();
  });

  it("שם ריק", async () => {
    expect((await submitContactForm(validInput({ name: "   " }))).ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });

  it("שם של 81 תווים נדחה, ללא חיתוך שקט", async () => {
    const result = await submitContactForm(
      validInput({ name: "א".repeat(CONTACT_NAME_MAX_LENGTH + 1) })
    );
    expect(result.ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });

  it("הערה של 501 תווים נדחית", async () => {
    const result = await submitContactForm(
      validInput({ note: "ב".repeat(CONTACT_NOTE_MAX_LENGTH + 1) })
    );
    expect(result.ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });
});

describe("submitContactForm - שליחה לבעלים", () => {
  it("טופס תקין: שולח פעם אחת עם הערכים המחוטאים מ-buildLeadTemplateValues, ומחזיר ok:true", async () => {
    const raw = {
      name: "דנה   כהן",
      phone: "+972 50-111-0099",
      treatmentId: "טיפול פנים",
      note: "שלום\nראו http://evil.example {{1}}",
    };
    const result = await submitContactForm(validInput({ ...raw, name: `   ${raw.name}   ` }));

    expect(result).toEqual({ ok: true });
    expect(sender).toHaveBeenCalledTimes(1);
    const expected = buildLeadTemplateValues(raw);
    expect(sender.mock.calls[0][0]).toEqual(expected);
    expect(expected.leadPhone).toBe(FAKE_PHONE);
    expect(sender.mock.calls[0][0].leadNote).not.toMatch(/http|\{\{|\n/);
    expectNoClientDb();
  });

  it("treatmentId של other: 'לא צוין'", async () => {
    await submitContactForm(validInput({ treatmentId: "other" }));
    expect(sender.mock.calls[0][0].leadTreatment).toBe("לא צוין");
  });

  it("marketingConsent שנשאר בקלט מתעלמים ממנו: לא נדחה ולא מגיע לשולח", async () => {
    const result = await submitContactForm(validInput({ marketingConsent: true }));
    expect(result).toEqual({ ok: true });
    expect(JSON.stringify(sender.mock.calls[0][0])).not.toMatch(/marketing/i);
    expect(await submitContactForm(validInput({ marketingConsent: "yes" }))).toEqual({ ok: true });
  });

  it.each(["daily_cap", "send_failed", "no_recipient"] as const)(
    "delivered:false (%s) -> ok:false עם fallback:true",
    async (reason) => {
      sender.mockResolvedValue({ delivered: false, reason });
      const result = await submitContactForm(validInput());
      expect(result).toEqual({ ok: false, code: "send_failed", message: SEND_FAILED_MESSAGE, fallback: true });
    }
  );

  it("duplicate (delivered:true) נראה לגולשת כהצלחה זהה", async () => {
    sender.mockResolvedValue({ delivered: true, reason: "duplicate" });
    expect(await submitContactForm(validInput())).toStrictEqual({ ok: true });
  });

  it("mock_mode בפרודקשן: ok:false + fallback:true", async () => {
    vi.stubEnv("NODE_ENV", "production");
    sender.mockResolvedValue({ delivered: false, reason: "mock_mode" });
    const result = await submitContactForm(validInput());
    expect(result).toEqual({ ok: false, code: "send_failed", message: SEND_FAILED_MESSAGE, fallback: true });
  });

  it.each(["development", "test"])("mock_mode ב-%s: ok:true", async (env) => {
    vi.stubEnv("NODE_ENV", env);
    sender.mockResolvedValue({ delivered: false, reason: "mock_mode" });
    expect(await submitContactForm(validInput())).toEqual({ ok: true });
  });

  it("שולח שזורק -> ok:false, לא נזרק, ללא PII בתשובה", async () => {
    sender.mockRejectedValue(new Error(`boom ${FAKE_PHONE}`));
    const result = await submitContactForm(validInput());
    expect(result).toEqual({ ok: false, code: "send_failed", message: SEND_FAILED_MESSAGE, fallback: true });
    expect(JSON.stringify(result)).not.toContain(FAKE_PHONE);
  });
});

describe("submitContactForm - הגבלת קצב לפי IP", () => {
  it("5 בקשות תקינות מאושרות, ה-6 נחסמת בלי שליחה", async () => {
    setIp("172.16.9.1");
    for (let i = 0; i < 5; i += 1) {
      expect(await submitContactForm(validInput())).toEqual({ ok: true });
    }
    expect(sender).toHaveBeenCalledTimes(5);

    const blocked = await submitContactForm(validInput());
    expect(blocked).toEqual({ ok: false, code: "rate_limited", message: RATE_MESSAGE });
    expect(sender).toHaveBeenCalledTimes(5);
  });

  it("IP אחר אינו מושפע מחסימה של IP קודם", async () => {
    setIp("172.16.9.2");
    for (let i = 0; i < 6; i += 1) await submitContactForm(validInput());
    setIp("172.16.9.3");
    expect(await submitContactForm(validInput())).toEqual({ ok: true });
  });

  it("בקשות שנדחו בוולידציה או honeypot אינן נספרות במכסה", async () => {
    setIp("172.16.9.4");
    for (let i = 0; i < 10; i += 1) {
      await submitContactForm(validInput({ name: "" }));
      await submitContactForm(validInput({ website: "bot" }));
    }
    expect(await submitContactForm(validInput())).toEqual({ ok: true });
  });

  it("ללא IP ניתן לקביעה: אין הגבלה, והשגיאה לא נזרקת", async () => {
    headersMock.mockRejectedValue(new Error("headers unavailable"));
    for (let i = 0; i < 6; i += 1) {
      expect(await submitContactForm(validInput())).toEqual({ ok: true });
    }
  });
});

describe("submitContactForm - קודי כשל (25.9)", () => {
  it("validation: קלט לא אובייקט, שדה לא מחרוזת, שדה פסול", async () => {
    for (const input of [null as unknown as Input, validInput({ name: 42 }), validInput({ phone: "1" })]) {
      const r = await submitContactForm(input);
      expect(r).toEqual({ ok: false, code: "validation", message: VALIDATION_MESSAGE });
      expect("fallback" in r).toBe(false);
    }
  });

  it("send_failed: כל הסיבות, mock_mode בפרודקשן, וזריקה", async () => {
    for (const reason of ["daily_cap", "send_failed", "no_recipient"] as const) {
      sender.mockResolvedValue({ delivered: false, reason });
      const r = await submitContactForm(validInput());
      expect(r).toMatchObject({ ok: false, code: "send_failed", fallback: true });
    }
    vi.stubEnv("NODE_ENV", "production");
    sender.mockResolvedValue({ delivered: false, reason: "mock_mode" });
    expect(await submitContactForm(validInput())).toMatchObject({ ok: false, code: "send_failed" });
    sender.mockRejectedValue(new Error("boom"));
    expect(await submitContactForm(validInput())).toMatchObject({ ok: false, code: "send_failed" });
  });

  it("rate_limited: הבקשה השישית, ללא fallback", async () => {
    setIp("172.16.9.50");
    for (let i = 0; i < 5; i += 1) await submitContactForm(validInput());
    const r = await submitContactForm(validInput());
    expect(r).toEqual({ ok: false, code: "rate_limited", message: RATE_MESSAGE });
  });

  it("הצלחה והצלחת honeypot: בדיוק { ok: true } ללא code", async () => {
    expect(await submitContactForm(validInput())).toStrictEqual({ ok: true });
    expect(await submitContactForm(validInput({ website: "bot" }))).toStrictEqual({ ok: true });
  });
});
