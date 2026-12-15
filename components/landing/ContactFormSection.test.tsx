import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContactFormSection } from "./ContactFormSection";
import { submitContactForm } from "@/lib/actions/contact";
import { CLINIC_WHATSAPP_URL } from "@/lib/whatsapp/template-definitions";
import { renderWithLang } from "@/lib/i18n/test-utils";

vi.mock("@/lib/actions/contact", () => ({
  submitContactForm: vi.fn(),
}));

const treatments = [{ id: "t1", name: "טיפול פנים" }];

describe("ContactFormSection", () => {
  const submitContactFormMock = vi.mocked(submitContactForm);

  beforeEach(() => {
    submitContactFormMock.mockReset();
    submitContactFormMock.mockResolvedValue({ ok: true });
  });

  it("אין תיבת הסכמה (checkbox) בטופס — לא נשארו שרידים של הסכמה לשיווק", () => {
    const { container } = renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(container.querySelector('[name="marketingConsent"]')).toBeNull();
    expect(container.textContent).not.toMatch(/הסכמ|דיוור|שיווק/);
  });

  it("המטען שנשלח לשרת אינו כולל marketingConsent", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));
    await screen.findByRole("status");

    expect(submitContactFormMock).toHaveBeenCalledTimes(1);
    const payload = submitContactFormMock.mock.calls[0][0];
    expect(payload).not.toHaveProperty("marketingConsent");
    expect(Object.keys(payload).sort()).toEqual(
      ["name", "note", "phone", "treatmentId", "website"].sort()
    );
  });

  it("ok:false עם fallback:true — הודעת השרת ב-role=alert וקישור WhatsApp תקין", async () => {
    submitContactFormMock.mockResolvedValue({
      ok: false,
      message: "לא הצלחנו לשלוח את הפנייה כרגע.",
      fallback: true,
    });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("לא הצלחנו לשלוח את הפנייה כרגע.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    const link = within(alert).getByRole("link", {
      name: "לפנייה ישירה ב-WhatsApp",
    });
    expect(CLINIC_WHATSAPP_URL).toMatch(/^https:\/\/wa\.me\/\d{8,15}$/);
    expect(link).toHaveAttribute("href", CLINIC_WHATSAPP_URL);
    expect(link).toHaveAttribute("target", "_blank");
    const rel = (link.getAttribute("rel") ?? "").split(/\s+/);
    expect(rel).toContain("noopener");
    expect(rel).toContain("noreferrer");
  });

  it("ok:false בלי fallback — הודעה בלבד, ללא קישור WhatsApp", async () => {
    submitContactFormMock.mockResolvedValue({ ok: false, message: "יותר מדי ניסיונות." });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("יותר מדי ניסיונות.");
    expect(screen.queryByRole("link", { name: "לפנייה ישירה ב-WhatsApp" })).not.toBeInTheDocument();
  });

  it("הצלחה אחרי כשל מנקה את הודעת השגיאה וקישור ה-fallback", async () => {
    submitContactFormMock
      .mockResolvedValueOnce({ ok: false, message: "כשל זמני.", fallback: true })
      .mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));
    expect(await screen.findByRole("status")).toHaveTextContent("הפרטים נשלחו בהצלחה");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "לפנייה ישירה ב-WhatsApp" })).not.toBeInTheDocument();
  });

  it("RTL: הטופס dir=rtl, הטלפון ltr מיושר ל-end, ואזור הקישור נגיש למגע (min-h-11)", async () => {
    submitContactFormMock.mockResolvedValue({ ok: false, message: "כשל.", fallback: true });
    const user = userEvent.setup();
    const { container } = renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    expect(container.querySelector("form")).toHaveAttribute("dir", "rtl");
    const phone = screen.getByLabelText(/טלפון/);
    expect(phone).toHaveAttribute("dir", "ltr");
    expect(phone.className).toContain("text-end");
    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(phone, "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));
    const link = await screen.findByRole("link", { name: "לפנייה ישירה ב-WhatsApp" });
    expect(link.className).toContain("min-h-11");
    expect(link.className).not.toMatch(/(^|\s)(ml|mr|pl|pr)-/);
  });

  it("שליחה עם טלפון לא תקין מציגה שגיאת ולידציה וחוסמת שליחה", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");

    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "12345");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));

    expect(
      await screen.findByText(/מספר טלפון לא תקין/)
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(submitContactFormMock).not.toHaveBeenCalled();
  });

  it("טופס תקין עם שם וטלפון תקינים עובר ולידציה ומציג הודעת הצלחה", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");

    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "הפרטים נשלחו בהצלחה"
    );
    expect(submitContactFormMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: "דנה כהן", phone: "0501234567" })
    );
  });

  it("כאשר השרת מחזיר שגיאה, מוצגת הודעת שגיאה בעברית ולא הודעת הצלחה", async () => {
    submitContactFormMock.mockResolvedValue({
      ok: false,
      message: "אירעה שגיאה בשליחת הפרטים. נא לנסות שוב מאוחר יותר.",
    });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");

    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "אירעה שגיאה בשליחת הפרטים"
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("שדה honeypot נסתר: לא נגיש, מחוץ לזרימת הטאבים, ללא תווית, וריק כברירת מחדל", () => {
    const { container } = renderWithLang(<ContactFormSection treatments={treatments} />, "he");
    const honeypot = container.querySelector('input[name="website"]');

    expect(honeypot).not.toBeNull();
    expect(honeypot).toHaveAttribute("tabindex", "-1");
    expect(honeypot).toHaveAttribute("aria-hidden", "true");
    expect(honeypot).toHaveAttribute("autocomplete", "off");
    expect(honeypot).toHaveValue("");
    expect(honeypot?.closest(".sr-only")).not.toBeNull();
  });

  it("נשלח לשרת עם השדה website ריק כברירת מחדל", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection treatments={treatments} />, "he");

    await user.type(screen.getByLabelText(/שם מלא/), "דנה כהן");
    await user.type(screen.getByLabelText(/טלפון/), "0501234567");
    await user.click(screen.getByRole("button", { name: "שליחת פרטים" }));

    await screen.findByRole("status");
    expect(submitContactFormMock).toHaveBeenCalledWith(
      expect.objectContaining({ website: "" })
    );
  });
});
