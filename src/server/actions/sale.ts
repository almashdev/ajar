'use server';
import { newLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { ensureCustomer } from '@almash/kit/src/payments/flows.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { payDb, payments } from '@/integrations/payments';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Rent plus sell (YP-36): the lister's sale settings, a buyer's order (the same pay page as a purchase) and what
// either side does with an order. The database checks stock, the return window and who may do what.
type Notices = { notices?: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
interface Begin { payreq_id: string; reference: string; amount_cents: number; currency: string; title: string; party: { id: string; email: string; name: string }; customer_id: string | null }
const READ_ONLY = 'Payments, payouts and passwords are read-only while you act as a member.';
const f = (fd: FormData, k: string) => String(fd.get(k) ?? '');

/** Buy a listing that is for sale: the order and a pay link, then the pay page. */
export async function buyItem(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  const slug = f(fd, 'slug');
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/listing/${slug}`)}` };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('sale', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const token = newLinkToken();
    const b = await api<Begin>('sale_begin', { account_id: a.id, slug, qty: f(fd, 'qty') || '1', token_sha256: await linkTokenHash(token) });
    const { adapter, provider } = payments(); const db = await payDb();
    if (provider === 'off') return { ok: true, go: `/pay/${token}` }; // cards off: the link opens with the e-Transfer steps
    const customerId = await ensureCustomer(adapter, db, b.party, b.customer_id);
    const intent = await adapter.createIntent({ amountCents: b.amount_cents, currency: b.currency, customerId, capture: 'manual', saveCard: false, description: `Ajar ${b.title}`.slice(0, 200),
      metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_charge' }, idempotencyKey: `payreq:${b.payreq_id}` });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'The order could not be started. Try again in a moment.') }; }
}

/** The lister's sale settings on one listing. */
export async function listingSale(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const mode = f(fd, 'sale_mode');
    await api('listing_sale_set', { account_id: a.id, id: f(fd, 'id'), sale_mode: mode, sale_price: f(fd, 'sale_price'), sale_was: f(fd, 'sale_was'), sale_qty: f(fd, 'sale_qty'), clearance: fd.get('clearance') === 'on' });
    return { ok: true, message: mode === 'rent' ? 'Saved. This item is for rent only.' : mode === 'sell' ? 'Saved. This item is for sale only; the calendar and rent form are hidden.' : 'Saved. Renters can rent it or buy it.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

const DONE: Record<string, string> = { handed: 'Saved. The buyer has been told.', return: 'Asked. The seller has been told how to take it back.', received: 'Saved. The buyer\'s refund is on its way.', cancel: 'Cancelled. The full amount is refunded.' };
/** Hand over, ask a return, confirm a return or cancel. */
export async function saleAct(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  const what = f(fd, 'what');
  try {
    const r = await api<Notices>('sale_act', { account_id: a.id, id: f(fd, 'id'), what, text: f(fd, 'text') });
    await sendAll(r.notices);
    return { ok: true, message: DONE[what] ?? 'Saved.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
