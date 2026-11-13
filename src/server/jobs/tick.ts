import 'server-only';
import { tick, type Job } from '@almash/kit/platform/tick.ts';
import { runOutbox, sesSender, resendSender, type OutboxRow, type Senders } from '@almash/kit/email/outbox.ts';
import { sesConfig } from '@almash/kit/email/ses.ts';
import { api } from '@/lib/db/repo';
import { appUrl, env } from '@/lib/env';
import { sendEmail } from '@/server/mail';

// The minute tick (called by the server's scheduler with the shared secret): database upkeep and alerts, the email
// outbox, and IndexNow. One failing job never stops the next.
interface Due { rows: OutboxRow[]; suppressed: string[]; ses_today: number; resend_today: number; from_name: string; from_address: string; ses_cap: number; resend_cap: number }

async function outbox(): Promise<unknown> {
  const due = await api<Due>('outbox_due', { limit: 25 });
  if (!due.rows.length) return { sent: 0 };
  const ses = sesConfig(env);
  const senders: Senders = { ...(ses ? { ses: sesSender(ses) } : {}), ...(env('RESEND_API_KEY') ? { resend: resendSender(env('RESEND_API_KEY')!) } : {}) };
  // no provider configured (local runs, before the owner's email step): leave the queue as it is
  if (!senders.ses && !senders.resend) return { held: due.rows.length };
  const now = Date.now();
  const outcomes = await runOutbox(due.rows, `${due.from_name} <${due.from_address}>`, senders, {
    now, suppressed: new Set(due.suppressed), sesUsedToday: due.ses_today, sesDailyCap: due.ses_cap, sesEnabled: true, sesMarketing: false,
    resendUsedToday: due.resend_today, resendDailyCap: due.resend_cap, quiet: { from: 21, until: 8, offsetMinutes: -300 }, batch: 25
  });
  await api('outbox_result', { results: outcomes.map((o) => o.status === 'sent' ? { id: o.id, status: 'sent', provider: o.provider, message_id: o.messageId }
    : o.status === 'retry' ? { id: o.id, status: 'retry', error: o.error, delay_s: Math.round((o.retryAt - now) / 1000) }
    : o.status === 'failed' ? { id: o.id, status: 'failed', error: o.error } : o.status === 'suppressed' ? { id: o.id, status: 'suppressed' } : { id: o.id, status: 'later', delay_s: 300 }) });
  return { sent: outcomes.filter((o) => o.status === 'sent').length };
}

async function upkeep(): Promise<unknown> {
  const r = await api<{ notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> }>('tick');
  for (const n of r.notices) await sendEmail(n.code, n.to, n.data);
  return { notices: r.notices.length };
}

/** IndexNow: the changed public pages, in one call. Without a key the paths are still logged (outcome "no key"). */
async function indexNow(): Promise<unknown> {
  const due = await api<{ rows: Array<{ id: number; path: string }> }>('indexnow_due');
  if (!due.rows.length) return { n: 0 };
  const key = env('INDEXNOW_KEY');
  let outcome = 'no key';
  if (key && appUrl().startsWith('https://')) {
    const host = new URL(appUrl()).host;
    try {
      const res = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ host, key, keyLocation: `${appUrl()}/indexnow-key.txt`, urlList: [...new Set(due.rows.map((r) => `${appUrl()}${r.path}`))] }) });
      outcome = `sent ${res.status}`;
    } catch { return { n: 0, retry: true }; }
  }
  await api('indexnow_done', { ids: due.rows.map((r) => r.id), outcome });
  return { n: due.rows.length, outcome };
}

export const JOBS: Job[] = [
  { name: 'upkeep', every: 1, run: upkeep },
  { name: 'outbox', every: 1, run: outbox },
  { name: 'indexnow', every: 1, run: indexNow }
];
export const runTick = (now = new Date()) => tick(JOBS, now, -300);
