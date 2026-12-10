"use client";

/**
 * רשימת "ביטולים" של הודעות ממתינות (משימה 21.14, §21).
 *
 * - מציגה ביטולים תקפים מ-30 הימים האחרונים (נטענים בשרת; קריאה בלבד).
 * - שחזור בלחיצה אחת: כפתור "שחזור" → דיאלוג אישור (`RestorePendingDialog`) → `POST /api/pending-messages/restore`.
 *   הצלחה: השורה מוסרת מהרשימה והרשימה מתרעננת (השורה חוזרת לרשימת הממתינות).
 *   404/409: הודעה והרשימה מתרעננת.
 * - שורה שאינה ניתנת לשחזור (פג תוקף / התור עבר / כבר נשלחה) מציגה סיבה בעברית וללא כפתור.
 * - נייד (מתחת ל-md): כרטיסים. דסקטופ: טבלה סמנטית.
 * - פרטיות: שם לקוחה בלבד; אין טלפון ב-DTO ולא מרונדר.
 *
 * RTL, עברית, מאפיינים לוגיים בלבד (ms/me/ps/pe/start/end), יעדי מגע ≥44px, שעון ישראל (Asia/Jerusalem).
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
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
import type { CanceledMessageRow } from "@/lib/pending-messages/canceled";
import { RestorePendingDialog } from "@/components/pending-messages/RestorePendingDialog";
import { formatPlannedSendAt } from "@/components/pending-messages/PendingMessagesList";

export interface CanceledMessagesListProps {
  initialRows: CanceledMessageRow[];
  /** true כשהרשימה נחתכה לתקרת השורות. */
  truncated: boolean;
  /** true כשטעינת הביטולים בשרת נכשלה. */
  loadError?: boolean;
}

function ClientName({ row }: { row: CanceledMessageRow }) {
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

function RestoreCell({
  row,
  onRequestRestore,
}: {
  row: CanceledMessageRow;
  onRequestRestore: (row: CanceledMessageRow) => void;
}) {
  if (!row.canRestore) {
    return (
      <span className="text-sm text-taupe">{row.restoreBlockedText ?? "לא ניתן לשחזור"}</span>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => onRequestRestore(row)}
      className="h-11 min-h-11 gap-2 px-4"
    >
      <Undo2 aria-hidden="true" className="size-4" />
      שחזור
    </Button>
  );
}

function CanceledCard({
  row,
  onRequestRestore,
}: {
  row: CanceledMessageRow;
  onRequestRestore: (row: CanceledMessageRow) => void;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-hairline-light bg-porcelain p-4">
      <div className="flex flex-col gap-1">
        <ClientName row={row} />
        <span className="text-sm text-taupe">{row.typeLabel}</span>
      </div>

      <p className="text-sm text-taupe">{row.relatedLabel}</p>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-taupe">מועד מקורי</dt>
        <dd className="font-medium text-charcoal">
          <bdi>
            <time dateTime={row.originalAt}>{formatPlannedSendAt(row.originalAt)}</time>
          </bdi>
        </dd>
        <dt className="text-taupe">זמן הביטול</dt>
        <dd className="font-medium text-charcoal">
          <bdi>
            <time dateTime={row.canceledAt}>{formatPlannedSendAt(row.canceledAt)}</time>
          </bdi>
        </dd>
      </dl>

      <div className="flex flex-col gap-2">
        <RestoreCell row={row} onRequestRestore={onRequestRestore} />
      </div>
    </li>
  );
}

type Notice = { tone: "success" | "error"; text: string };

export function CanceledMessagesList({
  initialRows,
  truncated,
  loadError = false,
}: CanceledMessagesListProps) {
  const router = useRouter();

  // שורות מקומיות: מסירים שורה מיד לאחר שחזור מוצלח; מתאפסות כשהשרת שולח רשימה חדשה.
  const [rows, setRows] = useState(initialRows);
  const [prevInitialRows, setPrevInitialRows] = useState(initialRows);
  if (initialRows !== prevInitialRows) {
    setPrevInitialRows(initialRows);
    setRows(initialRows);
  }

  const [restoreTarget, setRestoreTarget] = useState<CanceledMessageRow | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // פוקוס להודעה אחרי שחזור/שגיאה (השורה ששוחזרה כבר לא קיימת כאן).
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  function handleRestored(row: CanceledMessageRow) {
    setRows((prev) => prev.filter((r) => r.key !== row.key));
    setRestoreTarget(null);
    setNotice({ tone: "success", text: "ההודעה שוחזרה וחזרה לרשימת הממתינות." });
    router.refresh();
  }

  function handleStale(message: string) {
    setRestoreTarget(null);
    setNotice({ tone: "error", text: `${message}. הרשימה עודכנה.` });
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-taupe">
        ביטולים תקפים מ-30 הימים האחרונים. שחזור מחזיר את ההודעה לרשימת הממתינות.
      </p>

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
          מוצגים רק הביטולים האחרונים. יש ביטולים נוספים שלא הוצגו.
        </p>
      ) : null}

      {loadError ? (
        <p role="alert" className="rounded-lg border border-error p-4 text-error">
          לא ניתן לטעון את הביטולים כרגע. נסי לרענן את העמוד.
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-taupe/40 p-6 text-center text-taupe">
          אין ביטולים ב-30 הימים האחרונים.
        </p>
      ) : (
        <>
          {/* נייד: כרטיסים */}
          <ul aria-label="ביטולים" className="flex flex-col gap-3 md:hidden">
            {rows.map((row) => (
              <CanceledCard key={row.key} row={row} onRequestRestore={setRestoreTarget} />
            ))}
          </ul>

          {/* דסקטופ: טבלה */}
          <div className="hidden md:block">
            <Table>
              <TableCaption className="sr-only">ביטולים מ-30 הימים האחרונים</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="text-start">לקוחה</TableHead>
                  <TableHead scope="col" className="text-start">סוג</TableHead>
                  <TableHead scope="col" className="text-start">קשור ל</TableHead>
                  <TableHead scope="col" className="text-start">מועד מקורי</TableHead>
                  <TableHead scope="col" className="text-start">זמן הביטול</TableHead>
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
                      <bdi>
                        <time dateTime={row.originalAt}>{formatPlannedSendAt(row.originalAt)}</time>
                      </bdi>
                    </TableCell>
                    <TableCell className="align-top">
                      <bdi>
                        <time dateTime={row.canceledAt}>{formatPlannedSendAt(row.canceledAt)}</time>
                      </bdi>
                    </TableCell>
                    <TableCell className="align-top">
                      <RestoreCell row={row} onRequestRestore={setRestoreTarget} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {restoreTarget ? (
        <RestorePendingDialog
          key={restoreTarget.key}
          row={restoreTarget}
          onClose={() => setRestoreTarget(null)}
          onRestored={handleRestored}
          onStale={handleStale}
        />
      ) : null}
    </div>
  );
}
