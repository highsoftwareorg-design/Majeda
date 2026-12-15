/**
 * משימה 25.9 — בדיקות קודי ולידציה ותאימות הודעות עבריות. נתוני דמה בלבד.
 */
import { describe, it, expect } from "vitest";
import {
  validateContactForm,
  validateContactFormCodes,
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NOTE_MAX_LENGTH,
  CONTACT_TREATMENT_MAX_LENGTH,
  type ContactFormValues,
} from "./contact";
import { contactHe } from "@/lib/i18n/he/contact";

const valid: ContactFormValues = {
  name: "לקוחה בדיקה",
  phone: "0501110099",
  treatmentId: "",
  note: "",
};

describe("validateContactFormCodes", () => {
  it("קלט תקין: אובייקט ריק", () => {
    expect(validateContactFormCodes(valid)).toEqual({});
  });

  it("שם ריק / רווחים בלבד -> name_required", () => {
    expect(validateContactFormCodes({ ...valid, name: "" })).toEqual({ name: "name_required" });
    expect(validateContactFormCodes({ ...valid, name: "   " })).toEqual({ name: "name_required" });
  });

  it("שם: גבול 80 תקין, 81 -> name_too_long", () => {
    expect(validateContactFormCodes({ ...valid, name: "א".repeat(CONTACT_NAME_MAX_LENGTH) })).toEqual({});
    expect(validateContactFormCodes({ ...valid, name: "א".repeat(CONTACT_NAME_MAX_LENGTH + 1) })).toEqual({
      name: "name_too_long",
    });
  });

  it("טלפון ריק -> phone_required, לא תקין -> phone_invalid", () => {
    expect(validateContactFormCodes({ ...valid, phone: "  " })).toEqual({ phone: "phone_required" });
    expect(validateContactFormCodes({ ...valid, phone: "12345" })).toEqual({ phone: "phone_invalid" });
  });

  it("טלפון בפורמט בינלאומי תקין", () => {
    expect(validateContactFormCodes({ ...valid, phone: "+972 50-111-0099" })).toEqual({});
  });

  it("טיפול: גבול 80 תקין, 81 -> treatment_too_long", () => {
    expect(
      validateContactFormCodes({ ...valid, treatmentId: "x".repeat(CONTACT_TREATMENT_MAX_LENGTH) })
    ).toEqual({});
    expect(
      validateContactFormCodes({ ...valid, treatmentId: "x".repeat(CONTACT_TREATMENT_MAX_LENGTH + 1) })
    ).toEqual({ treatmentId: "treatment_too_long" });
  });

  it("הערה: גבול 500 תקין, 501 -> note_too_long", () => {
    expect(validateContactFormCodes({ ...valid, note: "ב".repeat(CONTACT_NOTE_MAX_LENGTH) })).toEqual({});
    expect(validateContactFormCodes({ ...valid, note: "ב".repeat(CONTACT_NOTE_MAX_LENGTH + 1) })).toEqual({
      note: "note_too_long",
    });
  });

  it("אורך נמדד אחרי trim", () => {
    expect(
      validateContactFormCodes({ ...valid, name: ` ${"א".repeat(CONTACT_NAME_MAX_LENGTH)} ` })
    ).toEqual({});
  });

  it("כמה שדות פסולים בו-זמנית", () => {
    expect(
      validateContactFormCodes({
        name: "",
        phone: "1",
        treatmentId: "x".repeat(81),
        note: "ב".repeat(501),
      })
    ).toEqual({
      name: "name_required",
      phone: "phone_invalid",
      treatmentId: "treatment_too_long",
      note: "note_too_long",
    });
  });

  it("website (honeypot) אינו משפיע על הקודים", () => {
    expect(validateContactFormCodes({ ...valid, website: "bot" })).toEqual({});
  });
});

describe("validateContactForm - הודעות עבריות ללא שינוי", () => {
  it("טקסט מילה במילה כמו לפני 25.9", () => {
    expect(validateContactForm({ ...valid, name: "" })).toEqual({ name: "נא להזין שם מלא" });
    expect(validateContactForm({ ...valid, phone: "" })).toEqual({ phone: "נא להזין מספר טלפון" });
    expect(validateContactForm({ ...valid, phone: "12345" })).toEqual({
      phone: "מספר טלפון לא תקין — נא להזין מספר ישראלי תקין (לדוגמה: 050-1234567)",
    });
  });

  it("{max} מעוצב במגבלות האמיתיות", () => {
    const e = validateContactForm({
      name: "א".repeat(81),
      phone: valid.phone,
      treatmentId: "x".repeat(81),
      note: "ב".repeat(501),
    });
    expect(e.name).toBe("השם ארוך מדי (עד 80 תווים)");
    expect(e.treatmentId).toBe("שם הטיפול ארוך מדי (עד 80 תווים)");
    expect(e.note).toBe("ההערה ארוכה מדי (עד 500 תווים)");
    for (const m of Object.values(e)) expect(m).not.toMatch(/\{max\}|\{/);
  });

  it("אותם מפתחות שדה כמו הקודים", () => {
    const input = { name: "", phone: "1", treatmentId: "x".repeat(81), note: "ב".repeat(501) };
    expect(Object.keys(validateContactForm(input)).sort()).toEqual(
      Object.keys(validateContactFormCodes(input)).sort()
    );
  });

  it("מילון עברי: מחרוזות כשל הפעולה", () => {
    expect(contactHe.errors.formValidation).toBe("נא לתקן את השדות המסומנים ולנסות שוב.");
    expect(contactHe.errors.rateLimited).toBe("נשלחו יותר מדי בקשות. נא לנסות שוב מאוחר יותר.");
    expect(contactHe.errors.sendFailed).toBe(
      "אירעה שגיאה בשליחת הפרטים. נא לפנות אלינו ישירות דרך WhatsApp."
    );
  });
});
