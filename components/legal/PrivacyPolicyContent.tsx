"use client";

/**
 * משימה 25.13 — גוף מדיניות הפרטיות (דו-לשוני), מוגש דרך `LegalPageShell`.
 *
 * החלטת תרגום (תועדה ב-PLAN §25 Notes): עמוד השרת (`app/privacy/page.tsx`) נשאר סטטי ודק ולא קורא
 * עוגיות/כותרות; הטקסט המתורגם נמצא בקומפוננטת Client זו, שקוראת את השפה מהחנות דרך `useDictionary`.
 * ב-prerender (SSR) מוצגת הערבית (ברירת המחדל); בלקוח, לפי השפה הפעילה.
 * עובדות משפטיות מוזרקות כמצייני מקום מ-`lib/legal/facts.ts` (דרך `renderLegalRich`) ולא נכתבות במילון.
 */

import type { ReactNode } from "react";

import { ar as arDict } from "@/lib/i18n/ar";
import { he as heDict } from "@/lib/i18n/he";
import { useDictionary } from "@/lib/i18n/use-language";
import type { Dictionary, Lang, LegalSectionDict } from "@/lib/i18n/types";

import { LegalPageShell } from "./LegalPageShell";
import { LegalInternalLink, LegalSection } from "./LegalPrimitives";
import { renderLegalRich } from "./legal-slots";

const DICTIONARIES: Record<Lang, Dictionary> = { ar: arDict, he: heDict };

/** סדר הסקשנים בעמוד (מזהה = מפתח ב-`sections` של המילון). */
const SECTION_IDS = [
  "controller",
  "data",
  "purpose",
  "sharing",
  "security",
  "rights",
  "marketing",
  "cookies",
  "updates",
] as const;

export function PrivacyPolicyContent() {
  const d = useDictionary(DICTIONARIES).privacy;

  // מצייני מקום שאינם עובדות משפטיות: שם המותג, שם עוגיית השפה, וקישור התקנון (טקסט מהמילון).
  const extra: Record<string, ReactNode> = {
    brand: <bdi>MAJIDA Beauté Center</bdi>,
    langCookie: <bdi dir="ltr">majida_lang</bdi>,
    termsLink: <LegalInternalLink href="/terms">{d.termsLinkLabel}</LegalInternalLink>,
  };

  return (
    <LegalPageShell page="privacy" title={d.title} intro={renderLegalRich(d.intro, extra)}>
      {SECTION_IDS.map((id) => renderSection(id, d.sections[id], extra))}
    </LegalPageShell>
  );
}

function renderSection(
  id: (typeof SECTION_IDS)[number],
  section: LegalSectionDict,
  extra: Record<string, ReactNode>,
) {
  return (
    <LegalSection key={id} id={id} title={section.title}>
      {section.body !== undefined ? <p>{renderLegalRich(section.body, extra)}</p> : null}
      {section.items !== undefined ? (
        <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-gold-dark">
          {section.items.map((item) => (
            <li key={item}>{renderLegalRich(item, extra)}</li>
          ))}
        </ul>
      ) : null}
      {section.afterItems !== undefined ? <p>{renderLegalRich(section.afterItems, extra)}</p> : null}
    </LegalSection>
  );
}
