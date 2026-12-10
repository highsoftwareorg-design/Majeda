"use client";

/**
 * דיאלוג אישור לשחזור ביטול של הודעה (משימה 21.14, דפוס 21.12).
 *
 * - שולח `POST /api/pending-messages/restore` עם `{ key }` בלבד.
 * - הצלחה (200, כולל already_restored) → `onRestored(row)` (ההורה מסיר את השורה ומרענן).
 * - 404/409 (אין ביטול תקף / פג תוקף / כבר נשלח) → `onStale(message)` (ההורה סוגר ומרענן).
 * - כשל אחר → הודעת שגיאה בתוך הדיאלוג, אפשר לנסות שוב.
 * - לחיצה כפולה נחסמת (ref + כפתור מושבת); סגירה אינה אפשרית בזמן קריאה.
 *
 * פרטיות (SRS §11): הדיאלוג מציג שם לקוחה וסוג בלבד; אין הדפסה ללוג.
 */

import { useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CanceledMessageRow } from "@/lib/pending-messages/canceled";

const DEFAULT_ERROR_MESSAGE = "שגיאה בשחזור ההודעה — נסי שוב";
const NETWORK_ERROR_MESSAGE = "שגיאת רשת — נסי שוב";

export interface RestorePendingDialogProps {
  row: CanceledMessageRow;
  onClose: () => void;
  onRestored: (row: CanceledMessageRow) => void;
  onStale: (message: string) => void;
}

export function RestorePendingDialog({
  row,
  onClose,
  onRestored,
  onStale,
}: RestorePendingDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const backRef = useRef<HTMLButtonElement>(null);

  async function handleConfirm(): Promise<void> {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/pending-messages/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: row.key }),
      });

      if (response.ok) {
        onRestored(row);
        return;
      }

      const data = (await response.json().catch(() => ({}))) as { error?: string };
      const message = data.error ?? DEFAULT_ERROR_MESSAGE;

      if (response.status === 409 || response.status === 404) {
        onStale(message);
        return;
      }
      setError(message);
    } catch {
      setError(NETWORK_ERROR_MESSAGE);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (next || submitting) return;
        onClose();
      }}
    >
      <DialogContent
        dir="rtl"
        onOpenAutoFocus={(event) => {
          // ברירת מחדל מוקדת לכפתור "חזרה" (כמו בדיאלוג הביטול).
          event.preventDefault();
          backRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>לשחזר את ההודעה?</DialogTitle>
          <DialogDescription asChild>
            <div className="flex flex-col gap-2">
              <p>
                {row.typeLabel} ל-{row.clientName} תחזור לרשימת ההודעות הממתינות ותישלח לפי המועד
                המתוכנן.
              </p>
              <p>אפשר לשחזר רק את ההודעה הזו; שאר ההודעות לתור לא ישתנו.</p>
            </div>
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <button
            ref={backRef}
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-11 rounded-lg border border-gold-antique/40 bg-porcelain px-4 text-sm font-medium text-charcoal transition-colors hover:bg-champagne focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-dark focus-visible:ring-offset-1 disabled:opacity-60"
          >
            חזרה
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting}
            aria-busy={submitting}
            className="min-h-11 rounded-lg bg-charcoal px-4 text-sm font-medium text-porcelain transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-dark focus-visible:ring-offset-1 disabled:opacity-60"
          >
            {submitting ? "משחזרת…" : "כן, שחזרי את השליחה"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
