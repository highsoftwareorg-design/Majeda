/**
 * משימה 25.12 — עזרים משותפים לעמודים המשפטיים (ללא מחרוזות גלויות משלהם; הטקסט בא מהמילון/הקבועים).
 *
 * - `LegalSection` — סקשן עם כותרת h2 מקושרת (`aria-labelledby`).
 * - `LegalPhoneLink` — קישור `tel:` עם מספר התצוגה ב-`<bdi dir="ltr">`.
 * - `LegalFact` — ערך עובדה (שם, מספר, כתובת, תאריך) בתוך `<bdi>`, כדי שלא ישתנה כיוון/סדר בערבית.
 * - `LegalInternalLink` — קישור פנימי לעמוד משפטי אחר (הטקסט מועבר ע"י הקורא מהמילון).
 *
 * אין `"use client"`: הרכיבים אינם משתמשים ב-hooks ומתאימים גם לעמודי שרת וגם ל-`LegalPageShell`.
 */

import Link from "next/link";
import type { ReactNode } from "react";

import { LEGAL_CONTACT_PHONE_DISPLAY, LEGAL_CONTACT_PHONE_TEL } from "@/lib/legal/facts";

const LINK_CLASS =
  "underline decoration-gold-dark underline-offset-4 hover:text-gold-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark";

export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="font-heading text-h3 text-charcoal">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function LegalPhoneLink() {
  return (
    <a
      href={`tel:${LEGAL_CONTACT_PHONE_TEL}`}
      className={`inline-flex min-h-11 items-center ${LINK_CLASS}`}
    >
      <bdi dir="ltr">{LEGAL_CONTACT_PHONE_DISPLAY}</bdi>
    </a>
  );
}

export function LegalFact({ children }: { children: ReactNode }) {
  return <bdi>{children}</bdi>;
}

export function LegalInternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={`mx-1 ${LINK_CLASS}`}>
      {children}
    </Link>
  );
}
