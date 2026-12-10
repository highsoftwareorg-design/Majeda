"use client";

/**
 * דיאלוג אישור לביטול הודעה ממתינה בודדת (משימה 21.12, §21).
 *
 * - שולח `POST /api/pending-messages/cancel` עם `{ key }` בלבד.
 * - הצלחה → `onCanceled(row)` (ההורה מסיר את השורה ומרענן).
 * - 404/409 (ההודעה כבר נשלחה/לא נמצאה) → `onStale(message)` (ההורה סוגר ומרענן את הרשימה).
 * - כשל אחר → הודעת שגיאה בתוך הדיאלוג, אפשר לנסות שוב.
 * - לחיצה כפולה נחסמת (ref + כפתור מושבת); סגירה אינה אפשרית בזמן קריאה.
 *
 * פרטיות (SRS §11): הדיאלוג מציג שם לקוחה וסוג בלבד; השגיאות מגיעות מהשרת (ללא טלפון/גוף הודעה)
 * ואין הדפסה ללוג.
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
import type { PendingMessageRow } from "@/lib/pending-messages/constants";

const DEFAULT_ERROR_MESSAGE = "שגיאה בביטול ההודעה — נסי שוב";
const NETWORK_ERROR_MESSAGE = "שגיאת רשת — נסי שוב";

export interface CancelPendingDialogProps {
  row: PendingMessageRow;
  /** מועד השליחה המתוכנן מעוצב (dd/MM HH:mm, שעון ישראל). */
  plannedLabel: string;
  /** true כשלהודעת המעקב יש כלל `both` — גם משימת ההתקשרות לא תיווצר. */
  createsAdminTask?: boolean;
  onClose: () => void;
  onCanceled: (row: PendingMessageRow) => void;
  onStale: (message: string) => void;
}

export function CancelPendingDialog({
  row,
  plannedLabel,
  createsAdminTask = false,
  onClose,
  onCanceled,
  onStale,
}: CancelPendingDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const backRef = useRef<HTMLButtonElement>(null);

  const isCampaign = row.kind === "campaign";

  async function handleConfirm(): Promise<void> {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/pending-messages/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: row.key }),
      });

      if (response.ok) {
        onCanceled(row);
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
          // ברירת מחדל מוקדת לכפתור "חזרה" (לא לפעולה ההרסנית).
          event.preventDefault();
          backRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>לבטל את ההודעה?</DialogTitle>
          <DialogDescription asChild>
            <div className="flex flex-col gap-2">
              {isCampaign ? (
                <p>
                  {row.typeLabel} &quot;{row.clientName}&quot; מתוכנן ל-
                  <bdi>{plannedLabel}</bdi>.
                </p>
              ) : (
                <p>
                  {row.typeLabel} ל-{row.clientName} לא תישלח. מועד מתוכנן:{" "}
                  <bdi>{plannedLabel}</bdi>.
                </p>
              )}

              {isCampaign ? (
                <p className="font-medium text-error">הקמפיין כולו לא יישלח, לא רק ללקוחה אחת.</p>
              ) : (
                <p>אפשר לבטל רק את ההודעה הזו; שאר ההודעות לתור לא ישתנו.</p>
              )}

              {createsAdminTask ? (
                <p className="font-medium text-error">גם משימת ההתקשרות לא תיווצר.</p>
              ) : null}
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
            className="min-h-11 rounded-lg bg-error px-4 text-sm font-medium text-porcelain transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error focus-visible:ring-offset-1 disabled:opacity-60"
          >
            {submitting ? "מבטלת…" : "כן, בטלי את השליחה"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
