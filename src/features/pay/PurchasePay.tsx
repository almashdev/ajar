import Link from 'next/link';
import { env } from '@/lib/env';
import { money } from '@/lib/format';
import type { PayLinkNow } from '@almash/kit/src/payments/flows.ts';
import { payments } from '@/integrations/payments';
import { Form } from '@/features/forms/Form';
import { payWithTestCard } from '@/server/actions/pay';
import { AirwallexCard } from '@/features/pay/AirwallexCard';
import { ETransferPay } from '@/features/pay/ETransferPay';
import { takesETransfer } from '@/features/pay/owed';

// The pay page for something a lister buys from Ajar (an ad balance top-up, a featured placement, a store or lister
// plan): what it is, the price, the card. The same link, card frame and webhook as a rental payment.
export interface PurchaseView { number: string; kind: string; title: string; amount_cents: number; currency: string; status: string; final_sale?: boolean; return_days?: number; subtotal_cents?: number; fee_cents?: number; tax_cents?: number;
  /** kind 'invoice': where the invoice is */ back?: string; /** kind 'owed': one open amount of a rental (still to pay); 'tip': a tip after it */ request_id?: string | null; still_cents?: number; sent?: boolean }
const BACK: Record<string, [string, string]> = { ad_topup: ['/account/promote', 'Back to my promotions'], featured: ['/account/promote', 'Back to my promotions'], store_plan: ['/account/store', 'Back to my store'], lister_plan: ['/account/plan', 'Back to my plan'], gift_card: ['/account/gift-cards', 'See my gift cards'], sale: ['/account/orders', 'Open my orders'] };
export async function PurchasePay({ token, status, now, pv }: { token: string; status: string; now: PayLinkNow; pv: PurchaseView }) {
  const { mode, provider } = payments();
  const total = money(pv.amount_cents, pv.currency);
  const owed = pv.kind === 'owed', tip = pv.kind === 'tip';
  const [back, backText] = owed && !pv.request_id ? BACK.sale! : owed ? [`/account/requests/${pv.request_id}${status === 'paid' || !pv.still_cents ? '' : '#owed'}`, 'Open my rental'] : pv.back ? [pv.back, 'Open the invoice'] : tip && pv.request_id ? [`/account/requests/${pv.request_id}#tip`, 'Open my rental'] : BACK[pv.kind] ?? ['/account', 'Back to my account'];
  const sale = pv.kind === 'sale';
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>{status === 'paid' ? 'Paid, thank you' : sale ? 'Pay for your order' : owed ? 'Pay what is left' : pv.kind === 'invoice' ? 'Pay the invoice' : tip ? 'Tip the lister' : 'Pay Ajar'}</h1>
      <div className="card"><dl className="kv"><dt>What</dt><dd>{pv.title}</dd><dt>Reference</dt><dd>{pv.number}</dd>
        {sale && pv.subtotal_cents ? <><dt>Item</dt><dd>{money(pv.subtotal_cents, pv.currency)}</dd><dt>Service fee</dt><dd>{money(pv.fee_cents ?? 0, pv.currency)}</dd>{pv.tax_cents ? <><dt>Tax</dt><dd>{money(pv.tax_cents, pv.currency)}</dd></> : null}</> : null}
        {sale ? <><dt>Returns</dt><dd data-testid="returns">{pv.final_sale ? 'Clearance: final sale, no returns.' : `Send it back within ${pv.return_days ?? 14} days of handover for a full refund.`}</dd></> : null}<dt><strong>Total</strong></dt><dd><strong>{total}</strong></dd></dl></div>
      {status === 'paid' ? <div className="note ok" role="status" data-testid="paid"><p><strong>Paid: {total}.</strong> A receipt is on its way by email.{sale ? ' The seller has been told and will arrange the handover with you through Ajar messages.' : pv.kind === 'gift_card' ? ' The code goes to them by email on the day you chose.' : tip ? ' All of it goes to the lister.' : ''}</p><p><Link className="btn btn--primary" href={back}>{backText}</Link></p></div>
        : status !== 'open' ? <div className="note" role="status"><p>{owed ? (pv.still_cents ? `This payment link has closed, because a newer one was opened or the amount changed. ${money(pv.still_cents, pv.currency)} is still to pay.` : 'Nothing is left to pay here. Your rental page shows what was paid.') : 'This payment link is no longer open. Start again.'}</p><p><Link className="btn btn--primary" href={back}>{backText}</Link></p></div>
        : <>
          <h2>{provider !== 'off' ? 'Pay by card' : takesETransfer(pv.currency) ? 'Pay by Interac e-Transfer' : 'How to pay'}</h2>
          {mode === 'fake' ? (
            <div className="card"><Form action={payWithTestCard} submit={`Pay ${total}`} busyText="Paying" testId="pay-form"><input type="hidden" name="token" value={token} />
              <label className="field"><span>Test card</span><select name="card" defaultValue="4242424242424242"><option value="4242424242424242">Visa, approved</option><option value="4000000000000002">Declined</option></select><small>Test mode: no real card is charged.</small></label></Form></div>
          ) : now.checking ? <p className="note" role="status">Your payment is being checked. Please do not pay again. We email you when it is done.</p>
          : provider === 'airwallex' && now.intent?.clientSecret ? (
            <div className="card"><AirwallexCard checkoutToken={now.intent.clientSecret} token={token} total={total} /></div>
          ) : pv.sent ? <p className="note ok" role="status">You told us your e-Transfer is on its way. We email you when it arrives.</p>
          : provider === 'off' ? <ETransferPay token={token} reference={pv.number} amountCents={pv.amount_cents} currency={pv.currency} what="it" />
          : <p className="note bad" role="alert">The card form could not be shown. Reload the page in a moment.</p>}
          {provider === 'off' ? null : <p className="small muted">Your card details go straight to our payment provider. Ajar never sees or stores the card number.{owed || tip ? ' The card is kept on file for this rental.' : sale || pv.kind === 'gift_card' || pv.kind === 'invoice' ? '' : ' The card is kept on file for plans that renew each month.'}</p>}
        </>}
    </div>
  );
}
