import 'server-only';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { renderEmail } from '@/emails/templates';

// Queue email. Every email is rendered in the Ajar theme and written to the outbox; the minute tick sends it.
// A failure to queue never breaks the action that caused it (the row can be re-sent; the action already happened).
export async function sendEmail(code: string, to: string | string[] | null | undefined, data: Record<string, unknown>): Promise<void> {
  const list = (Array.isArray(to) ? to : [to]).filter((x): x is string => typeof x === 'string' && x.includes('@'));
  if (!list.length) return;
  try {
    const r = renderEmail(code, data, appUrl());
    await api('outbox_enqueue', { rows: list.map((addr) => ({ to: addr, subject: r.subject, html: r.html, text: r.text, category: r.category, unsubscribe_url: r.unsubscribe_url })) });
  } catch (e) { console.error(`email ${code} was not queued: ${e instanceof Error ? e.name : 'error'}`); }
}
