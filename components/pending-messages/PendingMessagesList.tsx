"use client";

/**
 * רשימת "הודעות ממתינות" (משימות 21.11–21.12, §21).
 *
 * - כותרת ובאנר mock מוצגים ב-`PendingMessagesView` (לשוניות "ממתינות" / "ביטולים", משימה 21.14).
 * - נייד (מתחת ל-md): כרטיסים. דסקטופ: טבלה סמנטית.
 * - שורות עם תקרת FAILED (`cap_reached`) מציגות תווית אזהרה ואינן מציגות כפתור ביטול.
 * - ביטול בודד: כפתור "X" → דיאלוג אישור (`CancelPendingDialog`) → `POST /api/pending-messages/cancel`.
 *   הצלחה: השורה מוסרת מיד והרשימה מתרעננת מהשרת. 404/409: הודעה והרשמה מתרעננת.
 * - פרטיות: מוצגים שם הלקוחה בלבד; אין טלפון ב-DTO ולא מרונדר.
 *
 * RTL, עברית, מאפיינים לוגיים בלבד (ms/me/ps/pe/start/end), יעדי מגע ≥44px, שעון ישראל (Asia/Jerusalem).
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PendingMessageRow } from "@/lib/pending-messages/constants";
import { CancelPendingDialog } from "@/components/pending-messages/CancelPendingDialog";

export interface PendingMessagesListProps {
  initialRows: PendingMessageRow[];
  /** true כשהרשימה נחתכה לתקרת השורות. */
  truncated: boolean;
  /** true כשטעינת הנתונים בשרת נכשלה. */
  loadError?: boolean;
}

const TIME_ZONE = "Asia/Jerusalem";

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** מעצב מועד ISO לפורמט `dd/MM HH:mm` לפי שעון ישראל. מחזיר "—" למועד לא תקין. */
export function formatPlannedSendAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  const parts = dateTimeFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  return `${get("day")}/${get("month")} ${get("hour")}:${get("minute")}`;
}

/** האם השורה היא שורת תקרת FAILED (לא ניתנת לביטול, מוצגת באזהרה). */
function isCapReached(row: PendingMessageRow): boolean {
  return row.reasonCode === "cap_reached";
}

/** האם מוצג כפתור ביטול לשורה. */
function showsCancel(row: PendingMessageRow): boolean {
  return row.canCancel && !isCapReached(row);
}

function ClientName({ row }: { row: PendingMessageRow }) {
  if (row.clientId === null) {
    return <span className="font-medium text-charcoal">{row.clientName}</span>;
  }
  return (
    <Link
      href={`/clients/${row.clientId}`}
      className="inline-flex min-h-11 items-center font-medium text-charcoal underline underline-offset-4 hover:text-gold-deep"
    >
      {row.clientName}
    </Link>
  );
}

/** מועד השליחה בפועל + (אם הוזז) הערה עמומה עם המועד האידיאלי. no_slot — ללא מועד שליחה. */
function SendTime({ row }: { row: PendingMessageRow }) {
  if (row.noSendTime) {
    return <span aria-label="אין מועד שליחה">—</span>;
  }
  return (
    <>
      <bdi>
        <time dateTime={row.plannedSendAt}>{formatPlannedSendAt(row.plannedSendAt)}</time>
      </bdi>
      {row.idealSendAt ? (
        <span className="block text-xs font-normal text-taupe">
          המועד האידיאלי היה{" "}
          <bdi>
            <time dateTime={row.idealSendAt}>{formatPlannedSendAt(row.idealSendAt)}</time>
          </bdi>
        </span>
      ) : null}
    </>
  );
}

function ReasonBlock({ row }: { row: PendingMessageRow }) {
  return (
    <div className="flex flex-col gap-1">
      {isCapReached(row) ? (
        <p className="inline-flex w-fit items-center gap-1.5 rounded-md bg-error/10 px-2 py-1 text-sm font-medium text-error">
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          {row.reasonText}
        </p>
      ) : row.noSendTime ? (
        <p className="inline-flex w-fit items-center gap-1.5 rounded-md bg-sand px-2 py-1 text-sm font-medium text-charcoal">
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-taupe" />
          {row.reasonText}
        </p>
      ) : (
        <span className="text-sm text-charcoal">{row.reasonText}</span>
      )}
      {row.warning ? (
        <p className="inline-flex items-start gap-1.5 text-sm text-gold-deep">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{row.warning}</span>
        </p>
      ) : null}
    </div>
  );
}

function CancelButton({
  row,
  onRequestCancel,
}: {
  row: PendingMessageRow;
  onRequestCancel: (row: PendingMessageRow) => void;
}) {
  if (!showsCancel(row)) return null;
  return (
    <Button
      type="button"
      variant="outline"
      aria-label="ביטול שליחה"
      title="ביטול שליחה"
      onClick={() => onRequestCancel(row)}
      className="size-11 p-0"
    >
      <X aria-hidden="true" className="size-5" />
    </Button>
  );
}

function PendingCard({
  row,
  onRequestCancel,
}: {
  row: PendingMessageRow;
  onRequestCancel: (row: PendingMessageRow) => void;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-hairline-light bg-porcelain p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <ClientName row={row} />
          <span className="text-sm text-taupe">{row.typeLabel}</span>
        </div>
        <CancelButton row={row} onRequestCancel={onRequestCancel} />
      </div>

      <p className="text-sm text-taupe">{row.relatedLabel}</p>

      {row.noSendTime ? null : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-taupe">מועד שליחה מתוכנן</dt>
          <dd className="font-medium text-charcoal">
            <SendTime row={row} />
          </dd>
        </dl>
      )}

      <ReasonBlock row={row} />
    </li>
  );
}

type Notice = { tone: "success" | "error"; text: string };

export function PendingMessagesList({
  initialRows,
  truncated,
  loadError = false,
}: PendingMessagesListProps) {
  const router = useRouter();

  // שורות מקומיות: מסירים שורה מיד לאחר ביטול מוצלח; מתאפסות כשהשרת שולח רשימה חדשה.
  const [rows, setRows] = useState(initialRows);
  const [prevInitialRows, setPrevInitialRows] = useState(initialRows);
  if (initialRows !== prevInitialRows) {
    setPrevInitialRows(initialRows);
    setRows(initialRows);
  }

  const [cancelTarget, setCancelTarget] = useState<PendingMessageRow | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // פוקוס להודעה אחרי ביטול/שגיאה (השורה שבוטלה כבר לא קיימת).
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  function handleCanceled(row: PendingMessageRow) {
    setRows((prev) => prev.filter((r) => r.key !== row.key));
    setCancelTarget(null);
    setNotice({ tone: "success", text: "ההודעה בוטלה ולא תישלח." });
    router.refresh();
  }

  function handleStale(message: string) {
    setCancelTarget(null);
    setNotice({ tone: "error", text: `${message}. הרשימה עודכנה.` });
    router.refresh();
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      {notice ? (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role={notice.tone === "error" ? "alert" : "status"}
          className={
            notice.tone === "error"
              ? "rounded-lg border border-error p-4 text-error focus-visible:outline-none"
              : "rounded-lg bg-sand p-4 text-charcoal focus-visible:outline-none"
          }
        >
          {notice.text}
        </p>
      ) : null}

      {truncated ? (
        <p className="rounded-lg bg-sand p-3 text-sm text-charcoal">
          מוצגות רק השורות הקרובות ביותר. יש הודעות נוספות שלא הוצגו.
        </p>
      ) : null}

      {loadError ? (
        <p role="alert" className="rounded-lg border border-error p-4 text-error">
          לא ניתן לטעון את ההודעות הממתינות כרגע. נסי לרענן את העמוד.
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-taupe/40 p-6 text-center text-taupe">
          אין הודעות ממתינות כרגע.
        </p>
      ) : (
        <>
          {/* נייד: כרטיסים */}
          <ul aria-label="הודעות ממתינות" className="flex flex-col gap-3 md:hidden">
            {rows.map((row) => (
              <PendingCard key={row.key} row={row} onRequestCancel={setCancelTarget} />
            ))}
          </ul>

          {/* דסקטופ: טבלה */}
          <div className="hidden md:block">
            <Table>
              <TableCaption className="sr-only">הודעות ממתינות לשליחה</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="text-start">לקוחה</TableHead>
                  <TableHead scope="col" className="text-start">סוג</TableHead>
                  <TableHead scope="col" className="text-start">קשור ל</TableHead>
                  <TableHead scope="col" className="text-start">מועד מתוכנן</TableHead>
                  <TableHead scope="col" className="text-start">סיבה</TableHead>
                  <TableHead scope="col" className="text-start">פעולה</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="align-top">
                      <ClientName row={row} />
                    </TableCell>
                    <TableCell className="align-top">{row.typeLabel}</TableCell>
                    <TableCell className="align-top text-taupe">{row.relatedLabel}</TableCell>
                    <TableCell className="align-top font-medium">
                      <SendTime row={row} />
                    </TableCell>
                    <TableCell className="align-top">
                      <ReasonBlock row={row} />
                    </TableCell>
                    <TableCell className="align-top">
                      <CancelButton row={row} onRequestCancel={setCancelTarget} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {cancelTarget ? (
        <CancelPendingDialog
          key={cancelTarget.key}
          row={cancelTarget}
          plannedLabel={formatPlannedSendAt(cancelTarget.plannedSendAt)}
          createsAdminTask={cancelTarget.createsAdminTask}
          onClose={() => setCancelTarget(null)}
          onCanceled={handleCanceled}
          onStale={handleStale}
        />
      ) : null}
    </div>
  );
}
