"use client";

import { useId, useState, type FormEvent } from "react";
import { ChevronDown, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  validateContactFormCodes,
  isContactFormValid,
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_NOTE_MAX_LENGTH,
  CONTACT_TREATMENT_MAX_LENGTH,
  type ContactFormErrorCodes,
  type ContactFormValues,
  type ContactValidationCode,
} from "@/lib/validations/contact";
import { submitContactForm } from "@/lib/actions/contact";
import type { ContactSubmitErrorCode } from "@/lib/actions/contact";
import { formatMessage } from "@/lib/i18n/format";
import { getLocalizedMenu } from "@/lib/i18n/treatment-menu";
import { useLanguage } from "@/lib/i18n/use-language";
import { contactAr } from "@/lib/i18n/ar/contact";
import { contactHe } from "@/lib/i18n/he/contact";
import type { ContactDict, Lang } from "@/lib/i18n/types";
import { CLINIC_WHATSAPP_URL } from "@/lib/whatsapp/template-definitions";

export type ContactFormTreatmentOption = {
  id: string;
  name: string;
};

type ContactFormSectionProps = {
  /**
   * לא בשימוש יותר — אפשרויות "טיפול מבוקש" נטענות מתפריט השירותים הסטטי
   * (`TREATMENT_MENU`) ולא מה-DB. הפרופ נשאר אופציונלי לתאימות לאחור בלבד.
   */
  treatments?: ContactFormTreatmentOption[];
};

/** שגיאת שליחה כפי שהתקבלה מהשרת (או חריג בצד הלקוח, ללא קוד/הודעה). */
type SubmitErrorState = {
  code?: ContactSubmitErrorCode;
  /** הודעת השרת (עברית). משמשת רק כגיבוי להחזרה בלי `code`, ורק בעברית. */
  message?: string;
};

const INITIAL_VALUES: ContactFormValues = {
  name: "",
  phone: "",
  treatmentId: "",
  note: "",
  website: "",
};

const CONTACT: Record<Lang, ContactDict> = {
  ar: contactAr,
  he: contactHe,
};

/*
 * משימה 2.15 — סגנון שדות משותף ("אטלייה נואר ושמפניה", 2.11).
 * ניגודיות (WCAG, חושבה ידנית; משטח הטופס ink-raised, מילוי השדה ink-elevated):
 * - ערך מוקלד champagne על ink-elevated 14.68:1; placeholder champagne-muted על ink-elevated 7.30:1.
 * - גבול השדה gold-antique מלא (2.17; היה /70 = 3.05:1 — על הסף): מול מילוי השדה ink-elevated 4.76:1,
 *   מול ink-raised 5.58:1 (WCAG 1.4.11 ≥3:1 עם מרווח). הפוקוס (gold-light) עדיין בולט מעליו: 10.83:1.
 * - פוקוס: גבול gold-light (מול ink-elevated 10.83:1, מול ink-raised 12.7:1) + טבעת gold-light/50 (3.98:1 מול ink-raised).
 * - שגיאה: גבול error-light (5.72:1 מול ink-elevated) + טבעת error-light/30.
 * גודל גופן text-(length:--type-body) = 17px גם ב-md (≥16px — אין זום אוטומטי ב-iOS);
 * נכתב כ-text-(length:…) כדי ש-cn יזהה אותו כגודל ולא כצבע (הערת 2.12).
 */
const FIELD_CLASS =
  "rounded-lg border-gold-antique bg-ink-elevated px-4 text-(length:--type-body) md:text-(length:--type-body) text-champagne placeholder:text-champagne-muted duration-(--duration-quick) ease-luxe focus-visible:border-gold-light focus-visible:ring-3 focus-visible:ring-gold-light/50 aria-invalid:border-error-light aria-invalid:ring-3 aria-invalid:ring-error-light/30";

// תוויות: 15px (סולם eyebrow) במשקל 500, gold-pale על ink-raised 15.46:1. ללא אותיות רישיות/מתיחה.
const LABEL_CLASS =
  "text-(length:--type-eyebrow) leading-(--type-eyebrow-leading) font-medium text-gold-pale";

// טקסט שגיאת שדה: 14px (caption), error-light על ink-raised 6.72:1.
const FIELD_ERROR_CLASS = "text-caption text-error-light";

/** הודעת ולידציה לשדה לפי קוד, בשפה הפעילה. */
function validationMessage(code: ContactValidationCode, copy: ContactDict): string {
  const e = copy.errors;
  switch (code) {
    case "name_required":
      return e.nameRequired;
    case "name_too_long":
      return formatMessage(e.nameTooLong, { max: CONTACT_NAME_MAX_LENGTH });
    case "phone_required":
      return e.phoneRequired;
    case "phone_invalid":
      return e.phoneInvalid;
    case "treatment_too_long":
      return formatMessage(e.treatmentTooLong, { max: CONTACT_TREATMENT_MAX_LENGTH });
    case "note_too_long":
      return formatMessage(e.noteTooLong, { max: CONTACT_NOTE_MAX_LENGTH });
  }
}

/**
 * הודעת כשל שליחה בשפה הפעילה. המיפוי לפי `code` מהשרת. בלי קוד (חריג בלקוח) — הודעה כללית.
 * הודעת השרת העברית מוצגת רק בעברית ורק כגיבוי לתשובה בלי קוד.
 */
function submitErrorMessage(error: SubmitErrorState, lang: Lang, copy: ContactDict): string {
  switch (error.code) {
    case "validation":
      return copy.errors.formValidation;
    case "rate_limited":
      return copy.errors.rateLimited;
    case "send_failed":
      return copy.errors.sendFailed;
    default:
      return lang === "he" && error.message ? error.message : copy.errors.genericError;
  }
}

/**
 * סקשן "טופס השארת פרטים" בדף הנחיתה (משימה 2.6+2.7).
 * ולידציה בצד לקוח כקו הגנה ראשון: שם וטלפון חובה, טלפון בפורמט ישראלי.
 * השליחה מתבצעת ל-Server Action (`submitContactForm`), שמעביר את הפנייה לבעלים
 * בהודעת WhatsApp בלבד; הטופס אינו שומר רשומה במערכת.
 * הולידציה חוזרת גם בצד השרת — אין לסמוך על ולידציית הדפדפן בלבד.
 * בכשל עם `fallback` מוצג קישור לפנייה ישירה ב-WhatsApp של המרפאה.
 *
 * משימה 25.10 — דו-לשוניות: כל הטקסטים מה-namespace `contact` (ערבית ברירת מחדל, עברית).
 * השגיאות נשמרות כקודים (לא מחרוזות) ומתורגמות בזמן הרינדור, כך שהחלפת שפה מעדכנת גם הודעה קיימת.
 * ערכי האפשרויות של "טיפול מבוקש" נשארים שמות הטיפולים העבריים המקוריים; `value="other"` ללא שינוי.
 *
 * משימה 2.15 — יישום כיוון העיצוב "אטלייה נואר ושמפניה" (2.11):
 * - רצועת ink בין "אודות" (ink-raised) ל"פרטי קשר" (ink + קו שיער עליון).
 * - דסקטופ (lg): קומפוזיציה א-סימטרית כמו ב"אודות" — כותרת ופתיח בצד ההתחלה (ימין ב-RTL),
 *   הטופס בצד הסיום. נייד: עמודה אחת, כותרת מיושרת ל-start כמו שאר הסקשנים.
 * - הטופס עצמו הוא "כרטיס תור" אחד שקט: משטח ink-raised, קו שיער, פינות radius-frame (4px) —
 *   שונה בכוונה מה-8px של השדות/הכפתור (היררכיית רדיוסים, 2.11), ללא צל/גרדיאנט.
 * - שם+טלפון זה לצד זה מ-sm (שדות קצרים), הערה והסכמה ברוחב מלא.
 * - כפתור השליחה: וריאנט `brand` + גודל `xl` (48px) ב-buttonVariants — אותה שפה כמו ה-CTA ב-Hero.
 * - הודעות הצלחה/שגיאה: קו logical בצד ההתחלה (border-s) + אייקון, טקסט success-light/error-light.
 * - מאפייני data-contact-form* הם עוגנים יציבים לאנימציה ב-2.16 (אין אנימציה כאן).
 */
export function ContactFormSection({ treatments }: ContactFormSectionProps) {
  const lang = useLanguage();
  const copy = CONTACT[lang];
  const menu = getLocalizedMenu(lang);

  const [values, setValues] = useState<ContactFormValues>(INITIAL_VALUES);
  const [errorCodes, setErrorCodes] = useState<ContactFormErrorCodes>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitErrorState | null>(null);
  const [submitFallback, setSubmitFallback] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameId = useId();
  const phoneId = useId();
  const treatmentId = useId();
  const noteId = useId();

  const fieldError = (field: keyof ContactFormErrorCodes): string | undefined => {
    const code = errorCodes[field];
    return code ? validationMessage(code, copy) : undefined;
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const codes = validateContactFormCodes(values);
    setErrorCodes(codes);

    if (!isContactFormValid(codes)) {
      setSubmitted(false);
      return;
    }

    setSubmitError(null);
    setSubmitFallback(false);
    setIsSubmitting(true);

    try {
      const result = await submitContactForm(values);

      if (!result.ok) {
        setSubmitted(false);
        setSubmitError({ code: result.code, message: result.message });
        setSubmitFallback(result.fallback === true);
        return;
      }

      setSubmitted(true);
      setValues(INITIAL_VALUES);
      setErrorCodes({});
    } catch {
      setSubmitted(false);
      setSubmitError({});
    } finally {
      setIsSubmitting(false);
    }
  }

  const submitErrorText = submitError ? submitErrorMessage(submitError, lang, copy) : null;

  return (
    <section
      id="contact-form"
      data-contact-form
      data-reveal-section
      data-band="dark"
      data-band-tone="ink"
      className="w-full bg-ink px-gutter py-section"
      aria-labelledby="contact-form-heading"
    >
      {/*
        יעד ה-CTA ב-Hero (href="#booking", 2.17). ה-section כבר נושא id="contact-form" (לא שונה),
        ולכן היעד הוא מכל התוכן: הכותרת והטופס מגיעים יחד לראש המסך, עם scroll-margin-block-start
        (32→56px, טוקן stack) כדי שלא יוצמדו לקצה העליון של ה-viewport.
      */}
      <div
        id="booking"
        className="mx-auto grid w-full max-w-landing scroll-mbs-stack grid-cols-1 gap-stack lg:grid-cols-[5fr_7fr] lg:items-start lg:gap-grid"
      >
        <div data-contact-form-copy className="flex min-w-0 flex-col items-start gap-6">
          <header data-section-heading data-reveal="heading" className="flex flex-col items-start gap-6">
            {/* gold-pale על ink 16.38:1 */}
            <h2
              id="contact-form-heading"
              className="measure-heading font-heading text-h2 font-medium text-gold-pale"
            >
              {copy.heading}
            </h2>
            <span aria-hidden="true" className="rule-gilded" />
          </header>
          {/* champagne-muted על ink 9.07:1 */}
          <p data-reveal="text" className="measure-prose text-lead text-champagne-muted">
            {copy.intro}
          </p>
        </div>

        <form
          dir="rtl"
          noValidate
          onSubmit={handleSubmit}
          data-contact-form-panel
          className="grid w-full min-w-0 grid-cols-1 gap-x-5 gap-y-6 rounded-frame border border-hairline-dark bg-ink-raised p-6 sm:grid-cols-2 sm:p-10"
        >
          <div data-contact-form-field className="flex min-w-0 flex-col gap-2.5">
            <Label htmlFor={nameId} className={LABEL_CLASS}>
              {copy.form.nameLabel} <span className="text-error-light">*</span>
            </Label>
            <Input
              id={nameId}
              name="name"
              type="text"
              autoComplete="name"
              value={values.name}
              maxLength={CONTACT_NAME_MAX_LENGTH}
              aria-required="true"
              aria-invalid={Boolean(errorCodes.name)}
              aria-describedby={errorCodes.name ? `${nameId}-error` : undefined}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, name: event.target.value }))
              }
              className={`h-12 ${FIELD_CLASS}`}
              placeholder={copy.form.namePlaceholder}
            />
            {errorCodes.name && (
              <p id={`${nameId}-error`} className={FIELD_ERROR_CLASS}>
                {fieldError("name")}
              </p>
            )}
          </div>

          <div data-contact-form-field className="flex min-w-0 flex-col gap-2.5">
            <Label htmlFor={phoneId} className={LABEL_CLASS}>
              {copy.form.phoneLabel} <span className="text-error-light">*</span>
            </Label>
            {/* המספר עצמו LTR (ספרות ומקפים), מיושר לקצה (ימין) כדי להתיישר עם שאר השדות ב-RTL */}
            <Input
              id={phoneId}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              value={values.phone}
              aria-required="true"
              aria-invalid={Boolean(errorCodes.phone)}
              aria-describedby={errorCodes.phone ? `${phoneId}-error` : undefined}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, phone: event.target.value }))
              }
              className={`h-12 text-end tabular-nums ${FIELD_CLASS}`}
              placeholder={copy.form.phonePlaceholder}
            />
            {errorCodes.phone && (
              <p id={`${phoneId}-error`} className={FIELD_ERROR_CLASS}>
                {fieldError("phone")}
              </p>
            )}
          </div>

          <div data-contact-form-field className="flex min-w-0 flex-col gap-2.5 sm:col-span-2">
            <Label htmlFor={treatmentId} className={LABEL_CLASS}>
              {copy.form.treatmentLabel}
            </Label>
            <div className="relative">
              <select
                id={treatmentId}
                name="treatmentId"
                value={values.treatmentId}
                onChange={(event) =>
                  setValues((prev) => ({
                    ...prev,
                    treatmentId: event.target.value,
                  }))
                }
                className={`h-12 w-full min-w-0 appearance-none border pe-11 outline-none transition-colors [&>optgroup]:bg-ink-elevated [&>optgroup]:font-semibold [&>optgroup]:text-gold [&_option]:bg-ink-elevated [&_option]:font-normal [&_option]:text-champagne ${FIELD_CLASS}`}
              >
                {/* האפשרויות נטענות מתפריט השירותים הסטטי (TREATMENT_MENU), מקובצות לפי קטגוריה.
                    הערך הוא שם הטיפול בעברית המקורית (לא מזהה DB, לא מתורגם); הוא נשלח לבעלים בהודעת WhatsApp.
                    כותרות הקטגוריות (optgroup) מתורגמות לפי השפה. */}
                <option value="">{copy.form.treatmentPlaceholder}</option>
                {menu.map((category) => (
                  <optgroup key={category.id} label={category.title}>
                    {category.items.map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="other">{copy.form.treatmentOther}</option>
              </select>
              {/* חץ זהב בצד הסיום (שמאל ב-RTL); gold על ink-elevated 7.25:1 */}
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 end-4 my-auto size-4 text-gold"
              />
            </div>
            {errorCodes.treatmentId && (
              <p id={`${treatmentId}-error`} className={FIELD_ERROR_CLASS}>
                {fieldError("treatmentId")}
              </p>
            )}
          </div>

          <div data-contact-form-field className="flex min-w-0 flex-col gap-2.5 sm:col-span-2">
            <Label htmlFor={noteId} className={LABEL_CLASS}>
              {copy.form.noteLabel}
            </Label>
            <Textarea
              id={noteId}
              name="note"
              value={values.note}
              maxLength={CONTACT_NOTE_MAX_LENGTH}
              aria-invalid={Boolean(errorCodes.note)}
              aria-describedby={errorCodes.note ? `${noteId}-error` : undefined}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, note: event.target.value }))
              }
              className={`min-h-28 py-3 leading-(--type-body-leading) ${FIELD_CLASS}`}
              placeholder={copy.form.notePlaceholder}
              rows={3}
            />
            {errorCodes.note && (
              <p id={`${noteId}-error`} className={FIELD_ERROR_CLASS}>
                {fieldError("note")}
              </p>
            )}
          </div>

          {submitted && (
            <p
              role="status"
              data-contact-form-status="success"
              className="flex items-start gap-3 rounded-lg border-s-2 border-success-light bg-success/10 px-4 py-3 text-body text-success-light sm:col-span-2"
            >
              {/* success-light על (success/10 מעל ink-raised) 9.84:1 */}
              <CircleCheck aria-hidden="true" className="mt-1 size-5 shrink-0" />
              <span>{copy.form.success}</span>
            </p>
          )}

          {submitErrorText !== null && (
            <p
              role="alert"
              data-contact-form-status="error"
              className="flex items-start gap-3 rounded-lg border-s-2 border-error-light bg-error/10 px-4 py-3 text-body text-error-light sm:col-span-2"
            >
              {/* error-light על (error/10 מעל ink-raised) 6.38:1 */}
              <CircleAlert aria-hidden="true" className="mt-1 size-5 shrink-0" />
              <span className="flex min-w-0 flex-col items-start gap-2">
                <span>{submitErrorText}</span>
                {submitFallback && (
                  <a
                    href={CLINIC_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-contact-form-fallback
                    className="inline-flex min-h-11 items-center font-medium text-gold-pale underline underline-offset-4 decoration-gold-antique hover:text-gold-light focus-visible:rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
                  >
                    {copy.form.whatsappFallback}
                  </a>
                )}
              </span>
            </p>
          )}

          {/*
            honeypot (18.4): שדה נסתר מהאדם — מוסתר חזותית (sr-only, לא display:none), מחוץ לזרימת
            הטאבים, ללא תווית ו-aria-hidden. בוט שממלא אותו מקבל מהשרת הצלחה מדומה בלי שמירה.
          */}
          <div className="sr-only">
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={values.website ?? ""}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, website: event.target.value }))
              }
            />
          </div>

          {/* TODO: שילוב reCAPTCHA לפני שליחה בפועל (דורש מפתח חיצוני — מחוץ לתחום משימה 2.6). */}
          <Button
            type="submit"
            variant="brand"
            size="xl"
            disabled={isSubmitting}
            data-contact-form-submit
            className="w-full sm:col-span-2 sm:w-auto sm:min-w-52 sm:justify-self-start"
          >
            {isSubmitting && (
              <LoaderCircle
                aria-hidden="true"
                data-icon="inline-start"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {isSubmitting ? copy.form.submitting : copy.form.submit}
          </Button>
        </form>
      </div>
    </section>
  );
}

export default ContactFormSection;
