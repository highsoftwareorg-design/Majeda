/**
 * משימה 25.2 — המילון העברי המאגד (אוסף ה-namespaces).
 * כל namespace חדש מתווסף כאן ובמקביל ב-`ar.ts`; tsc נכשל אם הם לא זהים במבנה.
 * משימה 25.6: נוסף `landing`. משימה 25.8: נוסף `treatmentMenu`. משימה 25.10: נוסף `contact`.
 * משימה 25.13: נוסף `privacy`.
 */

import type { Dictionary } from "./types";
import { commonHe } from "./he/common";
import { contactHe } from "./he/contact";
import { landingHe } from "./he/landing";
import { accessibilityHe } from "./he/legal-accessibility";
import { privacyHe } from "./he/legal-privacy";
import { termsHe } from "./he/legal-terms";
import { treatmentMenuHe } from "./he/treatment-menu";
import { widgetHe } from "./he/widget";

export const he: Dictionary = {
  common: commonHe,
  landing: landingHe,
  treatmentMenu: treatmentMenuHe,
  contact: contactHe,
  privacy: privacyHe,
  accessibility: accessibilityHe,
  terms: termsHe,
  widget: widgetHe,
};
