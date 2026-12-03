/**
 * בדיקות יחידה ל-lib/consent/validate-submission.ts ו-lib/consent/is-minor.ts (משימה 18.1).
 *
 * ללא DB. נתוני דמה בלבד (שמות וערכים סינתטיים). אין תוכן חתימה אמיתי.
 */

import { describe, it, expect } from "vitest";
import {
  validateSubmission,
  SUBMISSION_ERRORS,
  MAX_SIGNATURE_LENGTH,
  MAX_TEXT_FIELD_LENGTH,
  normalizeTemplateFields,
} from "@/lib/consent/validate-submission";
import { isMinor } from "@/lib/consent/is-minor";

// ---------------------------------------------------------------------------
// נתוני עזר (דמה)
// ---------------------------------------------------------------------------

const PNG_SIGNATURE_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const VALID_PNG = `data:image/png;base64,${Buffer.concat([
  Buffer.from(PNG_SIGNATURE_BYTES),
  Buffer.alloc(24),
]).toString("base64")}`;

const FIELDS = [
  { id: "name", type: "text", label: "שם", required: true },
  { id: "notes", type: "text", label: "הערות", required: false },
  { id: "agree", type: "checkbox", label: "קראתי והבנתי", required: true },
  { id: "sig", type: "signature", label: "חתימה", required: true },
];

const FIELDS_NO_SIGNATURE = FIELDS.filter((f) => f.type !== "signature");

const NOW = new Date(2026, 11, 3, 12, 0, 0); // 3 בדצמבר 2026
const ADULT_BIRTHDATE = new Date(1990, 4, 10);

/** בקשה תקינה מלאה לתבנית FIELDS */
function validBody(overrides: Record<string, unknown> = {}) {
  return {
    fieldValues: { name: "שרה לוי", agree: true },
    signatureClientData: VALID_PNG,
    ...overrides,
  };
}

function run(
  body: unknown,
  opts: {
    templateFields?: unknown;
    birthDate?: Date | null;
    now?: Date;
  } = {}
) {
  return validateSubmission({
    body,
    templateFields: "templateFields" in opts ? opts.templateFields : FIELDS,
    birthDate: opts.birthDate === undefined ? ADULT_BIRTHDATE : opts.birthDate,
    now: opts.now ?? NOW,
  });
}

function expectError(result: ReturnType<typeof run>, message: string) {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toBe(message);
}

// ---------------------------------------------------------------------------
// (1) בקשה תקינה
// ---------------------------------------------------------------------------

describe("validateSubmission — בקשה תקינה", () => {
  it("בקשה תקינה מלאה → ok והנתונים המנוקים", () => {
    const result = run(validBody());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual({
      fieldValues: { name: "שרה לוי", agree: true },
      signatureClientData: VALID_PNG,
      guardianName: null,
      guardianIdNumber: null,
    });
  });

  it("ערך טקסט עובר trim לפני השמירה", () => {
    const result = run(validBody({ fieldValues: { name: "  שרה  ", agree: true } }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.fieldValues.name).toBe("שרה");
  });

  it("הערכים שנשמרים מגיעים מ-data בלבד (שדות לא מוכרים לא מופיעים בתוצאה)", () => {
    const result = run(validBody({ fieldValues: { name: "שרה", agree: true } }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.data.fieldValues).sort()).toEqual(["agree", "name"]);
    }
  });
});

// ---------------------------------------------------------------------------
// (2) שדות חובה ולא חובה
// ---------------------------------------------------------------------------

describe("validateSubmission — שדות חובה", () => {
  it("checkbox חובה עם false → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "שרה", agree: false } })),
      SUBMISSION_ERRORS.requiredCheckbox
    );
  });

  it("checkbox חובה שחסר → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "שרה" } })),
      SUBMISSION_ERRORS.requiredCheckbox
    );
  });

  it("text חובה ריק → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "", agree: true } })),
      SUBMISSION_ERRORS.requiredText
    );
  });

  it("text חובה עם רווחים בלבד → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "   ", agree: true } })),
      SUBMISSION_ERRORS.requiredText
    );
  });

  it("text חובה שחסר → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { agree: true } })),
      SUBMISSION_ERRORS.requiredText
    );
  });

  it("boolean חובה שחסר → שגיאה", () => {
    const fields = [
      { id: "consent", type: "boolean", label: "האם מסכימה", required: true },
    ];
    expectError(
      run({ fieldValues: {}, signatureClientData: "" }, { templateFields: fields }),
      SUBMISSION_ERRORS.requiredBoolean
    );
  });

  it("boolean חובה עם false (כן/לא) → ok", () => {
    const fields = [
      { id: "consent", type: "boolean", label: "האם מסכימה", required: true },
    ];
    const result = run(
      { fieldValues: { consent: false }, signatureClientData: "" },
      { templateFields: fields }
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.fieldValues).toEqual({ consent: false });
  });

  it("שדה text לא חובה שחסר → ok", () => {
    const result = run(validBody({ fieldValues: { name: "שרה", agree: true } }));
    expect(result.ok).toBe(true);
  });

  it("שדה text לא חובה עם מחרוזת ריקה → ok ונשמר ''", () => {
    const result = run(validBody({ fieldValues: { name: "שרה", notes: "", agree: true } }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.fieldValues.notes).toBe("");
  });
});

// ---------------------------------------------------------------------------
// (3) חתימה לפי שדה החתימה בתבנית
// ---------------------------------------------------------------------------

describe("validateSubmission — חתימה לפי התבנית", () => {
  it("תבנית עם שדה חתימה ו-signatureClientData חסר → שגיאה", () => {
    const body = { fieldValues: { name: "שרה", agree: true } };
    expectError(run(body), SUBMISSION_ERRORS.signatureRequired);
  });

  it("תבנית עם שדה חתימה ו-signatureClientData ריק → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: "" })),
      SUBMISSION_ERRORS.signatureRequired
    );
  });

  it("תבנית בלי שדה חתימה ו-signatureClientData ריק → ok ונשמר null", () => {
    const result = run(
      { fieldValues: { name: "שרה", agree: true }, signatureClientData: "" },
      { templateFields: FIELDS_NO_SIGNATURE }
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.signatureClientData).toBeNull();
  });

  it("תבנית בלי שדה חתימה ו-signatureClientData חסר → ok ונשמר null", () => {
    const result = run(
      { fieldValues: { name: "שרה", agree: true } },
      { templateFields: FIELDS_NO_SIGNATURE }
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.signatureClientData).toBeNull();
  });

  it("תבנית בלי שדה חתימה ו-signatureClientData לא ריק → שגיאה (לא מקבלים חתימה)", () => {
    expectError(
      run(
        { fieldValues: { name: "שרה", agree: true }, signatureClientData: VALID_PNG },
        { templateFields: FIELDS_NO_SIGNATURE }
      ),
      SUBMISSION_ERRORS.invalidRequest
    );
  });
});

// ---------------------------------------------------------------------------
// (4) פורמט וגודל חתימה
// ---------------------------------------------------------------------------

describe("validateSubmission — פורמט חתימה", () => {
  it("PNG חוקי קטן → ok", () => {
    const result = run(validBody());
    expect(result.ok).toBe(true);
  });

  it("data:image/jpeg → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });

  it("data:image/svg+xml → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: "data:image/svg+xml;base64,PHN2Zy8+" })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });

  it("כתובת http → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: "http://example.com/sig.png" })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });

  it("base64 פגום (תווים לא חוקיים) → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: "data:image/png;base64,@@@@@@@@" })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });

  it("base64 באורך לא תקין (לא כפולה של 4) → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: "data:image/png;base64,iVBORw0KGgoAA" })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });

  it("תוכן שאינו PNG (בלי חתימת PNG) → שגיאה", () => {
    const notPng = `data:image/png;base64,${Buffer.from("this is plain text, not an image").toString("base64")}`;
    expectError(
      run(validBody({ signatureClientData: notPng })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });

  it("מחרוזת מעל 700,000 תווים → שגיאה (גודל)", () => {
    const tooLarge = `data:image/png;base64,${"A".repeat(MAX_SIGNATURE_LENGTH)}`;
    expect(tooLarge.length).toBeGreaterThan(MAX_SIGNATURE_LENGTH);
    expectError(
      run(validBody({ signatureClientData: tooLarge })),
      SUBMISSION_ERRORS.signatureTooLarge
    );
  });

  it("signatureClientData שאינו מחרוזת → שגיאה", () => {
    expectError(
      run(validBody({ signatureClientData: 12345 })),
      SUBMISSION_ERRORS.signatureInvalid
    );
  });
});

// ---------------------------------------------------------------------------
// (5) fieldValues
// ---------------------------------------------------------------------------

describe("validateSubmission — fieldValues", () => {
  it("fieldValues כמערך → שגיאה", () => {
    expectError(run(validBody({ fieldValues: ["שרה", true] })), SUBMISSION_ERRORS.invalidRequest);
  });

  it("fieldValues כמחרוזת → שגיאה", () => {
    expectError(run(validBody({ fieldValues: "שרה" })), SUBMISSION_ERRORS.invalidRequest);
  });

  it("fieldValues כ-null → שגיאה", () => {
    expectError(run(validBody({ fieldValues: null })), SUBMISSION_ERRORS.invalidRequest);
  });

  it("מפתח לא מוכר ב-fieldValues → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "שרה", agree: true, unknownField: "x" } })),
      SUBMISSION_ERRORS.invalidRequest
    );
  });

  it("מפתח __proto__ ב-fieldValues → שגיאה", () => {
    const body = JSON.parse(
      `{"fieldValues":{"name":"שרה","agree":true,"__proto__":"x"},"signatureClientData":"${VALID_PNG}"}`
    );
    expectError(run(body), SUBMISSION_ERRORS.invalidRequest);
  });

  it("מפתח constructor ב-fieldValues → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "שרה", agree: true, constructor: "x" } })),
      SUBMISSION_ERRORS.invalidRequest
    );
  });

  it("ערך מספר ל-text → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: 123, agree: true } })),
      SUBMISSION_ERRORS.invalidFieldValue
    );
  });

  it("ערך אובייקט ל-text → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: { a: 1 }, agree: true } })),
      SUBMISSION_ERRORS.invalidFieldValue
    );
  });

  it("ערך טקסט ארוך מ-1000 תווים → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "א".repeat(MAX_TEXT_FIELD_LENGTH + 1), agree: true } })),
      SUBMISSION_ERRORS.fieldValueTooLong
    );
  });

  it("ערך טקסט בדיוק 1000 תווים → ok", () => {
    const result = run(
      validBody({ fieldValues: { name: "א".repeat(MAX_TEXT_FIELD_LENGTH), agree: true } })
    );
    expect(result.ok).toBe(true);
  });

  it("ערך מחרוזת ל-checkbox → שגיאה (בוליאני בלבד)", () => {
    expectError(
      run(validBody({ fieldValues: { name: "שרה", agree: "true" } })),
      SUBMISSION_ERRORS.invalidFieldValue
    );
  });

  it("ערך בוליאני ל-text → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: true, agree: true } })),
      SUBMISSION_ERRORS.invalidFieldValue
    );
  });

  it("ניסיון לכתוב ערך לשדה החתימה דרך fieldValues → שגיאה", () => {
    expectError(
      run(validBody({ fieldValues: { name: "שרה", agree: true, sig: "x" } })),
      SUBMISSION_ERRORS.invalidRequest
    );
  });

  it("מספר מפתחות גדול ממספר שדות התבנית → שגיאה", () => {
    const tooMany: Record<string, unknown> = { name: "שרה", agree: true, notes: "a" };
    for (let i = 0; i < 10; i++) tooMany[`x${i}`] = "v";
    expectError(run(validBody({ fieldValues: tooMany })), SUBMISSION_ERRORS.invalidRequest);
  });
});

// ---------------------------------------------------------------------------
// (6) צורת הגוף
// ---------------------------------------------------------------------------

describe("validateSubmission — צורת הבקשה", () => {
  it("מפתח נוסף בגוף (foo) → שגיאה", () => {
    expectError(run(validBody({ foo: "bar" })), SUBMISSION_ERRORS.invalidRequest);
  });

  it("signatureTherapistData בגוף → שגיאה", () => {
    expectError(
      run(validBody({ signatureTherapistData: VALID_PNG })),
      SUBMISSION_ERRORS.invalidRequest
    );
  });

  it("הצהרה על גיל/isMinor בגוף → שגיאה (מפתח לא מוכר)", () => {
    expectError(run(validBody({ isMinor: false })), SUBMISSION_ERRORS.invalidRequest);
    expectError(run(validBody({ minor: true })), SUBMISSION_ERRORS.invalidRequest);
  });

  it("גוף כמערך → שגיאה", () => {
    expectError(run([validBody()]), SUBMISSION_ERRORS.invalidRequest);
  });

  it("גוף null → שגיאה", () => {
    expectError(run(null), SUBMISSION_ERRORS.invalidRequest);
  });

  it("גוף מחרוזת → שגיאה", () => {
    expectError(run("hello"), SUBMISSION_ERRORS.invalidRequest);
  });

  it("גוף בלי fieldValues → שגיאה", () => {
    expectError(
      run({ signatureClientData: VALID_PNG }),
      SUBMISSION_ERRORS.invalidRequest
    );
  });
});

// ---------------------------------------------------------------------------
// (7) קטין/ה ואפוטרופוס/ית
// ---------------------------------------------------------------------------

describe("validateSubmission — קטין/ה ואפוטרופוס/ית", () => {
  // 17 שנים ו-364 ימים (יום ההולדת ה-18 מחר)
  const MINOR_BIRTHDATE = new Date(2008, 11, 4);
  // יום ההולדת ה-18 היום
  const TURNS_18_TODAY = new Date(2008, 11, 3);

  it("קטין/ה בלי אפוטרופוס → שגיאה", () => {
    expectError(
      run(validBody(), { birthDate: MINOR_BIRTHDATE }),
      SUBMISSION_ERRORS.guardianRequired
    );
  });

  it("אפוטרופוס עם שם ריק/רווחים → שגיאה", () => {
    expectError(
      run(validBody({ guardianName: "   ", guardianIdNumber: "123456789" }), {
        birthDate: MINOR_BIRTHDATE,
      }),
      SUBMISSION_ERRORS.guardianRequired
    );
  });

  it("אפוטרופוס עם ת\"ז ריקה → שגיאה", () => {
    expectError(
      run(validBody({ guardianName: "יעל כהן", guardianIdNumber: "" }), {
        birthDate: MINOR_BIRTHDATE,
      }),
      SUBMISSION_ERRORS.guardianRequired
    );
  });

  it("שם אפוטרופוס בתו אחד → שגיאה", () => {
    expectError(
      run(validBody({ guardianName: "י", guardianIdNumber: "123456789" }), {
        birthDate: MINOR_BIRTHDATE,
      }),
      SUBMISSION_ERRORS.guardianNameInvalid
    );
  });

  it("שם אפוטרופוס מעל 100 תווים → שגיאה", () => {
    expectError(
      run(validBody({ guardianName: "א".repeat(101), guardianIdNumber: "123456789" }), {
        birthDate: MINOR_BIRTHDATE,
      }),
      SUBMISSION_ERRORS.guardianNameInvalid
    );
  });

  it("ת\"ז עם אותיות → שגיאה", () => {
    expectError(
      run(validBody({ guardianName: "יעל כהן", guardianIdNumber: "12345abc" }), {
        birthDate: MINOR_BIRTHDATE,
      }),
      SUBMISSION_ERRORS.guardianIdInvalid
    );
  });

  it("ת\"ז קצרה מ-5 ספרות → שגיאה", () => {
    expectError(
      run(validBody({ guardianName: "יעל כהן", guardianIdNumber: "1234" }), {
        birthDate: MINOR_BIRTHDATE,
      }),
      SUBMISSION_ERRORS.guardianIdInvalid
    );
  });

  it("אפוטרופוס תקין → ok והערכים נשמרים (שם עם trim, ת\"ז ללא רווחים/מקפים)", () => {
    const result = run(
      validBody({ guardianName: "  יעל כהן  ", guardianIdNumber: "12 345-678" }),
      { birthDate: MINOR_BIRTHDATE }
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.guardianName).toBe("יעל כהן");
      expect(result.data.guardianIdNumber).toBe("12345678");
    }
  });

  it("בגיר/ה ששלח/ה אפוטרופוס → ok והשדות נשמרים null", () => {
    const result = run(
      validBody({ guardianName: "יעל כהן", guardianIdNumber: "123456789" }),
      { birthDate: ADULT_BIRTHDATE }
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.guardianName).toBeNull();
      expect(result.data.guardianIdNumber).toBeNull();
    }
  });

  it("בגיר/ה ששלח/ה אפוטרופוס עם ערכים פגומים → ok (מתעלמים, לא נדחים)", () => {
    const result = run(
      validBody({ guardianName: 12, guardianIdNumber: {} }),
      { birthDate: ADULT_BIRTHDATE }
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.guardianName).toBeNull();
      expect(result.data.guardianIdNumber).toBeNull();
    }
  });

  it("יום ההולדת ה-18 היום → בגיר/ה (בלי אפוטרופוס → ok)", () => {
    expect(
      run(validBody(), { birthDate: TURNS_18_TODAY, now: NOW }).ok
    ).toBe(true);
  });

  it("ללא תאריך לידה → לא קטין/ה (ok בלי אפוטרופוס)", () => {
    expect(run(validBody(), { birthDate: null }).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// (8) תבנית פגומה
// ---------------------------------------------------------------------------

describe("validateSubmission — שדות תבנית פגומים", () => {
  it("template.fields שאינו מערך → נחשב ריק (בקשה ריקה תקינה)", () => {
    const result = run(
      { fieldValues: {}, signatureClientData: "" },
      { templateFields: { not: "an array" } }
    );
    expect(result.ok).toBe(true);
  });

  it("template.fields null → נחשב ריק", () => {
    expect(
      run({ fieldValues: {}, signatureClientData: "" }, { templateFields: null }).ok
    ).toBe(true);
  });

  it("שדה פגום (ללא id) מתעלמים ממנו, גם אם סומן חובה", () => {
    const fields = [
      { type: "text", label: "ללא מזהה", required: true },
      { id: "agree", type: "checkbox", label: "קראתי", required: true },
    ];
    const result = run(
      { fieldValues: { agree: true }, signatureClientData: "" },
      { templateFields: fields }
    );
    expect(result.ok).toBe(true);
  });

  it("שדה עם סוג לא מוכר מתעלמים ממנו", () => {
    const fields = [{ id: "x", type: "dropdown", label: "בחירה", required: true }];
    expect(
      run({ fieldValues: {}, signatureClientData: "" }, { templateFields: fields }).ok
    ).toBe(true);
  });

  it("normalizeTemplateFields מחזיר רק שדות תקינים", () => {
    const normalized = normalizeTemplateFields([
      { id: "a", type: "text", label: "א", required: true },
      { id: "", type: "text", label: "ריק" },
      null,
      "string",
      { id: "b", type: "signature", label: "ב" },
    ]);
    expect(normalized).toEqual([
      { id: "a", type: "text", label: "א", required: true },
      { id: "b", type: "signature", label: "ב", required: false },
    ]);
  });
});

// ---------------------------------------------------------------------------
// (9) isMinor — גבולות גיל
// ---------------------------------------------------------------------------

describe("isMinor", () => {
  it("17 שנים ו-364 ימים → קטין/ה", () => {
    expect(isMinor(new Date(2008, 11, 4), new Date(2026, 11, 3))).toBe(true);
  });

  it("יום ההולדת ה-18 היום → לא קטין/ה", () => {
    expect(isMinor(new Date(2008, 11, 3), new Date(2026, 11, 3))).toBe(false);
  });

  it("יום אחרי יום ההולדת ה-18 → לא קטין/ה", () => {
    expect(isMinor(new Date(2008, 11, 3), new Date(2026, 11, 4))).toBe(false);
  });

  it("ללא תאריך לידה (null/undefined) → לא קטין/ה", () => {
    expect(isMinor(null, NOW)).toBe(false);
    expect(isMinor(undefined, NOW)).toBe(false);
  });

  it("ברירת מחדל ל-now (ללא ארגומנט שני) — תאריך לידה של 1900 → לא קטין/ה", () => {
    expect(isMinor(new Date(1900, 0, 1))).toBe(false);
  });
});
