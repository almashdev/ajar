'use server';
import { newLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { ensureCustomer } from '@almash/kit/src/payments/flows.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { payDb, payments } from '@/integrations/payments';
import type { Result } from '@/features/forms/Form';

// The cart (YP-37): every accepted, unpaid rental, from any lister, paid with one card payment. The database picks
// the rentals, checks the currency and the limit; each rental still signs its own terms on the pay page.
interface Begin { payreq_id: string; reference: string; amount_cents: number; currency: string; title: string; party: { id: string; email: string; name: string }; customer_id: string | null }
export async function payCart(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'Payments, payouts and passwords are read-only while you act as a member.' };
  if (!(await withinLimit('pay', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const token = newLinkToken();
    const ids = fd.getAll('ids').map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x));
    const b = await api<Begin>('cart_begin', { account_id: a.id, currency: String(fd.get('currency') ?? ''), ids, token_sha256: await linkTokenHash(token) });
    const { adapter, provider } = payments(); const db = await payDb();
    if (provider === 'off') return { ok: true, go: `/pay/${token}` }; // cards off: the link opens with the e-Transfer steps
    const customerId = await ensureCustomer(adapter, db, b.party, b.customer_id);
    // authorized first and captured when it settles; the card is kept on file for each rental's deposit hold
    const intent = await adapter.createIntent({ amountCents: b.amount_cents, currency: b.currency, customerId, capture: 'manual', saveCard: true, description: `Ajar ${b.title} (${b.reference})`,
      metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_charge' }, idempotencyKey: `payreq:${b.payreq_id}`, transferGroup: b.reference });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'Payment could not be started. Try again in a moment.') }; }
}
