"use client";

/**
 * צ'יפ סטטוס הודעות לתור (משימה 24.8, §24).
 *
 * טוען את `GET /api/appointments/[id]/messages` עם פתיחת פרטי התור בלבד (הרכיב נרנדר רק כשהדיאלוג פתוח),
 * ומציג צ'יפ לכל סוג הודעה: אישור תור, תזכורת 24 שעות, תזכורת 3 שעות.
 * לכשל אישור שניתן לנסות שוב מוצג כפתור "שליחה חוזרת" (`POST .../messages/retry`, משימה 24.7).
 *
 * - כל צ'יפ מכיל טקסט + אייקון (לא צבע בלבד).
 * - שגיאת טעינה אינה חוסמת את הדיאלוג.
 * - הודעות שגיאה מהשרת (409/422/500) מוצגות בעברית.
 *
 * הערה (פרטיות — §11): הרכיב לא מדפיס לוגים ולא מציג טלפון/שם/תוכן הודעה.
 */

import { useEffect, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  MinusCircle,
  RotateCw,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  AppointmentMessageKind,
  AppointmentMessageState,
  AppointmentMessageStatusItem,
  AppointmentMessageSummary,
} from "@/lib/messages/appointment-message-status";
import { isAppointmentMessageSummary } from "@/components/calendar/appointment-message-feedback";

const KIND_LABEL: Record<AppointmentMessageKind, string> = {
  confirmation: "אישור תור",
  reminder24h: "תזכורת 24 שעות",
  reminder3h: "תזכורת 3 שעות",
};

const KIND_ORDER: readonly AppointmentMessageKind[] = [
  "confirmation",
  "reminder24h",
  "reminder3h",
];

const STATE_STYLE: Record<
  AppointmentMessageState,
  { className: string; Icon: LucideIcon }
> = {
  sent: { className: "bg-emerald-50 text-emerald-800 border-emerald-200", Icon: CheckCircle2 },
  pending_deferred: { className: "bg-slate-100 text-slate-700 border-slate-300", Icon: Clock },
  sending: { className: "bg-sky-50 text-sky-800 border-sky-200", Icon: Loader2 },
  failed: { className: "bg-red-50 text-red-800 border-red-200", Icon: XCircle },
  mock: { className: "bg-orange-50 text-orange-800 border-orange-200", Icon: FlaskConical },
  canceled: { className: "bg-gray-100 text-gray-700 border-gray-300", Icon: Ban },
  none: { className: "bg-gray-50 text-gray-600 border-gray-200", Icon: MinusCircle },
};

const RETRY_FALLBACK_ERROR = "אירעה שגיאה בשליחה חוזרת — נא לנסות שוב";
const LOAD_ERROR = "לא ניתן לטעון את סטטוס ההודעות כרגע";
const RETRY_SUCCESS = "בוצעה בקשה לשליחה חוזרת של האישור";

interface AppointmentMessageStatusProps {
  appointmentId: string;
}

type LoadState = "loading" | "ready" | "error";

function readErrorMessage(data: unknown): string | null {
  if (data && typeof data === "object" && "error" in data) {
    const msg = (data as { error?: unknown }).error;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return null;
}

export function AppointmentMessageStatus({ appointmentId }: AppointmentMessageStatusProps) {
  const [summary, setSummary] = useState<AppointmentMessageSummary | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [retrying, setRetrying] = useState(false);
  const [resultMessage, setResultMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const retryingRef = useRef(false);

  // טעינה בפתיחת הפרטים בלבד; ביטול הבקשה בעת יציאה מהרכיב.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/appointments/${appointmentId}/messages`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const data: unknown = await res.json();
        if (!isAppointmentMessageSummary(data)) throw new Error("bad_shape");
        setSummary(data);
        setLoadState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadState("error");
      });
    return () => controller.abort();
  }, [appointmentId]);

  async function handleRetry() {
    if (retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    setResultMessage(null);
    try {
      const res = await fetch(`/api/appointments/${appointmentId}/messages/retry`, {
        method: "POST",
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        setResultMessage({
          tone: "error",
          text: readErrorMessage(data) ?? RETRY_FALLBACK_ERROR,
        });
        return;
      }
      if (isAppointmentMessageSummary(data)) {
        setSummary(data);
        setLoadState("ready");
      }
      setResultMessage({ tone: "success", text: RETRY_SUCCESS });
    } catch {
      setResultMessage({ tone: "error", text: RETRY_FALLBACK_ERROR });
    } finally {
      retryingRef.current = false;
      setRetrying(false);
    }
  }

  if (loadState === "loading") {
    return (
      <p className="text-xs text-taupe" role="status" aria-live="polite">
        טוען סטטוס הודעות...
      </p>
    );
  }

  if (loadState === "error" || !summary) {
    return (
      <p className="text-xs text-taupe" role="status" aria-live="polite">
        {LOAD_ERROR}
      </p>
    );
  }

  return (
    <section aria-label="סטטוס הודעות לתור" className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {KIND_ORDER.map((kind) => {
          const item: AppointmentMessageStatusItem = summary[kind];
          const style = STATE_STYLE[item.state] ?? STATE_STYLE.none;
          const { Icon } = style;
          const showRetry = item.state === "failed" && item.retryable;
          return (
            <li key={kind} className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-charcoal">{KIND_LABEL[kind]}:</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
                  style.className
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {item.text}
              </span>
              {showRetry && (
                <button
                  type="button"
                  onClick={() => void handleRetry()}
                  disabled={retrying}
                  aria-busy={retrying}
                  className={cn(
                    "inline-flex min-h-[44px] items-center gap-1 rounded-md px-3 text-xs font-medium",
                    "border border-gold-dark/50 text-charcoal hover:bg-champagne/60",
                    "focus:outline-none focus:ring-2 focus:ring-gold-dark/40",
                    "disabled:cursor-not-allowed disabled:opacity-60"
                  )}
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {retrying ? "שולחים..." : "שליחה חוזרת"}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <div aria-live="polite" className="min-h-0">
        {resultMessage && (
          <p
            role={resultMessage.tone === "error" ? "alert" : "status"}
            className={cn(
              "text-xs",
              resultMessage.tone === "error" ? "text-error" : "text-emerald-800"
            )}
          >
            {resultMessage.text}
          </p>
        )}
      </div>
    </section>
  );
}
