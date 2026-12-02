/**
 * app/api/cron/run/route.ts
 * Tasks 6.4 / 6.5 — consolidated cron handler (single Vercel Cron job).
 *
 * Architecture note: Vercel Hobby plan allows only one cron job.
 * All scheduled work is dispatched from this single handler which runs daily
 * at 06:00 UTC (09:00 Israel time). Each sub-handler is isolated in its own
 * module so it can be tested and extended independently.
 *
 * Schedule (vercel.json): "0 6 * * *"
 *
 * Authentication: Vercel sets the Authorization header to
 * "Bearer <CRON_SECRET>" on every cron invocation. External callers without
 * the secret receive 401.
 */

import { NextRequest, NextResponse } from 'next/server';
import { sendReminders24h, sendReminders3h } from '@/lib/whatsapp/reminders';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  // Verify cron secret — protects the endpoint from unauthorized calls.
  // Fail closed (16.7b): if CRON_SECRET is unset/empty, reject everything.
  // Without this check, a missing env var would make "Bearer undefined" valid.
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const results: Record<string, unknown> = {};

  // ── 1. 24h appointment reminders ────────────────────────────────────────────
  try {
    results.reminders24h = await sendReminders24h();
  } catch (e) {
    results.reminders24h = { error: String(e) };
  }

  // ── 2. 3h appointment reminders ─────────────────────────────────────────────
  try {
    results.reminders3h = await sendReminders3h();
  } catch (e) {
    results.reminders3h = { error: String(e) };
  }

  // ── 2b. Pending appointment confirmations (task 17.5, D2) ───────────────────
  // Sends confirmations left PENDING in quiet hours / Shabbat. Own try/catch so a
  // failure here never stops the reminders, follow-ups or campaigns.
  try {
    const { sendPendingAppointmentConfirmations } = await import('@/lib/whatsapp/confirmations');
    results.pendingConfirmations = await sendPendingAppointmentConfirmations();
  } catch {
    // No raw error text: it may contain PII (e.g. a phone number).
    console.warn('[cron/run] שלב אישורי התורים הממתינים נכשל (ללא PII)');
    results.pendingConfirmations = { error: 'send_failed' };
  }

  // ── 3. Follow-ups (tasks 8.5 / 8.6 / 8.7) ───────────────────────────────────
  try {
    const { processFollowUps } = await import('@/lib/followups/scheduler');
    results.followUps = await processFollowUps();
  } catch (e) {
    results.followUps = { error: String(e) };
  }

  // ── 3b. Daily admin reminder on WhatsApp (task 15.5, SRS FR-FU-07) ──────────
  // Replaces the former daily admin email. Runs in its OWN try/catch so a send
  // failure never marks results.followUps as failed and never stops campaigns.
  // Condition is the number of OPEN admin tasks (> 0), not only the tasks created
  // in this cycle — the owner gets the reminder every day while tasks are open.
  try {
    const { countOpenAdminTasks } = await import('@/lib/db/admin-tasks');
    const { sendDailyAdminWhatsApp } = await import('@/lib/followups/admin-whatsapp');

    const openTaskCount = await countOpenAdminTasks();
    results.adminDailyWhatsApp = openTaskCount > 0
      ? await sendDailyAdminWhatsApp(openTaskCount)
      : { sent: false, reason: 'no_tasks' };
  } catch {
    // No raw error text: it may contain PII (e.g. a phone number).
    console.warn('[cron/run] תזכורת יומית לבעלים נכשלה (ללא PII)');
    results.adminDailyWhatsApp = { error: 'send_failed' };
  }

  // ── 4. Campaigns: scheduled + throttled sending (task 9.5, FR-MK-04/05) ─────
  try {
    const { processCampaigns } = await import('@/lib/campaigns/sender');
    results.campaigns = await processCampaigns();
  } catch (e) {
    results.campaigns = { error: String(e) };
  }

  // More sub-handlers will be added in future tasks:
  //   - birthday greetings (phase 3)

  return NextResponse.json({ ok: true, timestamp: new Date().toISOString(), results });
}
