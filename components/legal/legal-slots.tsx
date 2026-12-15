/**
 * משימה 25.12 — מצייני מקום (`{{slot}}`) לרנדור מחרוזות משפטיות מהמילון דרך `renderRich`.
 *
 * ערכי העובדות (שם משפטי, מספר עוסק, כתובת, טלפון, תאריך, ביטול, עיר שיפוט, נוסח שמירה ונגישות פיזית)
 * נלקחים מ-`lib/legal/facts.ts` בלבד ואינם מתורגמים כאן. שמות/טקסטים של קישורים מועברים ע"י הקורא
 * (`extra`), כי הם חלק מהמילון של השפה הפעילה.
 *
 * שימוש: `renderLegalRich("... {{phone}} ... {{termsLink}}", { termsLink: <LegalInternalLink href="/terms">{t}</LegalInternalLink> })`
 */

import type { ReactNode } from "react";

import { renderRich } from "@/lib/i18n/format";
import {
  LEGAL_ACCESS_PHYSICAL_TEXT,
  LEGAL_ADDRESS,
  LEGAL_BUSINESS_ID,
  LEGAL_BUSINESS_NAME,
  LEGAL_CANCELLATION_FEE_ILS,
  LEGAL_CANCELLATION_FREE_HOURS,
  LEGAL_CONTACT_NAME,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_JURISDICTION_CITY,
  LEGAL_RETENTION_TEXT,
} from "@/lib/legal/facts";

import { LegalFact, LegalPhoneLink } from "./LegalPrimitives";

/** מצייני המקום של העובדות המשפטיות (שפה-בלתי-תלויים). */
export function legalFactSlots(): Record<string, ReactNode> {
  return {
    phone: <LegalPhoneLink />,
    businessName: <LegalFact>{LEGAL_BUSINESS_NAME}</LegalFact>,
    businessId: <LegalFact>{LEGAL_BUSINESS_ID}</LegalFact>,
    address: <LegalFact>{LEGAL_ADDRESS}</LegalFact>,
    contactName: <LegalFact>{LEGAL_CONTACT_NAME}</LegalFact>,
    effectiveDate: <LegalFact>{LEGAL_EFFECTIVE_DATE}</LegalFact>,
    retentionText: LEGAL_RETENTION_TEXT,
    physicalAccess: LEGAL_ACCESS_PHYSICAL_TEXT,
    jurisdictionCity: <LegalFact>{LEGAL_JURISDICTION_CITY}</LegalFact>,
    cancellationHours: <LegalFact>{String(LEGAL_CANCELLATION_FREE_HOURS)}</LegalFact>,
    cancellationFee: <LegalFact>{String(LEGAL_CANCELLATION_FEE_ILS)}</LegalFact>,
  };
}

/** `renderRich` עם מצייני העובדות; `extra` מוסיף/דורס (למשל קישורים מתורגמים). */
export function renderLegalRich(template: string, extra: Record<string, ReactNode> = {}): ReactNode {
  return renderRich(template, { ...legalFactSlots(), ...extra });
}
