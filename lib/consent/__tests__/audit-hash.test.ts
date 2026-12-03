/**
 * בדיקות יחידה ל-`lib/consent/audit-hash.ts` (משימה 18.2, ב'). ללא DB; נתוני דמה בלבד.
 *
 * בודק:
 * - גרסה 2 דטרמיניסטית, 64 תווים hex, ורגישה לכל מרכיב מהותי.
 * - סדר מפתחות ב-fieldValues לא משנה את ה-hash (JSON קנוני).
 * - רגרסיה: וקטור גרסה 1 קבוע (חושב מראש בנוסחה הישנה) מאומת כגרסה 1; שורה חדשה מאומתת כגרסה 2;
 *   שורה פגומה נכשלת.
 */

import { describe, it, expect } from "vitest";
import {
  computeAuditHash,
  computeAuditHashV1,
  verifyAuditHash,
  type AuditHashV2Input,
} from "@/lib/consent/audit-hash";

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

/**
 * וקטור גרסה 1 שחושב מראש: SHA-256 של
 * `{"fieldValues":{"name":"Sara","agree":true},"signatureClientData":"data:image/png;base64,AAAA","signedAt":"2026-12-03T10:00:00.000Z"}`
 * (זו בדיוק הנוסחה שהייתה ב-route לפני 18.2).
 */
const V1_FIXED_HASH = "fc3e93119122eb58b253c09fbf3bf22f12dba632c55bdd793d87f39ee5ddf474";

const TEMPLATE_FIELDS = [
  { id: "name", type: "text", label: "שם", required: true },
  { id: "agree", type: "checkbox", label: "קראתי והבנתי", required: true },
  { id: "sig", type: "signature", label: "חתימה", required: true },
];

const BASE_INPUT: AuditHashV2Input = {
  signedConsentId: "sc-1",
  templateId: "tpl-1",
  templateVersion: 2,
  templateFields: TEMPLATE_FIELDS,
  fieldValues: { name: "Sara", agree: true },
  signatureClientData: "data:image/png;base64,AAAA",
  signatureTherapistData: null,
  guardianName: null,
  guardianIdNumber: null,
  signedAt: new Date("2026-12-03T10:00:00.000Z"),
};

function hashOf(overrides: Partial<AuditHashV2Input>): string {
  return computeAuditHash({ ...BASE_INPUT, ...overrides }).hash;
}

describe("computeAuditHashV1 (נוסחה ישנה, לאימות בלבד)", () => {
  it("תואם לוקטור קבוע שחושב מראש בנוסחה הישנה", () => {
    const hash = computeAuditHashV1({
      fieldValues: { name: "Sara", agree: true },
      signatureClientData: "data:image/png;base64,AAAA",
      signedAt: new Date("2026-12-03T10:00:00.000Z"),
    });
    expect(hash).toBe(V1_FIXED_HASH);
  });
});

describe("computeAuditHash (גרסה 2)", () => {
  it("מחזיר גרסה 2 ו-hash של 64 תווים hex", () => {
    const result = computeAuditHash(BASE_INPUT);
    expect(result.version).toBe(2);
    expect(result.hash).toMatch(SHA256_HEX_REGEX);
  });

  it("דטרמיניסטי: אותו קלט → אותו hash", () => {
    expect(hashOf({})).toBe(hashOf({}));
  });

  it("סדר מפתחות שונה ב-fieldValues לא משנה את ה-hash", () => {
    const a = hashOf({ fieldValues: { name: "Sara", agree: true } });
    const b = hashOf({ fieldValues: { agree: true, name: "Sara" } });
    expect(a).toBe(b);
  });

  it("signedAt כמחרוזת ISO או כ-Date זהה → אותו hash", () => {
    const asDate = hashOf({ signedAt: new Date("2026-12-03T10:00:00.000Z") });
    const asString = hashOf({ signedAt: "2026-12-03T10:00:00.000Z" });
    expect(asDate).toBe(asString);
  });

  it("שינוי בכל מרכיב מהותי משנה את ה-hash", () => {
    const base = hashOf({});
    const changes: Array<[string, Partial<AuditHashV2Input>]> = [
      ["signedConsentId", { signedConsentId: "sc-2" }],
      ["templateId", { templateId: "tpl-2" }],
      ["templateVersion", { templateVersion: 3 }],
      ["הגדרת שדה (label)", {
        templateFields: [
          { id: "name", type: "text", label: "שם מלא", required: true },
          TEMPLATE_FIELDS[1],
          TEMPLATE_FIELDS[2],
        ],
      }],
      ["הגדרת שדה (required)", {
        templateFields: [
          { id: "name", type: "text", label: "שם", required: false },
          TEMPLATE_FIELDS[1],
          TEMPLATE_FIELDS[2],
        ],
      }],
      ["ערך שדה", { fieldValues: { name: "Dana", agree: true } }],
      ["חתימה", { signatureClientData: "data:image/png;base64,BBBB" }],
      ["guardianName", { guardianName: "Moshe Levi" }],
      ["guardianIdNumber", { guardianIdNumber: "123456789" }],
      ["signedAt", { signedAt: new Date("2026-12-03T10:00:01.000Z") }],
    ];
    for (const [label, change] of changes) {
      expect(hashOf(change), `שינוי ב-${label} חייב לשנות את ה-hash`).not.toBe(base);
    }
  });

  it("מאפיינים נוספים בהגדרת שדה (לא ב-id/type/label/required) אינם משנים את ה-hash", () => {
    const withExtra = TEMPLATE_FIELDS.map((f) => ({ ...f, placeholder: "x" }));
    expect(hashOf({ templateFields: withExtra })).toBe(hashOf({}));
  });

  it("שדות תבנית פגומים (ללא id) מתעלמים מהם, כמו בוולידציה", () => {
    const withBroken = [...TEMPLATE_FIELDS, { type: "text", label: "x", required: true }];
    expect(hashOf({ templateFields: withBroken })).toBe(hashOf({}));
  });
});

describe("verifyAuditHash", () => {
  function rowFrom(
    input: AuditHashV2Input,
    auditHash: string | null
  ): Parameters<typeof verifyAuditHash>[0] {
    const { templateFields: _ignored, ...rest } = input;
    return { ...rest, auditHash };
  }

  it("שורה חדשה (גרסה 2) מאומתת כגרסה 2", () => {
    const { hash } = computeAuditHash(BASE_INPUT);
    const result = verifyAuditHash(rowFrom(BASE_INPUT, hash), {
      fields: TEMPLATE_FIELDS,
    });
    expect(result).toEqual({ valid: true, version: 2 });
  });

  it("שורה ישנה (גרסה 1) נשארת ניתנת לאימות וזוהתה כגרסה 1", () => {
    const row = rowFrom(BASE_INPUT, V1_FIXED_HASH);
    // שדות גרסה 1 בלבד נדרשים לאימות; שאר השדות אינם משפיעים עליו
    const result = verifyAuditHash(
      {
        ...row,
        fieldValues: { name: "Sara", agree: true },
        signatureClientData: "data:image/png;base64,AAAA",
        signedAt: new Date("2026-12-03T10:00:00.000Z"),
      },
      { fields: TEMPLATE_FIELDS }
    );
    expect(result).toEqual({ valid: true, version: 1 });
  });

  it("שורה פגומה (hash שגוי) נכשלת", () => {
    const result = verifyAuditHash(rowFrom(BASE_INPUT, "0".repeat(64)), {
      fields: TEMPLATE_FIELDS,
    });
    expect(result).toEqual({ valid: false, version: null });
  });

  it("ערך שדה שהשתנה אחרי החתימה נכשל", () => {
    const { hash } = computeAuditHash(BASE_INPUT);
    const tampered = rowFrom(
      { ...BASE_INPUT, fieldValues: { name: "Dana", agree: true } },
      hash
    );
    expect(verifyAuditHash(tampered, { fields: TEMPLATE_FIELDS })).toEqual({
      valid: false,
      version: null,
    });
  });

  it("hash חסר (null) נכשל", () => {
    expect(
      verifyAuditHash(rowFrom(BASE_INPUT, null), { fields: TEMPLATE_FIELDS })
    ).toEqual({ valid: false, version: null });
  });
});
