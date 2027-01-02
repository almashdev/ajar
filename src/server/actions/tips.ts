'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { newLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { ensureCustomer } from '@almash/kit/src/payments/flows.ts';
import { payDb, payments } from '@/integrations/payments';
import type { Result } from '@/features/forms/Form';

// Tips for the lister (owner rule): before paying the tip joins the rental's total; after the rental it is its own card
// payment on the usual pay page. All of it goes to the lister.
type After = { ok: boolean; when: 'checkout' | 'after'; cents: number; payreq_id: string; reference: string; amount_cents: number; currency: string; title: string; party: { id: string; email: string; name: string }; customer_id: string | null };
export async function tipSet(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'Payments are read-only while you act as a member.' };
  if (!(await withinLimit('tip', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  const choice = String(fd.get('tip_choice') ?? '');
  const token = newLinkToken();
  try {
    const r = await api<After>('tip_set', { account_id: a.id, id: String(fd.get('id') ?? ''), percent: /^\d{1,3}$/.test(choice) ? choice : '', amount: choice === 'custom' ? String(fd.get('tip_amount') ?? '').slice(0, 12) : choice === 'none' ? '0' : '',
      note: String(fd.get('note') ?? '').slice(0, 300), token_sha256: await linkTokenHash(token) });
    if (r.when === 'checkout') return { ok: true, message: r.cents ? 'Tip added to your total. Thank you: all of it goes to the lister.' : 'No tip. Your total is updated.' };
    const { adapter, provider } = payments(); const db = await payDb();
    // cards off: the link opens with the e-Transfer steps instead of a card
    if (provider === 'off') return { ok: true, go: `/pay/${token}` };
    const customerId = await ensureCustomer(adapter, db, r.party, r.customer_id);
    const intent = await adapter.createIntent({ amountCents: r.amount_cents, currency: r.currency, customerId, capture: 'manual', saveCard: true, description: `Ajar ${r.title}`.slice(0, 200),
      metadata: { reference: r.reference, payment_request_id: r.payreq_id, purpose: 'link_charge', request_id: String(fd.get('id') ?? '') }, idempotencyKey: `payreq:${r.payreq_id}` });
    await db.rpc('payreq_attach', { p_id: r.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'That could not be started. Try again in a moment.') }; }
}
