import 'server-only';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { renderEmail } from '@/emails/templates';

// Queue a notice. Every email is rendered in the Ajar theme and written to the outbox (the minute tick sends it); a
// member also gets it as an update on their account page, and the codes the urgent setting names also go by text on
// the shared line (the texts job sends them through the hub). A failure to queue never breaks the action that caused
// it (the row can be re-sent; the action already happened).
export async function sendEmail(code: string, to: string | string[] | null | undefined, data: Record<string, unknown>): Promise<void> {
  const list = [...new Set((Array.isArray(to) ? to : [to]).filter((x): x is string => typeof x === 'string' && x.includes('@')))];
  if (!list.length) return;
  try {
    const r = renderEmail(code, data, appUrl());
    await api('notify', { rows: list.map((addr) => ({ to: addr, subject: r.subject, html: r.html, text: r.text, category: r.category, unsubscribe_url: r.unsubscribe_url, code, note: r.note, link: r.link, sms: r.sms })) });
  } catch (e) { console.error(`email ${code} was not queued: ${e instanceof Error ? e.name : 'error'}`); }
}
type Notice = { code: string; to: string[]; data: Record<string, unknown> };
/** Every notice a database call handed back, in order. */
export async function sendAll(notices: readonly Notice[] | null | undefined): Promise<number> {
  for (const n of notices ?? []) await sendEmail(n.code, n.to, n.data);
  return notices?.length ?? 0;
}
