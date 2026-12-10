"use client";

/**
 * מעטפת מסך "הודעות ממתינות" (משימות 21.11 + 21.14, §21).
 *
 * - כותרת ותיאור, ובאנר אזהרה בולט כש-`mode === "mock"` (ההודעות אינן נשלחות בפועל — OQ-21.2).
 * - מתג לשוניות בין "ממתינות" (`PendingMessagesList`) ל"ביטולים" (`CanceledMessagesList`) — קריאה בלבד מהשרת.
 * - ברירת מחדל: ממתינות. הלשוניות הן כפתורים עם `aria-pressed`, יעד מגע ≥44px.
 *
 * RTL, עברית, מאפיינים לוגיים בלבד.
 */

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { PendingMessageRow } from "@/lib/pending-messages/constants";
import type { CanceledMessageRow } from "@/lib/pending-messages/canceled";
import { PendingMessagesList } from "@/components/pending-messages/PendingMessagesList";
import { CanceledMessagesList } from "@/components/pending-messages/CanceledMessagesList";

export interface PendingMessagesViewProps {
  mode: "mock" | "real";
  pending: {
    rows: PendingMessageRow[];
    truncated: boolean;
    loadError: boolean;
  };
  canceled: {
    rows: CanceledMessageRow[];
    truncated: boolean;
    loadError: boolean;
  };
}

type Tab = "pending" | "canceled";

const TAB_BASE_CLASS =
  "min-h-11 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-dark focus-visible:ring-offset-1";

export function PendingMessagesView({ mode, pending, canceled }: PendingMessagesViewProps) {
  const [tab, setTab] = useState<Tab>("pending");

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      {mode === "mock" ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border-2 border-warning bg-warning/10 p-4 text-charcoal"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-warning" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">מצב בדיקה (mock): ההודעות אינן נשלחות בפועל</p>
            <p className="text-sm text-taupe">
              הרשימה מוצגת לבדיקה בלבד. אין לראות בה אישור לשליחה.
            </p>
          </div>
        </div>
      ) : null}

      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl text-charcoal">הודעות ממתינות</h1>
        <p className="text-taupe">
          תזכורות, אישורי תור, מעקבים וקמפיינים שטרם נשלחו, לפי מועד השליחה המתוכנן.
        </p>
      </header>

      <div role="group" aria-label="סינון לפי תצוגה" className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={tab === "pending"}
          onClick={() => setTab("pending")}
          className={`${TAB_BASE_CLASS} ${
            tab === "pending"
              ? "bg-charcoal text-porcelain"
              : "border border-gold-antique/40 bg-porcelain text-charcoal hover:bg-champagne"
          }`}
        >
          ממתינות
        </button>
        <button
          type="button"
          aria-pressed={tab === "canceled"}
          onClick={() => setTab("canceled")}
          className={`${TAB_BASE_CLASS} ${
            tab === "canceled"
              ? "bg-charcoal text-porcelain"
              : "border border-gold-antique/40 bg-porcelain text-charcoal hover:bg-champagne"
          }`}
        >
          ביטולים
        </button>
      </div>

      {tab === "pending" ? (
        <PendingMessagesList
          initialRows={pending.rows}
          truncated={pending.truncated}
          loadError={pending.loadError}
        />
      ) : (
        <CanceledMessagesList
          initialRows={canceled.rows}
          truncated={canceled.truncated}
          loadError={canceled.loadError}
        />
      )}
    </div>
  );
}
