/**
 * משימה 25.10 (tester) — דו-לשוניות של ContactFormSection. מוקים בלבד (ללא שליחה/DB).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";

import { ContactFormSection } from "@/components/landing/ContactFormSection";
import { submitContactForm } from "@/lib/actions/contact";
import { renderWithLang } from "@/lib/i18n/test-utils";
import { setLanguage } from "@/lib/i18n/language-store";
import { contactAr } from "@/lib/i18n/ar/contact";
import { contactHe } from "@/lib/i18n/he/contact";
import { formatMessage } from "@/lib/i18n/format";
import { getLocalizedMenu } from "@/lib/i18n/treatment-menu";
import { TREATMENT_MENU } from "@/lib/landing/treatment-menu";
import {
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NOTE_MAX_LENGTH,
} from "@/lib/validations/contact";

vi.mock("@/lib/actions/contact", () => ({ submitContactForm: vi.fn() }));

const submitMock = vi.mocked(submitContactForm);
const DICT = { ar: contactAr, he: contactHe } as const;
const LANGS = ["ar", "he"] as const;

beforeEach(() => {
  submitMock.mockReset();
  submitMock.mockResolvedValue({ ok: true });
});

async function fillValid(user: ReturnType<typeof userEvent.setup>, lang: "ar" | "he") {
  const d = DICT[lang];
  await user.type(screen.getByLabelText(new RegExp(d.form.nameLabel)), "דנה כהן");
  await user.type(screen.getByLabelText(new RegExp(d.form.phoneLabel)), "0501234567");
}

describe("25.10 — Arabic by default", () => {
  it("default store renders Arabic heading/labels/button", () => {
    render(<ContactFormSection />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(contactAr.heading);
    expect(screen.getByRole("button", { name: contactAr.form.submit })).toBeInTheDocument();
    expect(screen.getByLabelText(new RegExp(contactAr.form.nameLabel))).toBeInTheDocument();
  });
});

describe.each(LANGS)("25.10 — static copy in %s", (lang) => {
  const d = DICT[lang];

  it("heading, intro, labels, placeholders, button", () => {
    const { container } = renderWithLang(<ContactFormSection />, lang);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(d.heading);
    expect(screen.getByText(d.intro)).toBeInTheDocument();
    const name = screen.getByLabelText(new RegExp(d.form.nameLabel));
    const phone = screen.getByLabelText(new RegExp(d.form.phoneLabel));
    expect(name).toHaveAttribute("placeholder", d.form.namePlaceholder);
    expect(phone).toHaveAttribute("placeholder", d.form.phonePlaceholder);
    expect(screen.getByLabelText(d.form.noteLabel)).toHaveAttribute("placeholder", d.form.notePlaceholder);
    expect(screen.getByLabelText(d.form.treatmentLabel)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: d.form.submit })).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-required", "true");
    expect(phone).toHaveAttribute("aria-required", "true");
    expect(container.querySelector("section#contact-form")?.getAttribute("aria-labelledby")).toBe(
      "contact-form-heading",
    );
  });

  it("no foreign-script text leaks (other language's dict strings absent)", () => {
    const other = DICT[lang === "ar" ? "he" : "ar"];
    const { container } = renderWithLang(<ContactFormSection />, lang);
    expect(container.textContent).not.toContain(other.heading);
    expect(container.textContent).not.toContain(other.intro);
  });
});

describe("25.10 — dictionaries", () => {
  it("ar/he have identical keys and non-empty values; {max} in length messages", () => {
    const keys = (o: unknown, p = ""): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
        v && typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`],
      );
    expect(keys(contactAr).sort()).toEqual(keys(contactHe).sort());
    for (const d of [contactAr, contactHe]) {
      for (const m of [d.errors.nameTooLong, d.errors.treatmentTooLong, d.errors.noteTooLong]) {
        expect(m).toContain("{max}");
      }
      expect(JSON.stringify(d)).not.toMatch(/undefined|\[object/);
    }
    expect(JSON.stringify(contactAr)).not.toMatch(/[֐-׿]/);
    expect(JSON.stringify(contactHe)).not.toMatch(/[؀-ۿ]/);
  });
});

describe.each(LANGS)("25.10 — client validation in %s", (lang) => {
  const d = DICT[lang];

  it("empty submit: name/phone required, aria-invalid + aria-describedby, no server call", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    const name = screen.getByLabelText(new RegExp(d.form.nameLabel));
    const phone = screen.getByLabelText(new RegExp(d.form.phoneLabel));
    expect(screen.getByText(d.errors.nameRequired)).toBeInTheDocument();
    expect(screen.getByText(d.errors.phoneRequired)).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(phone).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(name.getAttribute("aria-describedby")!)).toHaveTextContent(
      d.errors.nameRequired,
    );
    expect(document.getElementById(phone.getAttribute("aria-describedby")!)).toHaveTextContent(
      d.errors.phoneRequired,
    );
    expect(submitMock).not.toHaveBeenCalled();
  });

  it("invalid phone message", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await user.type(screen.getByLabelText(new RegExp(d.form.nameLabel)), "דנה");
    await user.type(screen.getByLabelText(new RegExp(d.form.phoneLabel)), "123");
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    expect(screen.getByText(d.errors.phoneInvalid)).toBeInTheDocument();
    expect(submitMock).not.toHaveBeenCalled();
  });

  it("name too long: {max} substituted with 80, no raw placeholder", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    fireEvent.change(screen.getByLabelText(new RegExp(d.form.nameLabel)), {
      target: { value: "א".repeat(CONTACT_NAME_MAX_LENGTH + 1) },
    });
    await user.type(screen.getByLabelText(new RegExp(d.form.phoneLabel)), "0501234567");
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    const msg = formatMessage(d.errors.nameTooLong, { max: CONTACT_NAME_MAX_LENGTH });
    expect(screen.getByText(msg)).toBeInTheDocument();
    expect(msg).toContain("80");
    expect(msg).not.toContain("{max}");
    expect(submitMock).not.toHaveBeenCalled();
  });

  it("note too long: {max} substituted with 500", async () => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    fireEvent.change(screen.getByLabelText(d.form.noteLabel), {
      target: { value: "x".repeat(CONTACT_NOTE_MAX_LENGTH + 1) },
    });
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    const msg = formatMessage(d.errors.noteTooLong, { max: CONTACT_NOTE_MAX_LENGTH });
    expect(screen.getByText(msg)).toBeInTheDocument();
    expect(msg).toContain("500");
    expect(screen.getByLabelText(d.form.noteLabel)).toHaveAttribute("aria-invalid", "true");
    expect(submitMock).not.toHaveBeenCalled();
  });
});

describe.each(LANGS)("25.10 — server result codes in %s", (lang) => {
  const d = DICT[lang];

  it.each([
    ["validation", "formValidation"],
    ["rate_limited", "rateLimited"],
    ["send_failed", "sendFailed"],
  ] as const)("code %s maps to visitor-language message (ignoring server Hebrew text)", async (code, key) => {
    submitMock.mockResolvedValue({ ok: false, code, message: "הודעת שרת בעברית XYZ" });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(d.errors[key]);
    expect(alert).not.toHaveTextContent("XYZ");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("fallback:true shows WhatsApp link with localized label", async () => {
    submitMock.mockResolvedValue({ ok: false, code: "send_failed", message: "x", fallback: true });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("link", { name: d.form.whatsappFallback })).toHaveAttribute(
      "href",
      expect.stringMatching(/^https:\/\/wa\.me\//),
    );
  });

  it("thrown exception shows generic localized error", async () => {
    submitMock.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    await user.click(screen.getByRole("button", { name: d.form.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(d.errors.genericError);
  });
});

describe("25.10 — missing code fallback", () => {
  it("he: shows server message", async () => {
    submitMock.mockResolvedValue({ ok: false, message: "הודעת שרת ללא קוד" });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, "he");
    await fillValid(user, "he");
    await user.click(screen.getByRole("button", { name: contactHe.form.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent("הודעת שרת ללא קוד");
  });

  it("ar: shows generic Arabic, not Hebrew server message", async () => {
    submitMock.mockResolvedValue({ ok: false, message: "הודעת שרת ללא קוד" });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, "ar");
    await fillValid(user, "ar");
    await user.click(screen.getByRole("button", { name: contactAr.form.submit }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(contactAr.errors.genericError);
    expect(alert).not.toHaveTextContent("הודעת שרת");
  });

  it("he: no code and empty message falls back to generic Hebrew", async () => {
    submitMock.mockResolvedValue({ ok: false, message: "" });
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, "he");
    await fillValid(user, "he");
    await user.click(screen.getByRole("button", { name: contactHe.form.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(contactHe.errors.genericError);
  });
});

describe("25.10 — treatment options", () => {
  const originalNames = TREATMENT_MENU.flatMap((c) => c.items.map((i) => i.name));

  it.each(LANGS)("option values are original Hebrew names in %s; other/empty values unchanged", (lang) => {
    renderWithLang(<ContactFormSection />, lang);
    const select = screen.getByLabelText(DICT[lang].form.treatmentLabel) as HTMLSelectElement;
    const values = [...select.options].map((o) => o.value);
    expect(values[0]).toBe("");
    expect(values[values.length - 1]).toBe("other");
    expect(values.slice(1, -1)).toEqual(originalNames);
    expect(select.options[0].textContent).toBe(DICT[lang].form.treatmentPlaceholder);
    expect(select.options[select.options.length - 1].textContent).toBe(DICT[lang].form.treatmentOther);
  });

  it.each(LANGS)("optgroup labels follow %s menu titles", (lang) => {
    const { container } = renderWithLang(<ContactFormSection />, lang);
    const labels = [...container.querySelectorAll("optgroup")].map((g) => g.getAttribute("label"));
    expect(labels).toEqual(getLocalizedMenu(lang).map((c) => c.title));
  });

  it("optgroup labels differ between languages", () => {
    const ar = getLocalizedMenu("ar").map((c) => c.title);
    const he = getLocalizedMenu("he").map((c) => c.title);
    expect(ar).not.toEqual(he);
  });

  it.each(LANGS)("selected treatment is sent as original Hebrew name in %s", async (lang) => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    await user.selectOptions(screen.getByLabelText(DICT[lang].form.treatmentLabel), originalNames[0]);
    await user.click(screen.getByRole("button", { name: DICT[lang].form.submit }));
    await screen.findByRole("status");
    expect(submitMock.mock.calls[0][0].treatmentId).toBe(originalNames[0]);
  });
});

describe("25.10 — payload, honeypot, success", () => {
  it("payload identical in both languages (same inputs)", async () => {
    const payloads: unknown[] = [];
    for (const lang of LANGS) {
      submitMock.mockClear();
      const user = userEvent.setup();
      const { unmount } = renderWithLang(<ContactFormSection />, lang);
      await fillValid(user, lang);
      await user.selectOptions(screen.getByLabelText(DICT[lang].form.treatmentLabel), "other");
      await user.type(screen.getByLabelText(DICT[lang].form.noteLabel), "הערה");
      await user.click(screen.getByRole("button", { name: DICT[lang].form.submit }));
      await screen.findByRole("status");
      payloads.push(submitMock.mock.calls[0][0]);
      unmount();
    }
    expect(payloads[0]).toEqual(payloads[1]);
    expect(payloads[0]).toEqual({
      name: "דנה כהן",
      phone: "0501234567",
      treatmentId: "other",
      note: "הערה",
      website: "",
    });
  });

  it.each(LANGS)("honeypot untouched in %s: empty, no label, aria-hidden, tabindex -1", (lang) => {
    const { container } = renderWithLang(<ContactFormSection />, lang);
    const hp = container.querySelector('input[name="website"]') as HTMLInputElement;
    expect(hp.value).toBe("");
    expect(hp).toHaveAttribute("aria-hidden", "true");
    expect(hp).toHaveAttribute("tabindex", "-1");
    expect(hp).toHaveAttribute("autocomplete", "off");
    expect(hp.id).toBe("");
    expect(hp.closest(".sr-only")).not.toBeNull();
    expect(hp).not.toHaveAttribute("placeholder");
  });

  it.each(LANGS)("success message and form reset in %s", async (lang) => {
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    await user.click(screen.getByRole("button", { name: DICT[lang].form.submit }));
    expect(await screen.findByRole("status")).toHaveTextContent(DICT[lang].form.success);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText(new RegExp(DICT[lang].form.nameLabel))).toHaveValue("");
  });

  it.each(LANGS)("pending button label in %s", async (lang) => {
    let resolve!: (v: { ok: true }) => void;
    submitMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    renderWithLang(<ContactFormSection />, lang);
    await fillValid(user, lang);
    await user.click(screen.getByRole("button", { name: DICT[lang].form.submit }));
    const btn = await screen.findByRole("button", { name: DICT[lang].form.submitting });
    expect(btn).toBeDisabled();
    await act(async () => resolve({ ok: true }));
  });
});

describe("25.10 — live language toggle", () => {
  it("static copy, existing validation errors, and server error switch language", async () => {
    const user = userEvent.setup();
    render(<ContactFormSection />);
    await user.click(screen.getByRole("button", { name: contactAr.form.submit }));
    expect(screen.getByText(contactAr.errors.nameRequired)).toBeInTheDocument();

    act(() => setLanguage("he"));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(contactHe.heading);
    expect(screen.getByText(contactHe.errors.nameRequired)).toBeInTheDocument();
    expect(screen.queryByText(contactAr.errors.nameRequired)).toBeNull();
    expect(screen.getByRole("button", { name: contactHe.form.submit })).toBeInTheDocument();

    act(() => setLanguage("ar"));
    expect(screen.getByText(contactAr.errors.phoneRequired)).toBeInTheDocument();
  });

  it("an existing server error message re-translates on toggle", async () => {
    submitMock.mockResolvedValue({ ok: false, code: "rate_limited", message: "x" });
    const user = userEvent.setup();
    render(<ContactFormSection />);
    await fillValid(user, "ar");
    await user.click(screen.getByRole("button", { name: contactAr.form.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(contactAr.errors.rateLimited);
    act(() => setLanguage("he"));
    expect(screen.getByRole("alert")).toHaveTextContent(contactHe.errors.rateLimited);
  });

  it("typed values persist across toggle", async () => {
    const user = userEvent.setup();
    render(<ContactFormSection />);
    await user.type(screen.getByLabelText(new RegExp(contactAr.form.nameLabel)), "Dana");
    act(() => setLanguage("he"));
    expect(screen.getByLabelText(new RegExp(contactHe.form.nameLabel))).toHaveValue("Dana");
  });
});

describe("25.10 — axe", () => {
  it.each(LANGS)("no violations in %s (pristine)", async (lang) => {
    const { container } = renderWithLang(<ContactFormSection />, lang);
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each(LANGS)("no violations in %s (with errors + server alert)", async (lang) => {
    submitMock.mockResolvedValue({ ok: false, code: "send_failed", message: "x", fallback: true });
    const user = userEvent.setup();
    const { container } = renderWithLang(<ContactFormSection />, lang);
    await user.click(screen.getByRole("button", { name: DICT[lang].form.submit }));
    expect(await axe(container)).toHaveNoViolations();
    await fillValid(user, lang);
    await user.click(screen.getByRole("button", { name: DICT[lang].form.submit }));
    await screen.findByRole("alert");
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("25.10 — source hygiene", () => {
  it("component source has no hardcoded Hebrew in code", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(path.resolve(process.cwd(), "components/landing/ContactFormSection.tsx"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/[֐-׿]/);
  });
});
