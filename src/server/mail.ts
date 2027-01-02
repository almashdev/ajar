import 'server-only';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { mailAddress } from '@/server/legal';
import { unsubscribeUrl } from '@/server/unsub';
import { renderEmail, type MailBrand } from '@/emails/templates';
import { needsFacts, rentalId, withFacts, type RentalFacts } from '@/emails/facts';
import { paymentsReady } from '@/integrations/payments';

// Queue a notice. Every email is rendered in the Ajar theme and written to the outbox (the minute tick sends it); a
// member also gets it as an update on their account page, and the codes the urgent setting names also go by text on
// the shared line (the texts job sends them through the hub). A failure to queue never breaks the action that caused
// it (the row can be re-sent; the action already happened): the answer is false, also for an address that is
// blocked, for a caller that tells somebody.
/** A store's brand (white-label stores): given by the caller for account emails sent on a store, or found from the
 *  rental for a renter's emails about a rental booked on a store. Never for a lister's or a staff email. */
const RENTER_CODES = /^(renter_|rent_request_(received|accepted|declined)|rent_offer_ready|rental_|account_)/;
/** The link of these opens a document by itself, or proves who reads the inbox, so it is only in the email: the updates on an account
 *  page belong to whoever registered the address, who may not have proven it. */
const PRIVATE_LINK = /^(document_|call_|account_email_confirm$)/;
async function mailBrand(code: string, data: Record<string, unknown>): Promise<MailBrand | null> {
  if (data._brand && typeof data._brand === 'object') return data._brand as MailBrand;
  if (!RENTER_CODES.test(code) || data.role === 'lister' || code.startsWith('account_')) return null;
  const id = typeof data.request_id === 'string' ? data.request_id : typeof data.id === 'string' ? data.id : null;
  return id && /^[0-9a-f-]{36}$/.test(id) ? api<MailBrand | null>('email_brand', { request_id: id }).catch(() => null) : null;
}
/** When the item is due back and the deposit that is really held (src/emails/facts.ts). */
const facts = async (code: string, data: Record<string, unknown>): Promise<Record<string, unknown>> =>
  withFacts(code, data, needsFacts(code, data) ? await api<RentalFacts | null>('rental_facts', { id: rentalId(data) }).catch(() => null) : null, !paymentsReady());
export async function sendEmail(code: string, to: string | string[] | null | undefined, given: Record<string, unknown>): Promise<boolean> {
  const list = [...new Set((Array.isArray(to) ? to : [to]).filter((x): x is string => typeof x === 'string' && x.includes('@')))];
  if (!list.length) return false;
  try {
    const data = await facts(code, given);
    const brand = await mailBrand(code, data);
    const r = renderEmail(code, data, brand?.origin ?? appUrl(), brand, await mailAddress());
    // a rental email carries a calendar invite when its days or its state changed (app.rental_invite): the database decides
    const rental = rentalId(data), invite = rental ? { request_id: rental, request_url: `${brand?.origin ?? appUrl()}/account/requests/${rental}` } : {};
    const q = await api<{ queued?: number; digest?: number }>('notify', { rows: list.map((addr) => ({ from_name: brand?.name ?? null, to: addr, subject: r.subject, html: r.html, text: r.text, category: r.category, unsubscribe_url: r.unsubscribe_url, code, note: r.note, link: PRIVATE_LINK.test(code) ? null : r.link, sms: r.sms, ...invite })) });
    return !!(q.queued || q.digest);
  } catch (e) { console.error(`email ${code} was not queued: ${e instanceof Error ? e.name : 'error'}`); return false; }
}
export type Notice = { code: string; to: string[]; data: Record<string, unknown>; marketing?: boolean };
/** Every notice a database call handed back, in order. One that sells something gets the unsubscribe link of its reader. */
export async function sendAll(notices: readonly Notice[] | null | undefined): Promise<number> {
  for (const n of notices ?? []) await sendEmail(n.code, n.to, n.marketing ? { ...n.data, unsubscribe: unsubscribeUrl(n.to[0]!) } : n.data);
  return notices?.length ?? 0;
}
