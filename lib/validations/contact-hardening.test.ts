import { describe, it, expect } from "vitest";
import {
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NOTE_MAX_LENGTH,
  CONTACT_TREATMENT_MAX_LENGTH,
  isHoneypotFilled,
  normalizeContactFormValues,
  validateContactForm,
  type ContactFormValues,
} from "./contact";

const base: ContactFormValues = {
  name: "דנה כהן",
  phone: "0501234567",
  treatmentId: "",
  note: "",
};

describe("normalizeContactFormValues (18.4)", () => {
  it("מחזיר null לקלט שאינו אובייקט פשוט", () => {
    expect(normalizeContactFormValues(null)).toBeNull();
    expect(normalizeContactFormValues(undefined)).toBeNull();
    expect(normalizeContactFormValues("x")).toBeNull();
    expect(normalizeContactFormValues([base])).toBeNull();
  });

  it("מחזיר null כששדה טקסט אינו מחרוזת", () => {
    expect(normalizeContactFormValues({ ...base, name: 42 })).toBeNull();
    expect(normalizeContactFormValues({ ...base, phone: null })).toBeNull();
    expect(normalizeContactFormValues({ ...base, note: { a: 1 } })).toBeNull();
    expect(normalizeContactFormValues({ ...base, treatmentId: ["x"] })).toBeNull();
  });

  it("marketingConsent שנשאר בקלט מתעלמים ממנו: לא נדחה ולא מופיע בפלט (§19)", () => {
    for (const leftover of [true, false, "true", 1, null, undefined]) {
      const result = normalizeContactFormValues({ ...base, marketingConsent: leftover });
      expect(result).not.toBeNull();
      expect(result).not.toHaveProperty("marketingConsent");
    }
  });

  it("חותך רווחים בקצוות של שם, טלפון, הערה וטיפול", () => {
    const result = normalizeContactFormValues({
      name: "  דנה כהן  ",
      phone: " 0501234567 ",
      treatmentId: "  טיפול פנים  ",
      note: "  הערה  ",
      marketingConsent: true, // שארית: מתעלמים
    });
    expect(result).toEqual({
      name: "דנה כהן",
      phone: "0501234567",
      treatmentId: "טיפול פנים",
      note: "הערה",
      website: "",
    });
  });

  it("לא חותך לאורך מקסימלי (החריגה נדחית בוולידציה, לא נחתכת בשקט)", () => {
    const longName = "א".repeat(CONTACT_NAME_MAX_LENGTH + 1);
    const result = normalizeContactFormValues({ ...base, name: longName });
    expect(result?.name).toHaveLength(CONTACT_NAME_MAX_LENGTH + 1);
  });

  it("שדה website חסר נשמר כמחרוזת ריקה; website שאינו מחרוזת נדחה", () => {
    expect(normalizeContactFormValues(base)?.website).toBe("");
    expect(normalizeContactFormValues({ ...base, website: 5 })).toBeNull();
  });
});

describe("isHoneypotFilled (18.4)", () => {
  it("מזהה שדה website שאינו ריק אחרי trim", () => {
    expect(isHoneypotFilled({ ...base, website: "http://spam.example" })).toBe(true);
  });

  it("שדה ריק, רווחים, חסר או קלט שאינו אובייקט — לא מסומן כבוט", () => {
    expect(isHoneypotFilled({ ...base, website: "" })).toBe(false);
    expect(isHoneypotFilled({ ...base, website: "   " })).toBe(false);
    expect(isHoneypotFilled(base)).toBe(false);
    expect(isHoneypotFilled(null)).toBe(false);
    expect(isHoneypotFilled("website")).toBe(false);
  });
});

describe("validateContactForm — מגבלות אורך (18.4)", () => {
  it("שם בדיוק במגבלה עובר; מעבר למגבלה נדחה", () => {
    const atLimit = "א".repeat(CONTACT_NAME_MAX_LENGTH);
    const overLimit = "א".repeat(CONTACT_NAME_MAX_LENGTH + 1);
    expect(validateContactForm({ ...base, name: atLimit })).toEqual({});
    expect(validateContactForm({ ...base, name: overLimit }).name).toBeDefined();
  });

  it("נבדק אחרי trim: רווחים סביב שם בתוך המגבלה לא נדחים", () => {
    const padded = `   ${"א".repeat(CONTACT_NAME_MAX_LENGTH)}   `;
    expect(validateContactForm({ ...base, name: padded })).toEqual({});
  });

  it("הערה בדיוק במגבלה עוברת; מעבר ל-500 נדחה", () => {
    expect(
      validateContactForm({ ...base, note: "ב".repeat(CONTACT_NOTE_MAX_LENGTH) })
    ).toEqual({});
    expect(
      validateContactForm({ ...base, note: "ב".repeat(CONTACT_NOTE_MAX_LENGTH + 1) }).note
    ).toBeDefined();
  });

  it("שם טיפול מעל 80 תווים נדחה", () => {
    expect(
      validateContactForm({
        ...base,
        treatmentId: "ט".repeat(CONTACT_TREATMENT_MAX_LENGTH + 1),
      }).treatmentId
    ).toBeDefined();
  });

  it("הודעות השגיאה לשדות החדשים בעברית", () => {
    const errors = validateContactForm({ ...base, note: "ב".repeat(501) });
    expect(errors.note).toMatch(/ארוכה מדי/);
  });
});
