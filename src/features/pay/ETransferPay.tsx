import Link from 'next/link';
import { eTransferSteps } from '@almash/kit/src/payments/etransfer.ts';
import { boot, setting } from '@/server/site';
import { etransferSent } from '@/server/actions/pay';
import { Form } from '@/features/forms/Form';
import { takesETransfer } from '@/features/pay/owed';

// Cards off (the card processor seam, kit payments/provider.ts): the pay page shows how to pay by Interac e-Transfer
// instead of a card form: Ajar's e-Transfer email (Settings: etransfer_email), the reference as the message and the
// exact amount. The payer can say it was sent (a to-do for Finance), and Finance records it on Staff > Money when it
// arrives: that books it like a card payment and the payer is emailed. An amount in another currency cannot be sent that
// way, so the page says to write to us.
export async function ETransferPay({ token, reference, amountCents, currency, what = 'it' }: { token: string; reference: string; amountCents: number; currency?: string; what?: string }) {
  if (!takesETransfer(currency)) return (
    <div className="card stack" data-testid="pay-write"><p><strong>Card payments are paused for a short while.</strong> This amount is not in Canadian dollars, so it cannot be paid by Interac e-Transfer.</p>
      <p><Link href="/contact">Write to us</Link> with {reference} and we send you a way to pay. Nothing has been charged.</p></div>
  );
  const b = await boot();
  const s = eTransferSteps({ email: setting(b, 'etransfer_email', ''), reference, amountCents, currency });
  const help = setting(b, 'support_email', 'help@ajar.rent');
  return (
    <div className="card stack" data-testid="etransfer">
      <p><strong>Card payments are paused for a short while.</strong> Pay {what} by Interac e-Transfer instead.</p>
      {s ? <ol className="stack small">{s.steps.map((x) => <li key={x}>{x}</li>)}</ol>
        : <p className="small">Write to <a href={`mailto:${help}`}>{help}</a> with {reference} and we will send you a way to pay. Nothing has been charged.</p>}
      {s ? <Form action={etransferSent} submit="I sent it" busyText="Telling our team" testId="etransfer-sent"><input type="hidden" name="token" value={token} /></Form> : null}
    </div>
  );
}
