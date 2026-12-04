import { describe, it, expect } from "vitest";
import { safeErrorLabel } from "@/lib/whatsapp/safe-error-label";

describe("safeErrorLabel — תווית אבחון בלי PII", () => {
  it("שגיאת תצורה מוכרת של Twilio SDK: שם + הודעה", () => {
    const label = safeErrorLabel(new Error("accountSid must start with AC"));
    expect(label).toContain("name=Error");
    expect(label).toContain("message=accountSid must start with AC");
  });

  it("שגיאת Twilio API: רק שם/קוד/סטטוס — לא ההודעה (עלולה לכלול מספר טלפון)", () => {
    const err = Object.assign(new Error("The 'To' number +972501234567 is not a valid phone number"), {
      name: "RestException",
      code: 21211,
      status: 400,
    });
    const label = safeErrorLabel(err);
    expect(label).toBe("name=RestException code=21211 status=400");
    expect(label).not.toContain("972501234567");
  });

  it("שגיאה כללית לא מוכרת: ההודעה לא נחשפת", () => {
    const label = safeErrorLabel(new Error("socket hang up for +972501234567"));
    expect(label).toBe("name=Error");
  });

  it("ערך שאינו אובייקט", () => {
    expect(safeErrorLabel("boom")).toBe("non-object error");
    expect(safeErrorLabel(null)).toBe("non-object error");
  });
});
