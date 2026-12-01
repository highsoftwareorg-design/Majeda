"use client";

/**
 * רכיב ניהול רשימת תבניות WhatsApp (משימה 6.8, FR-WA-05; הרחבה 14.8 — סטטוס אישור).
 *
 * Client Component: מנהל את מצב הרשימה, פתיחת/סגירת העורך,
 * ורענון הרשימה מה-API לאחר שמירה או סנכרון סטטוס.
 *
 * 14.8: תג סטטוס אישור (צבע + טקסט), סיבת דחייה, contentSid מקוצר, זמן סנכרון אחרון,
 * וכפתור "סנכרון סטטוס" (POST /api/whatsapp/templates/:id/sync). אין כפתור הגשה ל-Meta —
 * ההגשה מתבצעת ע"י הבעלים בלבד.
 *
 * RTL, עברית, mobile-responsive.
 */

import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/common/Toast";
import { TemplateEditor, type WhatsAppTemplateData } from "./TemplateEditor";

interface TemplatesListProps {
  initialTemplates: WhatsAppTemplateData[];
}

/** פורמט תאריך לתצוגה בעברית */
function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("he-IL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** פורמט תאריך+שעה לתצוגה בעברית (זמן סנכרון אחרון) */
function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("he-IL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** תרגום קטגוריה */
function categoryLabel(cat: string): string {
  return cat === "MARKETING" ? "שיווק" : "שירות";
}

/** תרגום שפה */
function languageLabel(lang: string): string {
  return lang === "ar" ? "ערבית" : "עברית";
}

/** קיצור contentSid לתצוגה (HX...) — לא מציגים את המזהה המלא בטבלה */
export function shortContentSid(sid: string): string {
  return sid.length > 10 ? `${sid.slice(0, 8)}…` : sid;
}

/** סטטוס אישור כפי שמוצג למשתמשת (תווית + צבעים) */
export interface ApprovalBadgeInfo {
  label: string;
  className: string;
}

const BADGE_BASE = "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium";

const APPROVAL_BADGES: Record<string, ApprovalBadgeInfo> = {
  NOT_SUBMITTED: {
    label: "לא הוגשה",
    className: `${BADGE_BASE} border-slate-300 bg-slate-100 text-slate-800`,
  },
  PENDING: {
    label: "ממתינה",
    className: `${BADGE_BASE} border-amber-300 bg-amber-50 text-amber-900`,
  },
  APPROVED: {
    label: "מאושרת",
    className: `${BADGE_BASE} border-green-300 bg-green-50 text-green-800`,
  },
  REJECTED: {
    label: "נדחתה",
    className: `${BADGE_BASE} border-red-300 bg-red-50 text-red-800`,
  },
  PAUSED: {
    label: "מושהית",
    className: `${BADGE_BASE} border-orange-300 bg-orange-50 text-orange-900`,
  },
  DISABLED: {
    label: "מושבתת",
    className: `${BADGE_BASE} border-stone-400 bg-stone-200 text-stone-900`,
  },
};

const UNKNOWN_BADGE: ApprovalBadgeInfo = {
  label: "לא ידוע",
  className: `${BADGE_BASE} border-slate-300 bg-white text-slate-700`,
};

/** מחזיר תווית וצבעים לסטטוס אישור; ערך לא מוכר → "לא ידוע" */
export function approvalBadgeInfo(status: string): ApprovalBadgeInfo {
  return APPROVAL_BADGES[status] ?? UNKNOWN_BADGE;
}

/** סטטוס אישור של תבנית; לתשובות ישנות (בלי approvalStatus) נגזר מ-approvedByMeta */
function effectiveStatus(tmpl: WhatsAppTemplateData): string {
  return tmpl.approvalStatus ?? (tmpl.approvedByMeta ? "APPROVED" : "NOT_SUBMITTED");
}

/** תג סטטוס אישור — הטקסט נושא את המשמעות (לא רק הצבע) */
export function ApprovalStatusBadge({ status }: { status: string }) {
  const info = approvalBadgeInfo(status);
  return (
    <span className={info.className} data-status={status}>
      {info.label}
    </span>
  );
}

export function TemplatesList({ initialTemplates }: TemplatesListProps) {
  const { toast } = useToast();
  const [templates, setTemplates] = useState<WhatsAppTemplateData[]>(
    initialTemplates.filter((t) => t.isActive)
  );
  const [editing, setEditing] = useState<WhatsAppTemplateData | null>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  /** רענון הרשימה מה-API */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/whatsapp/templates");
      if (res.ok) {
        const data = await res.json();
        setTemplates(
          (data.templates as WhatsAppTemplateData[]).filter((t) => t.isActive)
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  /** סגירת עורך + רענון */
  const handleSave = useCallback(async () => {
    setEditing(null);
    setCreating(false);
    await refresh();
  }, [refresh]);

  const handleCancel = useCallback(() => {
    setEditing(null);
    setCreating(false);
  }, []);

  /** סנכרון סטטוס אישור מול Twilio/Meta — POST /api/whatsapp/templates/:id/sync */
  async function handleSync(tmpl: WhatsAppTemplateData) {
    setSyncingId(tmpl.id);
    try {
      const res = await fetch(`/api/whatsapp/templates/${tmpl.id}/sync`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        approvalStatus?: string | null;
        error?: string;
      };
      if (!res.ok) {
        toast(data.error ?? "סנכרון הסטטוס נכשל — נסי שוב", { variant: "error" });
        return;
      }
      if (!data.approvalStatus) {
        toast("סטטוס האישור לא מוכר — הסטטוס לא עודכן", { variant: "info" });
      } else {
        toast(`סטטוס התבנית עודכן: ${approvalBadgeInfo(data.approvalStatus).label}`, {
          variant: "success",
        });
      }
      await refresh();
    } catch {
      toast("שגיאת רשת בסנכרון הסטטוס — נסי שוב", { variant: "error" });
    } finally {
      setSyncingId(null);
    }
  }

  /** מחיקה רכה */
  async function handleDelete(id: string, name: string) {
    if (!confirm(`האם למחוק את תבנית "${name}"? (ניתן לשחזר מה-DB)`)) return;
    const res = await fetch(`/api/whatsapp/templates/${id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setTemplates((prev) => prev.filter((t) => t.id !== id));
    }
  }

  // — מצב עורך (יצירה/עריכה) —
  if (creating) {
    return (
      <section aria-label="יצירת תבנית חדשה">
        <div className="mb-6">
          <h2 className="font-heading text-xl font-medium text-charcoal">
            תבנית חדשה
          </h2>
        </div>
        <TemplateEditor onSave={handleSave} onCancel={handleCancel} />
      </section>
    );
  }

  if (editing) {
    return (
      <section aria-label="עריכת תבנית">
        <div className="mb-6">
          <h2 className="font-heading text-xl font-medium text-charcoal">
            {effectiveStatus(editing) === "APPROVED" ? "תצוגת תבנית: " : "עריכת תבנית: "}
            <span className="font-mono text-gold-deep">{editing.name}</span>
          </h2>
        </div>
        <TemplateEditor
          template={editing}
          onSave={handleSave}
          onCancel={handleCancel}
        />
      </section>
    );
  }

  // — מצב רשימה —
  return (
    <section aria-label="רשימת תבניות WhatsApp">
      {/* כותרת + כפתור יצירה */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-medium text-charcoal">
            ניהול תבניות WhatsApp
          </h1>
          <p className="mt-1 text-sm text-taupe">
            ניסוח ועריכת תבניות הודעות — הגשה לאישור מתבצעת ע&quot;י הבעלים
          </p>
        </div>
        <Button
          onClick={() => setCreating(true)}
          aria-label="צור תבנית חדשה"
          className="min-h-11"
        >
          + צור תבנית חדשה
        </Button>
      </div>

      {/* הודעה כשהרשימה ריקה */}
      {templates.length === 0 && (
        <div className="rounded-lg border border-hairline-dark bg-white p-8 text-center">
          <p className="text-sm text-taupe mb-4">עדיין לא נוצרו תבניות</p>
          <Button variant="outline" onClick={() => setCreating(true)} className="min-h-11">
            צור את התבנית הראשונה
          </Button>
        </div>
      )}

      {/* טבלה */}
      {templates.length > 0 && (
        <div
          className="overflow-x-auto rounded-lg border border-hairline-dark bg-white"
          aria-busy={loading}
        >
          <table className="w-full text-sm" role="table">
            <thead>
              <tr className="border-b border-hairline-dark bg-champagne text-charcoal">
                <th
                  scope="col"
                  className="px-4 py-3 text-start font-medium"
                >
                  שם
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-start font-medium hidden sm:table-cell"
                >
                  קטגוריה
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-start font-medium hidden md:table-cell"
                >
                  שפה
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-start font-medium"
                >
                  סטטוס אישור
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-start font-medium hidden lg:table-cell"
                >
                  עודכן
                </th>
                <th scope="col" className="px-4 py-3 text-end font-medium">
                  פעולות
                </th>
              </tr>
            </thead>
            <tbody>
              {templates.map((tmpl) => {
                const status = effectiveStatus(tmpl);
                const canSync = Boolean(tmpl.contentSid);
                const syncing = syncingId === tmpl.id;
                return (
                  <tr
                    key={tmpl.id}
                    className="border-b border-hairline-dark last:border-0 hover:bg-champagne/40 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-charcoal">
                        {tmpl.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 hidden sm:table-cell text-taupe">
                      {categoryLabel(tmpl.category)}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell text-taupe">
                      {languageLabel(tmpl.language)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <div>
                          <ApprovalStatusBadge status={status} />
                        </div>
                        {tmpl.rejectionReason && (
                          <p className="text-xs text-red-800">
                            סיבת הדחייה: {tmpl.rejectionReason}
                          </p>
                        )}
                        <p className="text-xs text-taupe">
                          מזהה Content:{" "}
                          <span dir="ltr" className="font-mono">
                            {tmpl.contentSid ? shortContentSid(tmpl.contentSid) : "—"}
                          </span>
                        </p>
                        <p className="text-xs text-taupe">
                          סנכרון אחרון:{" "}
                          {tmpl.approvalSyncedAt
                            ? formatDateTime(tmpl.approvalSyncedAt)
                            : "לא סונכרן"}
                        </p>
                      </div>
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell text-taupe text-xs">
                      {formatDate(tmpl.updatedAt)}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <div className="flex flex-wrap gap-2 justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSync(tmpl)}
                          disabled={!canSync || syncing}
                          aria-label={`סנכרון סטטוס תבנית ${tmpl.name}`}
                          title={canSync ? undefined : "אין מזהה Content לסנכרון"}
                          className="min-h-11"
                        >
                          {syncing ? "מסנכרן…" : "סנכרון סטטוס"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditing(tmpl)}
                          aria-label={`${status === "APPROVED" ? "צפייה בתבנית" : "ערוך תבנית"} ${tmpl.name}`}
                          className="min-h-11"
                        >
                          {status === "APPROVED" ? "צפייה" : "ערוך"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDelete(tmpl.id, tmpl.name)}
                          aria-label={`מחק תבנית ${tmpl.name}`}
                          className="min-h-11 border-red-200 text-red-600 hover:bg-red-50"
                        >
                          מחק
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* הערת עזר: הגשה לאישור — ע"י הבעלים בלבד (אין כפתור הגשה במסך) */}
      <div className="mt-6 rounded-lg border border-gold/30 bg-gold/5 px-4 py-3">
        <p className="text-sm text-charcoal">
          <strong>שים לב:</strong> הגשה לאישור מתבצעת ע&quot;י הבעלים בלבד. לאחר ההגשה לחצי על
          &quot;סנכרון סטטוס&quot; כדי לעדכן את סטטוס האישור של התבנית.
        </p>
      </div>
    </section>
  );
}
