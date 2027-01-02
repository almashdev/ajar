import { money, plural } from '@/lib/format';
import { Form } from '@/features/forms/Form';
import { buyItem } from '@/server/actions/sale';

// Buy instead of rent (YP-36): the price (with the old price on clearance), what is left, the return rule and a
// buy button. Paying opens the same pay page as every Ajar payment.
export interface Sale { mode: 'sell' | 'both'; price_cents: number; was_cents: number | null; clearance: boolean; left: number; final_sale: boolean; return_days: number }
export function BuyBox({ slug, sale, currency, live, mine, about }: { slug: string; sale: Sale; currency: string; live: boolean; mine: boolean; about: React.ReactNode }) {
  return (
    <div className="card stack" data-testid="buy-box" style={{ marginBottom: 16 }}>
      <p className="row">{sale.clearance ? <span className="badge warn">Clearance</span> : null}<span className="badge">{sale.mode === 'sell' ? 'For sale' : 'Also for sale'}</span></p>
      <p className="price" style={{ fontSize: '1.5rem' }}>{money(sale.price_cents, currency)} <small>to buy</small>{about}</p>
      {sale.was_cents ? <p className="small muted">Was <s>{money(sale.was_cents, currency)}</s>, you save {money(sale.was_cents - sale.price_cents, currency)}</p> : null}
      <p className="small">{sale.final_sale ? 'Final sale: clearance items cannot be returned.' : `Changed your mind? Send it back within ${plural(sale.return_days, 'day')} of handover for a full refund.`}</p>
      {sale.left === 0 ? <p className="note" role="status" data-testid="sold-out">Sold out. Save the listing to see it here when the lister adds more.</p>
        : mine ? <p className="small muted">{plural(sale.left, 'item')} left to sell.</p>
        : live ? (
          <Form action={buyItem} submit={`Buy for ${money(sale.price_cents, currency)}`} busyText="Starting" testId="buy-form"><input type="hidden" name="slug" value={slug} />
            {sale.left > 1 ? <label className="field"><span>How many</span><input type="number" name="qty" min={1} max={Math.min(sale.left, 100)} defaultValue={1} inputMode="numeric" /><small>{sale.left} left.</small></label> : <p className="small muted">The last one.</p>}
          </Form>
        ) : null}
      <p className="small muted">You pay Ajar, by Interac e-Transfer or by card, whichever the payment page offers. The seller hands it over in the pickup area or ships it, and you arrange it through Ajar messages.</p>
    </div>
  );
}
