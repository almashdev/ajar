'use server';
import { linkTokenHash, newLinkToken } from '@almash/kit/src/payments/paylink.ts';
import { payDb, payments } from '@/integrations/payments';
import { api, said } from '@/lib/db/repo';
import type { Result } from '@/features/forms/Form';
import { withinLimit } from '@/server/account';

/** The Pay button on an invoice: a new payment link for the whole amount, as for every other payment. Whoever has the link may pay; no card is kept. */
export async function payInvoice(fd: FormData): Promise<Result> {
  if (!(await withinLimit('pay', 20, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  const key = String(fd.get('key') ?? '');
  try {
    const { adapter, provider } = payments(); const db = await payDb(), token = newLinkToken();
    const b = await api<{ nothing?: boolean; payreq_id: string; reference: string; amount_cents: number; currency: string }>('invoice_begin', { key, token_sha256: await linkTokenHash(token) });
    if (b.nothing) return { ok: true, go: `/invoice/${key}?paid=1` };
    if (provider === 'off') return { ok: true, go: `/pay/${token}` };
    const intent = await adapter.createIntent({ amountCents: b.amount_cents, currency: b.currency, customerId: '', capture: 'manual', saveCard: false, description: `Ajar invoice ${b.reference}`,
      metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_charge' }, idempotencyKey: `payreq:${b.payreq_id}`, transferGroup: b.reference });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'Payment could not be started. Try again in a moment.') }; }
}
