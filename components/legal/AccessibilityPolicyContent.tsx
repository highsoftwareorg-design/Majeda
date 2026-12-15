"use client";

/**
 * משימה 25.14 — גוף הצהרת הנגישות (דו-לשוני), מוגש דרך `LegalPageShell`.
 *
 * דפוס זהה ל-`PrivacyPolicyContent` (משימה 25.13): עמוד השרת (`app/accessibility/page.tsx`) דק וסטטי;
 * הטקסט המתורגם נמצא כאן, וקוראים את השפה מהחנות דרך `useDictionary`. ב-prerender מוצגת הערבית.
 * עובדות משפטיות מוזרקות כמצייני מקום מ-`lib/legal/facts.ts` (דרך `legalFactSlots`) ולא נכתבות במילון.
 * יוצא מן הכלל: משפט "הסדרי הנגישות הפיזיים" בערבית — ראו `ACCESSIBILITY_PHYSICAL_ACCESS_AR`.
 */

import type { ReactNode } from "react";

import { ar as arDict } from "@/lib/i18n/ar";
import { ACCESSIBILITY_PHYSICAL_ACCESS_AR } from "@/lib/i18n/ar/legal-accessibility";
import { he as heDict } from "@/lib/i18n/he";
import { useDictionary, useLanguage } from "@/lib/i18n/use-language";
import type { AccessibilityDict, Dictionary, Lang, LegalSectionDict } from "@/lib/i18n/types";

import { LegalPageShell } from "./LegalPageShell";
import { LegalSection } from "./LegalPrimitives";
import { legalFactSlots, renderLegalRich } from "./legal-slots";

const DICTIONARIES: Record<Lang, Dictionary> = { ar: arDict, he: heDict };

/** סדר הסקשנים בעמוד (מזהה = מפתח ב-`sections` של המילון). */
const SECTION_IDS = ["standard", "adjustments", "limitations", "physical", "contact", "updated"] as const;

type SectionId = (typeof SECTION_IDS)[number];

export function AccessibilityPolicyContent() {
  const lang = useLanguage();
  const d = useDictionary(DICTIONARIES).accessibility;

  // מצייני מקום שאינם עובדות משפטיות: שם המותג וציון התקן WCAG 2.1 (ללא תרגום).
  // בערבית בלבד: משפט הנגישות הפיזית מהמילון (תרגום של `LEGAL_ACCESS_PHYSICAL_TEXT`), במקום הנוסח העברי.
  const extra: Record<string, ReactNode> = {
    brand: <bdi>MAJIDA Beauté Center</bdi>,
    wcag21: <bdi>WCAG 2.1</bdi>,
    ...(lang === "ar" ? { physicalAccess: ACCESSIBILITY_PHYSICAL_ACCESS_AR } : {}),
  };

  return (
    <LegalPageShell page="accessibility" title={d.title} intro={renderLegalRich(d.intro, extra)}>
      {SECTION_IDS.map((id) => renderSection(id, d.sections[id], extra, d.contactLabels))}
    </LegalPageShell>
  );
}

function renderSection(
  id: SectionId,
  section: LegalSectionDict,
  extra: Record<string, ReactNode>,
  labels: AccessibilityDict["contactLabels"],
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
      {id === "contact" ? <ContactDetails labels={labels} /> : null}
    </LegalSection>
  );
}

/** רשימת פרטי הרכזת/ת: שם, טלפון (`tel:`) וכתובת — העובדות מ-`facts.ts` דרך `legalFactSlots`. */
function ContactDetails({ labels }: { labels: AccessibilityDict["contactLabels"] }) {
  const facts = legalFactSlots();
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-hairline-light bg-porcelain p-5 sm:grid-cols-[auto_1fr]">
      <dt className="font-semibold">{labels.coordinator}</dt>
      <dd>{facts.contactName}</dd>
      <dt className="font-semibold">{labels.phone}</dt>
      <dd>{facts.phone}</dd>
      <dt className="font-semibold">{labels.address}</dt>
      <dd>{facts.address}</dd>
    </dl>
  );
}
