/**
 * משימה 25.2 — המילון הערבי המאגד (אוסף ה-namespaces).
 * כל namespace חדש מתווסף כאן ובמקביל ב-`he.ts`; tsc נכשל אם הם לא זהים במבנה.
 * משימה 25.6: נוסף `landing`. משימה 25.8: נוסף `treatmentMenu`. משימה 25.10: נוסף `contact`.
 * משימה 25.13: נוסף `privacy`.
 */

import type { Dictionary } from "./types";
import { commonAr } from "./ar/common";
import { contactAr } from "./ar/contact";
import { landingAr } from "./ar/landing";
import { accessibilityAr } from "./ar/legal-accessibility";
import { privacyAr } from "./ar/legal-privacy";
import { termsAr } from "./ar/legal-terms";
import { treatmentMenuAr } from "./ar/treatment-menu";
import { widgetAr } from "./ar/widget";

export const ar: Dictionary = {
  common: commonAr,
  landing: landingAr,
  treatmentMenu: treatmentMenuAr,
  contact: contactAr,
  privacy: privacyAr,
  accessibility: accessibilityAr,
  terms: termsAr,
  widget: widgetAr,
};
