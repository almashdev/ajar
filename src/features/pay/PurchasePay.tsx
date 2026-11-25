import Link from 'next/link';
import { headers } from 'next/headers';
import { env } from '@/lib/env';
import { money } from '@/lib/format';
import { payments } from '@/integrations/payments';
import { Form } from '@/features/forms/Form';
import { payWithTestCard } from '@/server/actions/pay';
import { StripeCard } from '@/features/pay/StripeCard';
import { ETransferPay } from '@/features/pay/ETransferPay';

// The pay page for something a lister buys from Ajar (an ad balance top-up, a featured placement, a store or lister
// plan): what it is, the price, the card. The same link, card frame and webhook as a rental payment.
export interface PurchaseView { number: string; kind: string; title: string; amount_cents: number; currency: string; status: string; final_sale?: boolean; return_days?: number; subtotal_cents?: number; fee_cents?: number; tax_cents?: number }
const BACK: Record<string, [string, string]> = { ad_topup: ['/account/promote', 'Back to my promotions'], featured: ['/account/promote', 'Back to my promotions'], store_plan: ['/account/store', 'Back to my store'], lister_plan: ['/account/plan', 'Back to my plan'], sale: ['/account/orders', 'Open my orders'] };
export async function PurchasePay({ token, status, intentId, pv }: { token: string; status: string; intentId: string | null; pv: PurchaseView }) {
  const { adapter, mode, provider } = payments();
  const total = money(pv.amount_cents, pv.currency);
  const intent = status === 'open' && intentId ? await adapter.retrieveIntent(intentId).catch(() => null) : null;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const [back, backText] = BACK[pv.kind] ?? ['/account', 'Back to my account'];
  const sale = pv.kind === 'sale';
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>{status === 'paid' ? 'Paid, thank you' : sale ? 'Pay for your order' : 'Pay Ajar'}</h1>
      <div className="card"><dl className="kv"><dt>What</dt><dd>{pv.title}</dd><dt>Reference</dt><dd>{pv.number}</dd>
        {sale && pv.subtotal_cents ? <><dt>Item</dt><dd>{money(pv.subtotal_cents, pv.currency)}</dd><dt>Service fee</dt><dd>{money(pv.fee_cents ?? 0, pv.currency)}</dd>{pv.tax_cents ? <><dt>Tax</dt><dd>{money(pv.tax_cents, pv.currency)}</dd></> : null}</> : null}
        {sale ? <><dt>Returns</dt><dd data-testid="returns">{pv.final_sale ? 'Clearance: final sale, no returns.' : `Send it back within ${pv.return_days ?? 14} days of handover for a full refund.`}</dd></> : null}<dt><strong>Total</strong></dt><dd><strong>{total}</strong></dd></dl></div>
      {status === 'paid' ? <div className="note ok" role="status" data-testid="paid"><p><strong>Paid: {total}.</strong> A receipt is on its way by email.{sale ? ' The seller has been told and will arrange the handover with you through Ajar messages.' : ''}</p><p><Link className="btn" href={back}>{backText}</Link></p></div>
        : status !== 'open' ? <div className="note" role="status"><p>This payment link is no longer open. Start again.</p><p><Link className="btn" href={back}>{backText}</Link></p></div>
        : <>
          <h2>Pay by card</h2>
          {mode === 'fake' ? (
            <div className="card"><Form action={payWithTestCard} submit={`Pay ${total}`} busyText="Paying" testId="pay-form"><input type="hidden" name="token" value={token} />
              <label className="field"><span>Test card</span><select name="card" defaultValue="4242424242424242"><option value="4242424242424242">Visa, approved</option><option value="4000000000000002">Declined</option></select><small>Test mode: no real card is charged.</small></label></Form></div>
          ) : provider === 'helcim' && intent?.clientSecret ? (
            <div className="card"><StripeCard provider="helcim" publishableKey="" clientSecret={intent.clientSecret} token={token} total={total} /></div>
          ) : provider === 'stripe' && env('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY') && intent?.clientSecret ? (
            <div className="card"><StripeCard publishableKey={env('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY')!} clientSecret={intent.clientSecret} token={token} total={total} nonce={nonce} /></div>
          ) : provider === 'off' ? <ETransferPay reference={pv.number} amountCents={pv.amount_cents} currency={pv.currency} what="it" />
          : <p className="note bad" role="alert">The card form could not be shown. Reload the page in a moment.</p>}
          <p className="small muted">Your card details go straight to our payment provider. Ajar never sees or stores the card number.{sale ? '' : ' The card is kept on file for plans that renew each month.'}</p>
        </>}
    </div>
  );
}
