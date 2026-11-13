import { emailProviderOrder, sesSend, type Provider, type SesConfig, type SesMail } from './ses.ts';

// The outbox: a business queues mail in its database (notification_outbox); the minute tick calls runOutbox with the due
// rows and the day's counts. This file decides, it does not store. Rules (spec 9):
//   SES first, Resend as the free fallback for transactional mail only, never marketing on Resend;
//   daily caps on each provider (free tiers: Resend 100 a day, SES by the account's quota);
//   suppressed addresses (bounce, complaint, unsubscribe) never get mail;
//   marketing waits out quiet hours and carries List-Unsubscribe (RFC 8058 one click);
//   a failed send backs off 1, 5, 30 minutes, then 6 hours, and gives up after 6 attempts.

export type Category = 'transactional' | 'marketing' | 'staff';
export interface OutboxRow {
  id: string; to: string; subject: string; html: string; text: string; category: Category;
  attempts: number; sendAfter?: number; unsubscribeUrl?: string; replyTo?: string;
}
export type Outcome =
  | { id: string; status: 'sent'; provider: Provider; messageId: string }
  | { id: string; status: 'held'; reason: 'quiet_hours' | 'no_provider' | 'not_yet' }
  | { id: string; status: 'suppressed' }
  | { id: string; status: 'retry'; retryAt: number; error: string }
  | { id: string; status: 'failed'; error: string };

export interface MailSender { send(m: SesMail): Promise<{ id: string } | { error: string; kind?: string }> }
export interface OutboxState {
  now: number;
  suppressed: ReadonlySet<string>;
  sesUsedToday: number; sesDailyCap: number; sesEnabled: boolean; sesMarketing?: boolean;
  resendUsedToday: number; resendDailyCap: number;
  /** Local hours when marketing must not send, e.g. { from: 21, until: 8 }. */
  quiet?: { from: number; until: number; offsetMinutes: number };
  /** Rows a minute run may send. Default 50. */
  batch?: number;
}

export const RESEND_FREE_DAILY = 100;
export const MAX_ATTEMPTS = 6;
const BACKOFF_MIN = [1, 5, 30, 360, 360, 360];
export const retryDelayMs = (attempts: number): number => (BACKOFF_MIN[Math.min(Math.max(attempts, 1), BACKOFF_MIN.length) - 1] ?? 360) * 60_000;

export const normalizeAddress = (a: string): string => a.trim().toLowerCase();

/** Whether `now` falls inside the local quiet window (wraps midnight). */
export function inQuiet(now: number, q: { from: number; until: number; offsetMinutes: number }): boolean {
  const local = new Date(now + q.offsetMinutes * 60_000);
  const h = local.getUTCHours() + local.getUTCMinutes() / 60;
  return q.from > q.until ? h >= q.from || h < q.until : h >= q.from && h < q.until;
}

/** RFC 8058 one-click unsubscribe headers. The URL must accept a POST with `List-Unsubscribe=One-Click`. */
export function unsubscribeHeaders(url: string, mailto?: string): Record<string, string> {
  return { 'List-Unsubscribe': mailto ? `<${url}>, <mailto:${mailto}>` : `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}

export interface Senders { ses?: MailSender; resend?: MailSender }
export const sesSender = (c: SesConfig, fetcher: typeof fetch = fetch): MailSender => ({ send: (m) => sesSend(c, m, fetcher) });

/** Resend's HTTP API (free plan: 100 a day, 3000 a month). Transactional mail only. */
export function resendSender(apiKey: string, fetcher: typeof fetch = fetch): MailSender {
  return {
    async send(m) {
      const r = await fetcher('https://api.resend.com/emails', {
        method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, html: m.html, text: m.text, reply_to: m.reply_to, headers: m.headers })
      });
      const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
      return r.ok && j.id ? { id: j.id } : { error: j.message ?? `resend answered ${r.status}`, kind: r.status === 429 ? 'throttle' : r.status >= 500 ? 'account' : 'email' };
    }
  };
}

/** A sender for tests and local development: records mail, never touches the network. */
export class FakeSender implements MailSender {
  sent: SesMail[] = [];
  failWith: { error: string; kind?: string } | null = null;
  async send(m: SesMail) { if (this.failWith) return this.failWith; this.sent.push(m); return { id: `fake-${this.sent.length}` }; }
}

export async function runOutbox(rows: readonly OutboxRow[], from: string, senders: Senders, s: OutboxState): Promise<Outcome[]> {
  const out: Outcome[] = [];
  let ses = s.sesUsedToday, resend = s.resendUsedToday, n = 0;
  for (const r of rows) {
    if (s.suppressed.has(normalizeAddress(r.to))) { out.push({ id: r.id, status: 'suppressed' }); continue; }
    if (r.sendAfter && r.sendAfter > s.now) { out.push({ id: r.id, status: 'held', reason: 'not_yet' }); continue; }
    if (r.category === 'marketing' && s.quiet && inQuiet(s.now, s.quiet)) { out.push({ id: r.id, status: 'held', reason: 'quiet_hours' }); continue; }
    if (n >= (s.batch ?? 50)) { out.push({ id: r.id, status: 'held', reason: 'not_yet' }); continue; }
    const order = emailProviderOrder({
      sesConfigured: !!senders.ses, sesEnabled: s.sesEnabled, sesLeft: s.sesDailyCap - ses,
      resendConfigured: !!senders.resend, resendLeft: s.resendDailyCap - resend, category: r.category, sesMarketing: s.sesMarketing
    });
    if (!order.length) { out.push({ id: r.id, status: 'held', reason: 'no_provider' }); continue; }
    const mail: SesMail = { from, to: r.to, subject: r.subject, html: r.html, text: r.text, reply_to: r.replyTo, headers: r.category === 'marketing' && r.unsubscribeUrl ? unsubscribeHeaders(r.unsubscribeUrl) : undefined };
    if (r.category === 'marketing' && !r.unsubscribeUrl) { out.push({ id: r.id, status: 'failed', error: 'marketing mail needs an unsubscribe link' }); continue; }
    n++;
    let last = 'no provider tried';
    let done = false;
    for (const p of order) {
      const res = await senders[p]!.send(mail);
      if ('id' in res) { if (p === 'ses') ses++; else resend++; out.push({ id: r.id, status: 'sent', provider: p, messageId: res.id }); done = true; break; }
      last = res.error;
      if (res.kind === 'email') break;   // this address is the problem; another provider will not help
    }
    if (done) continue;
    out.push(r.attempts + 1 >= MAX_ATTEMPTS ? { id: r.id, status: 'failed', error: last } : { id: r.id, status: 'retry', retryAt: s.now + retryDelayMs(r.attempts + 1), error: last });
  }
  return out;
}
