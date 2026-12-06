import { eTransferSteps } from '@almash/kit/src/payments/etransfer.ts';
import { boot, setting } from '@/server/site';

// Cards off (the card processor seam, kit payments/provider.ts): the pay page shows how to pay by Interac e-Transfer
// instead of a card form: Ajar's e-Transfer email (Settings: etransfer_email), the reference as the message and the
// exact amount. Finance records it when it arrives (Money > Record a payment), and the renter is emailed.
export async function ETransferPay({ reference, amountCents, currency, what = 'it' }: { reference: string; amountCents: number; currency?: string; what?: string }) {
  const b = await boot();
  const s = eTransferSteps({ email: setting(b, 'etransfer_email', ''), reference, amountCents, currency });
  const help = setting(b, 'support_email', 'help@ajar.rent');
  return (
    <div className="card stack" data-testid="etransfer">
      <p><strong>Card payments are paused for a short while.</strong> Pay {what} by Interac e-Transfer instead.</p>
      {s ? <ol className="stack small">{s.steps.map((x) => <li key={x}>{x}</li>)}</ol>
        : <p className="small">Write to <a href={`mailto:${help}`}>{help}</a> with {reference} and we will send you a way to pay. Nothing has been charged.</p>}
    </div>
  );
}
