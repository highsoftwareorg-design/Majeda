"use client";

/**
 * משימה 25.15 — גוף התקנון (דו-לשוני), מוגש דרך `LegalPageShell`.
 *
 * דפוס זהה ל-`AccessibilityPolicyContent` (משימה 25.14): עמוד השרת (`app/terms/page.tsx`) דק וסטטי;
 * הטקסט המתורגם נמצא כאן, וקוראים את השפה מהחנות דרך `useDictionary`. ב-prerender מוצגת הערבית.
 * עובדות משפטיות (שם עסק, עוסק, כתובת, ביטול, עיר שיפוט, תאריך תוקף, טלפון) מוזרקות מ-`lib/legal/facts.ts`
 * דרך `legalFactSlots` ולא נכתבות במילון. הקישורים (מדיניות הפרטיות, הצהרת הנגישות) והמותג מסופקים כאן.
 */

import type { ReactNode } from "react";

import { ar as arDict } from "@/lib/i18n/ar";
import { he as heDict } from "@/lib/i18n/he";
import { useDictionary } from "@/lib/i18n/use-language";
import type { Dictionary, Lang, LegalSectionDict, TermsDict } from "@/lib/i18n/types";

import { LegalPageShell } from "./LegalPageShell";
import { LegalInternalLink, LegalSection } from "./LegalPrimitives";
import { legalFactSlots, renderLegalRich } from "./legal-slots";

const DICTIONARIES: Record<Lang, Dictionary> = { ar: arDict, he: heDict };

/** סדר הסקשנים בעמוד (מזהה = מפתח ב-`sections` של המילון). */
const SECTION_IDS = [
  "general",
  "services",
  "appointments",
  "privacy",
  "ip",
  "liability",
  "accessibility",
  "law",
  "changes",
  "contact",
] as const;

type SectionId = (typeof SECTION_IDS)[number];

export function TermsContent() {
  const d = useDictionary(DICTIONARIES).terms;

  // מצייני מקום שאינם עובדות משפטיות: שם המותג וקישורים פנימיים (טקסט הקישור מהמילון של השפה הפעילה).
  const extra: Record<string, ReactNode> = {
    brand: <bdi>MAJIDA Beauté Center</bdi>,
    privacyLink: <LegalInternalLink href="/privacy">{d.privacyLinkLabel}</LegalInternalLink>,
    accessibilityLink: <LegalInternalLink href="/accessibility">{d.accessibilityLinkLabel}</LegalInternalLink>,
  };

  return (
    <LegalPageShell page="terms" title={d.title} intro={renderLegalRich(d.intro, extra)}>
      {SECTION_IDS.map((id) => renderSection(id, d, extra))}
    </LegalPageShell>
  );
}

function renderSection(id: SectionId, d: TermsDict, extra: Record<string, ReactNode>) {
  const section: LegalSectionDict = d.sections[id];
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
      {id === "contact" ? <ContactDetails labels={d.contactLabels} /> : null}
    </LegalSection>
  );
}

/** רשימת פרטי הקשר: איש הקשר, טלפון (`tel:`) וכתובת — העובדות מ-`facts.ts` דרך `legalFactSlots`. */
function ContactDetails({ labels }: { labels: TermsDict["contactLabels"] }) {
  const facts = legalFactSlots();
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-hairline-light bg-porcelain p-5 sm:grid-cols-[auto_1fr]">
      <dt className="font-semibold">{labels.contactPerson}</dt>
      <dd>{facts.contactName}</dd>
      <dt className="font-semibold">{labels.phone}</dt>
      <dd>{facts.phone}</dd>
      <dt className="font-semibold">{labels.address}</dt>
      <dd>{facts.address}</dd>
    </dl>
  );
}
