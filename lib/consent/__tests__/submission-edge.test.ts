/**
 * בדיקות קצה משלימות ל-18.1/18.2: ולידציית חתימה, IP ו-hash. נתוני דמה בלבד.
 */
import { describe, it, expect } from "vitest";
import { validateSubmission, SUBMISSION_ERRORS } from "@/lib/consent/validate-submission";
import { getClientIp } from "@/lib/consent/audit-ip";
import { computeAuditHash, computeAuditHashV1, verifyAuditHash } from "@/lib/consent/audit-hash";

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24),
]).toString("base64");
const VALID = `data:image/png;base64,${PNG}`;

const FIELDS = [
  { id: "agree", type: "checkbox", label: "קראתי", required: true },
  { id: "sig", type: "signature", label: "חתימה", required: true },
];
const NOW = new Date(2026, 11, 3, 12);
const ADULT = new Date(1990, 0, 1);

const run = (body: unknown, extra: { fields?: unknown; birth?: Date | null } = {}) =>
  validateSubmission({
    body,
    templateFields: extra.fields ?? FIELDS,
    birthDate: extra.birth === undefined ? ADULT : extra.birth,
    now: NOW,
  });
const good = (o: Record<string, unknown> = {}) => ({
  fieldValues: { agree: true },
  signatureClientData: VALID,
  ...o,
});

describe("ולידציה — קלט עוין", () => {
  it("JSON.parse עם __proto__ כמפתח בגוף → נדחה", () => {
    const body = JSON.parse('{"fieldValues":{"agree":true},"__proto__":{"x":1}}');
    expect(run(body).ok).toBe(false);
  });

  it("JSON.parse עם __proto__ ב-fieldValues → נדחה ולא מזהם prototype", () => {
    const body = JSON.parse(
      `{"fieldValues":{"agree":true,"__proto__":{"polluted":true}},"signatureClientData":"${VALID}"}`
    );
    expect(run(body).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("אובייקט עם prototype מותאם (class instance) כגוף → נדחה", () => {
    class Evil {
      fieldValues = { agree: true };
    }
    expect(run(new Evil()).ok).toBe(false);
  });

  it("אובייקט עם prototype null כגוף מתקבל", () => {
    const body = Object.assign(Object.create(null), good());
    expect(run(body).ok).toBe(true);
  });

  it("fieldValues עם prototype מותאם → נדחה", () => {
    const fv = Object.create({ agree: true });
    expect(run(good({ fieldValues: fv })).ok).toBe(false);
  });

  it.each([
    ["שורה חדשה בסוף", `${VALID}\n`],
    ["רווח באמצע", `${VALID.slice(0, 40)} ${VALID.slice(40)}`],
    ["padding באמצע", `data:image/png;base64,${PNG.slice(0, 8)}==${PNG.slice(8)}`],
    ["רק padding", "data:image/png;base64,===="],
    ["prefix בלבד", "data:image/png;base64,"],
    ["אותיות גדולות ב-MIME", VALID.replace("image/png", "IMAGE/PNG")],
    ["פרמטר charset", VALID.replace("image/png;", "image/png;charset=utf-8;")],
    ["תג script", "data:image/png;base64,<script>alert(1)</script>"],
    ["url-safe base64", `data:image/png;base64,${PNG.replace(/\+/g, "-").replace(/\//g, "_")}A`],
  ])("חתימה פגומה (%s) → נדחית", (_n, sig) => {
    const r = run(good({ signatureClientData: sig }));
    // url-safe יכול להיות זהה ל-PNG אם אין + או /; במקרה כזה מוסיפים A שמפר אורך
    expect(r.ok).toBe(false);
  });

  it.each([123, true, {}, [], ["a"]])("חתימה מטיפוס %j → נדחית", (sig) => {
    expect(run(good({ signatureClientData: sig })).ok).toBe(false);
  });

  it("חתימה בדיוק בגבול 700,000 עם PNG תקין → לא נדחית בגלל גודל", () => {
    // פורמט לא תקין אך באורך הגבול: השגיאה חייבת להיות פורמט ולא גודל
    const r = run(good({ signatureClientData: "data:image/png;base64," + "A".repeat(700_000 - 22) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(SUBMISSION_ERRORS.signatureInvalid);
  });

  it("חתימה ב-700,001 → שגיאת גודל", () => {
    const r = run(good({ signatureClientData: "A".repeat(700_001) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(SUBMISSION_ERRORS.signatureTooLarge);
  });

  it("הודעת שגיאה אינה מחזירה את הערכים שהוזנו", () => {
    const r = run(good({ fieldValues: { agree: true, hack: "SECRET-VALUE" } }));
    expect(JSON.stringify(r)).not.toContain("SECRET-VALUE");
  });

  it("ת\"ז אפוטרופוס עם ספרות ערביות-הודיות/יוניקוד → נדחית", () => {
    const r = run(good({ guardianName: "אמא", guardianIdNumber: "١٢٣٤٥٦٧٨٩" }), {
      birth: new Date(2015, 0, 1),
    });
    expect(r.ok).toBe(false);
  });

  it("ת\"ז אפוטרופוס של 16 ספרות → נדחית; 15 → מתקבלת", () => {
    const base = { birth: new Date(2015, 0, 1) };
    expect(run(good({ guardianName: "אמא", guardianIdNumber: "1".repeat(16) }), base).ok).toBe(false);
    expect(run(good({ guardianName: "אמא", guardianIdNumber: "1".repeat(15) }), base).ok).toBe(true);
  });

  it("אפוטרופוס מטיפוס מספר/אובייקט לקטין/ה → נדחה", () => {
    const base = { birth: new Date(2015, 0, 1) };
    expect(run(good({ guardianName: 5, guardianIdNumber: "123456789" }), base).ok).toBe(false);
    expect(run(good({ guardianName: "אמא", guardianIdNumber: 123456789 }), base).ok).toBe(false);
  });

  it("קטין/ה: ערך אפוטרופוס אינו נשמר מתוך body גולמי (trim וניקוי)", () => {
    const r = run(good({ guardianName: "  אמא  ", guardianIdNumber: " 123-45 6789 " }), {
      birth: new Date(2015, 0, 1),
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.guardianName).toBe("אמא");
      expect(r.data.guardianIdNumber).toBe("123456789");
    }
  });

  it("תאריך לידה עתידי → קטין/ה (נדרש אפוטרופוס)", () => {
    expect(run(good(), { birth: new Date(2030, 0, 1) }).ok).toBe(false);
  });

  it("מפתחות כפולים בתבנית (אותו id פעמיים) לא שוברים ולידציה", () => {
    const dup = [...FIELDS, { id: "agree", type: "checkbox", label: "שוב", required: true }];
    expect(run(good(), { fields: dup }).ok).toBe(true);
  });

  it("id שדה בתבנית '__proto__' אינו ניתן להגשה ואינו מזהם", () => {
    const f = [{ id: "__proto__", type: "text", label: "x", required: true }];
    const r = run({ fieldValues: JSON.parse('{"__proto__":"a"}') }, { fields: f });
    expect(r.ok).toBe(false);
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });

  it("חתימה בתבנית בלי שדה חתימה: מחרוזת ריקה ו-null מותרים, רווח בודד נדחה", () => {
    const f = [{ id: "agree", type: "checkbox", label: "k", required: true }];
    expect(run({ fieldValues: { agree: true }, signatureClientData: null }, { fields: f }).ok).toBe(true);
    expect(run({ fieldValues: { agree: true }, signatureClientData: " " }, { fields: f }).ok).toBe(false);
  });
});

describe("getClientIp — קלט עוין", () => {
  const h = (o: Record<string, string>) => ({
    get: (k: string) => o[k.toLowerCase()] ?? null,
  });

  it("x-forwarded-for שמתחיל בפסיק → null", () => {
    expect(getClientIp(h({ "x-forwarded-for": ", 1.2.3.4" }))).toBeNull();
  });
  it("IP עם פורט → null", () => {
    expect(getClientIp(h({ "x-forwarded-for": "1.2.3.4:8080" }))).toBeNull();
  });
  it("הזרקת תווי בקרה/שורה חדשה → null", () => {
    expect(getClientIp(h({ "x-forwarded-for": "1.2.3.4\r\nX: y" }))).toBeNull();
  });
  it("x-vercel-forwarded-for לא תקין אינו נופל ל-x-forwarded-for המזויף", () => {
    expect(
      getClientIp(h({ "x-vercel-forwarded-for": "garbage", "x-forwarded-for": "6.6.6.6" }))
    ).toBeNull();
  });
  it("IPv4 מוטמע ב-IPv6 מתקבל; שם מארח לא", () => {
    expect(getClientIp(h({ "x-real-ip": "::ffff:1.2.3.4" }))).toBe("::ffff:1.2.3.4");
    expect(getClientIp(h({ "x-real-ip": "evil.example.com" }))).toBeNull();
  });
});

describe("audit hash — קצה", () => {
  const base = {
    signedConsentId: "sc1",
    templateId: "t1",
    templateVersion: 1,
    templateFields: FIELDS,
    fieldValues: { agree: true },
    signatureClientData: VALID,
    signatureTherapistData: null,
    guardianName: null,
    guardianIdNumber: null,
    signedAt: new Date("2026-12-03T10:00:00.000Z"),
  };

  it("שינוי guardianIdNumber ו-signatureTherapistData משנה את ה-hash", () => {
    const h0 = computeAuditHash(base).hash;
    expect(computeAuditHash({ ...base, guardianIdNumber: "123" }).hash).not.toBe(h0);
    expect(computeAuditHash({ ...base, signatureTherapistData: "x" }).hash).not.toBe(h0);
  });

  it("null מול מחרוזת ריקה בשדות אפוטרופוס נותנים hash שונה (אין התנגשות)", () => {
    expect(computeAuditHash({ ...base, guardianName: "" }).hash).not.toBe(
      computeAuditHash(base).hash
    );
  });

  it("hash גרסה 1 אינו מתקבל כגרסה 2 וגרסה 2 אינה מאומתת כ-1", () => {
    const v1 = computeAuditHashV1({
      fieldValues: base.fieldValues,
      signatureClientData: base.signatureClientData,
      signedAt: base.signedAt,
    });
    expect(v1).not.toBe(computeAuditHash(base).hash);
    const row = { ...base, auditHash: v1 };
    const res = verifyAuditHash(row, { fields: FIELDS });
    expect(res).toEqual({ valid: true, version: 1 });
  });

  it("אימות נכשל כשהתבנית השתנתה (label) אחרי החתימה", () => {
    const row = { ...base, auditHash: computeAuditHash(base).hash };
    const changed = FIELDS.map((f) => (f.id === "agree" ? { ...f, label: "אחר" } : f));
    expect(verifyAuditHash(row, { fields: changed }).valid).toBe(false);
  });

  it("אימות מחזיר false (ולא זורק) ל-hash בפורמט זבל", () => {
    expect(verifyAuditHash({ ...base, auditHash: "zzz" }, { fields: FIELDS }).valid).toBe(false);
  });
});
