/**
 * רשימת "הודעות שנכשלו" בלוח המשימות (משימה 24.10, d-iii).
 *
 * תצוגה בלבד: אין פעולות שכותבות ל-DB. כל פריט מציג: שם לקוחה, סוג ההודעה, מועד התור
 * וקישור לפרופיל הלקוחה. בלי טלפון, בלי תוכן הודעה ובלי קוד שגיאה גולמי.
 *
 * RTL, עברית, מותאם לנייד (עמודה אחת, יעדי מגע ≥44px).
 */

import Link from "next/link";

export interface FailedMessageItem {
  key: string;
  clientId: string;
  clientName: string;
  kindLabel: string;
  /** מועד התור, מעוצב מראש בשרת (אזור זמן ישראל). */
  appointmentDateTime: string;
}

interface FailedMessagesListProps {
  items: FailedMessageItem[];
}

export function FailedMessagesList({ items }: FailedMessagesListProps) {
  return (
    <section aria-labelledby="failed-messages-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="failed-messages-heading" className="font-heading text-xl text-charcoal">
          הודעות שנכשלו
        </h2>
        <span
          aria-label={`${items.length} הודעות שנכשלו`}
          className="inline-flex min-w-7 items-center justify-center rounded-full bg-gold px-2 py-0.5 text-sm font-medium text-ink"
        >
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-taupe/40 p-6 text-center text-taupe">
          אין הודעות שנכשלו לתורים הקרובים.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((item) => (
            <li
              key={item.key}
              className="flex flex-col gap-3 rounded-xl border border-taupe/20 bg-porcelain p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-col gap-1">
                <h3 className="font-heading text-lg text-charcoal">{item.clientName}</h3>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-taupe">
                  <span>
                    סוג הודעה:{" "}
                    <span className="font-medium text-charcoal">{item.kindLabel}</span>
                  </span>
                  <span>
                    מועד התור:{" "}
                    <span className="font-medium text-charcoal">{item.appointmentDateTime}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-error">
                    <span aria-hidden="true">!</span>
                    נכשלה
                  </span>
                </div>
              </div>

              <Link
                href={`/clients/${item.clientId}`}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-taupe/40 px-4 text-sm font-medium text-charcoal hover:bg-taupe/10 sm:w-auto"
              >
                צפייה בפרופיל הלקוחה
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
