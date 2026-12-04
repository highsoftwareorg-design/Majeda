import { describe, it, expect } from "vitest";
import {
  buildLeadTemplateValues,
  sanitizeLeadText,
  LEAD_NOTE_MESSAGE_MAX_LENGTH,
  LEAD_NAME_MESSAGE_MAX_LENGTH,
  LEAD_TREATMENT_MESSAGE_MAX_LENGTH,
  LEAD_VALUE_NOT_SPECIFIED,
  LEAD_LINK_REPLACEMENT,
} from "../lead-message-values";

// נתונים פיקטיביים בלבד.
const NOTE_MAX = LEAD_NOTE_MESSAGE_MAX_LENGTH;
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

describe("sanitizeLeadText: שורה אחת", () => {
  it.each([
    ["שורה חדשה", "שלום\nעולם"],
    ["CRLF", "שלום\r\nעולם"],
    ["טאב", "שלום\tעולם"],
    ["U+2028", `שלום${LS}עולם`],
    ["U+2029", `שלום${PS}עולם`],
  ])("%s הופך לרווח יחיד", (_label, input) => {
    expect(sanitizeLeadText(input, NOTE_MAX)).toBe("שלום עולם");
  });

  it("רצף מפרידים מכווץ לרווח אחד", () => {
    expect(sanitizeLeadText("א\r\n\r\n\t\tב", NOTE_MAX)).toBe("א ב");
  });

  it("אין 4+ רווחים רצופים", () => {
    const out = sanitizeLeadText("א          ב     ג", NOTE_MAX);
    expect(out).not.toMatch(/ {4,}/);
    expect(out).toBe("א ב ג");
  });

  it("מסיר תווי כיוון דו-כיווניים", () => {
    const bidi = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]
      .map((c) => String.fromCharCode(c))
      .join("");
    const out = sanitizeLeadText(`ד${bidi}נה`, NOTE_MAX);
    expect(out).toBe("דנה");
  });
});

describe("sanitizeLeadText: תחביר תבנית", () => {
  it("מסיר {{x}}", () => {
    const out = sanitizeLeadText("שלום {{1}} {{x}} עולם", NOTE_MAX);
    expect(out).not.toContain("{{");
    expect(out).not.toContain("}}");
  });

  it("מסיר סוגריים שנוצרים מהסרה (חזרתי)", () => {
    const out = sanitizeLeadText("{{{{}}}}x{}}{", NOTE_MAX);
    expect(out).not.toMatch(/\{\{|\}\}/);
  });
});

describe("sanitizeLeadText: קישורים ואימייל", () => {
  it("http:// מוחלף", () => {
    const out = sanitizeLeadText("ראי http://example.invalid/x כאן", NOTE_MAX);
    expect(out).toBe(`ראי ${LEAD_LINK_REPLACEMENT} כאן`);
  });

  it("https:// מוחלף", () => {
    expect(sanitizeLeadText("https://example.invalid", NOTE_MAX)).toBe(
      LEAD_LINK_REPLACEMENT
    );
  });

  it("www. מוחלף", () => {
    const out = sanitizeLeadText("בקרי ב-www.example.invalid היום", NOTE_MAX);
    expect(out).toContain(LEAD_LINK_REPLACEMENT);
    expect(out).not.toContain("www.");
  });

  it("אימייל מוחלף", () => {
    const out = sanitizeLeadText("כתבי ל-dana@example.invalid בבקשה", NOTE_MAX);
    expect(out).toContain(LEAD_LINK_REPLACEMENT);
    expect(out).not.toContain("@");
  });

  it("דומיין חשוף מוחלף", () => {
    const out = sanitizeLeadText("example.co.il/path", NOTE_MAX);
    expect(out).toBe(LEAD_LINK_REPLACEMENT);
  });
});

describe("sanitizeLeadText: אורך וערכים ריקים", () => {
  it("הערה ארוכה נחתכת ל-200 עם …", () => {
    const out = sanitizeLeadText("א".repeat(300), NOTE_MAX);
    expect(out.length).toBe(200);
    expect(out.endsWith("…")).toBe(true);
  });

  it("הערה באורך בדיוק 200 לא נחתכת", () => {
    const text = "א".repeat(200);
    expect(sanitizeLeadText(text, NOTE_MAX)).toBe(text);
  });

  it("החיתוך לא משאיר חצי surrogate", () => {
    const out = sanitizeLeadText("א".repeat(198) + "😀😀😀", NOTE_MAX);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it.each([null, undefined, "", "   ", "\n\t\r\n", `{{}}`])(
    "קלט ריק (%j) -> לא צוין",
    (input) => {
      expect(sanitizeLeadText(input as string | null | undefined, NOTE_MAX)).toBe(
        LEAD_VALUE_NOT_SPECIFIED
      );
    }
  );
});

describe("buildLeadTemplateValues", () => {
  it("קלט תקין (פיקטיבי)", () => {
    expect(
      buildLeadTemplateValues({
        name: "דנה לוי",
        phone: "050-0000000",
        treatmentId: "טיפול פנים",
        note: "מעוניינת בתור בשבוע הבא",
      })
    ).toEqual({
      leadName: "דנה לוי",
      leadPhone: "0500000000",
      leadTreatment: "טיפול פנים",
      leadNote: "מעוניינת בתור בשבוע הבא",
    });
  });

  it("טלפון בפורמט +972 מנורמל", () => {
    expect(
      buildLeadTemplateValues({ phone: "+972-50-000-0000" }).leadPhone
    ).toBe("0500000000");
  });

  it.each(["other", "OTHER", " other ", "", null, undefined])(
    "טיפול %j -> לא צוין",
    (t) => {
      expect(
        buildLeadTemplateValues({ treatmentId: t as string | null | undefined })
          .leadTreatment
      ).toBe(LEAD_VALUE_NOT_SPECIFIED);
    }
  );

  it("הערה ריקה -> לא צוין", () => {
    expect(buildLeadTemplateValues({ note: "  " }).leadNote).toBe(
      LEAD_VALUE_NOT_SPECIFIED
    );
  });

  it("קלט ריק לחלוטין: אין ערך ריק", () => {
    const v = buildLeadTemplateValues({});
    for (const value of Object.values(v)) {
      expect(value.trim()).not.toBe("");
    }
    expect(v.leadName).toBe(LEAD_VALUE_NOT_SPECIFIED);
    expect(v.leadPhone).toBe(LEAD_VALUE_NOT_SPECIFIED);
  });

  it("שם וטיפול ארוכים נחתכים ל-80", () => {
    const v = buildLeadTemplateValues({
      name: "ב".repeat(200),
      treatmentId: "ג".repeat(200),
    });
    expect(v.leadName.length).toBe(LEAD_NAME_MESSAGE_MAX_LENGTH);
    expect(v.leadTreatment.length).toBe(LEAD_TREATMENT_MESSAGE_MAX_LENGTH);
    expect(v.leadName.endsWith("…")).toBe(true);
  });

  it("טלפון לא תקין עובר חיטוי ונחתך ל-20", () => {
    const v = buildLeadTemplateValues({ phone: "12\n34 {{x}} " + "9".repeat(50) });
    expect(v.leadPhone).not.toMatch(/[\n{}]/);
    expect(v.leadPhone.length).toBeLessThanOrEqual(20);
  });

  it("קלט עוין בכל השדות: כל הערכים שורה אחת, נקיים", () => {
    const hostile = `א\r\nב\t{{1}} http://example.invalid dana@example.invalid ${LS}ג          ד`;
    const v = buildLeadTemplateValues({
      name: hostile,
      phone: hostile,
      treatmentId: hostile,
      note: hostile,
    });
    for (const value of Object.values(v)) {
      expect(value).not.toMatch(/[\r\n\t]/);
      expect(value).not.toContain(LS);
      expect(value).not.toMatch(/\{\{|\}\}/);
      expect(value).not.toMatch(/ {4,}/);
      expect(value).not.toMatch(/https?:|@/);
      expect(value.trim()).not.toBe("");
    }
  });
});
