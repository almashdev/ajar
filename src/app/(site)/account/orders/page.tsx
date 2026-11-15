import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money, when } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { saleAct } from '@/server/actions/sale';
import { SALE_WORDS, saleActions, type SaleStatus } from '@/lib/sale';

// Orders (YP-36): what I bought and what I sold. Each order shows its stage, the return window, the messages between
// buyer and seller (contact details masked) and the next step for my side.
export const metadata = privateMeta('My orders');
export const dynamic = 'force-dynamic';
interface O { id: string; number: string; title: string; slug: string; qty: number; total_cents: number; subtotal_cents: number; commission_cents: number; lister_earnings_cents: number; currency: string; status: SaleStatus;
  final_sale: boolean; return_until: string | null; paid_at: string | null; handed_at: string | null; tracking: string | null; return_reason: string | null; place: string | null; buyer: string; lister: string;
  messages: Array<{ by: 'buyer' | 'seller'; body: string; at: string }> }
function Order({ o, side, days }: { o: O; side: 'buyer' | 'seller'; days: number }) {
  const acts = saleActions(o, side, days);
  const hidden = (what: string) => <><input type="hidden" name="id" value={o.id} /><input type="hidden" name="what" value={what} /></>;
  return (
    <li className="card stack" data-testid={`order-${o.number}`}>
      <p className="row"><strong><Link href={`/listing/${o.slug}`}>{o.qty > 1 ? `${o.qty} × ` : ''}{o.title}</Link></strong><span className="badge">{SALE_WORDS[o.status]}</span></p>
      <dl className="kv"><dt>Order</dt><dd>{o.number}{o.paid_at ? `, paid ${day(o.paid_at)}` : ''}</dd>
        {side === 'buyer' ? <><dt>Paid</dt><dd>{money(o.total_cents, o.currency)}</dd><dt>Seller</dt><dd>{o.lister}{o.place ? `, ${o.place}` : ''}</dd></>
          : <><dt>Sale</dt><dd>{money(o.subtotal_cents, o.currency)}</dd><dt>Ajar commission</dt><dd>{money(o.commission_cents, o.currency)}</dd><dt>You keep</dt><dd>{money(o.lister_earnings_cents, o.currency)}</dd><dt>Buyer</dt><dd>{o.buyer}</dd></>}
        {o.tracking ? <><dt>Handover note</dt><dd>{o.tracking}</dd></> : null}
        <dt>Returns</dt><dd>{o.final_sale ? 'Final sale' : o.return_until ? `Until ${day(o.return_until)}` : 'Open for the return days once handed over'}</dd>
        {o.return_reason ? <><dt>Return reason</dt><dd>{o.return_reason}</dd></> : null}</dl>
      {acts.includes('handed') ? <Form action={saleAct} submit="Mark handed over" busyText="Saving" testId="sale-handed">{hidden('handed')}<label className="field"><span>Note for the buyer (optional)</span><input name="text" maxLength={200} placeholder="Shipped with tracking number, or picked up in person" /></label></Form> : null}
      {acts.includes('received') ? <Form action={saleAct} submit="It came back: refund the buyer" busyText="Saving" confirm="Refund the buyer in full and put the item back in stock?" testId="sale-received">{hidden('received')}</Form> : null}
      {acts.includes('return') ? <Form action={saleAct} submit="Ask to return it" busyText="Asking" testId="sale-return">{hidden('return')}<label className="field"><span>Why are you sending it back?</span><input name="text" minLength={5} maxLength={500} required /></label></Form> : null}
      {acts.includes('cancel') ? <Form action={saleAct} submit="Cancel the order" variant="ghost" busyText="Cancelling" confirm="Cancel this order? The buyer gets a full refund." testId="sale-cancel">{hidden('cancel')}{side === 'seller' ? <label className="field"><span>Reason (the buyer sees it)</span><input name="text" maxLength={300} /></label> : null}</Form> : null}
      {o.messages.length ? <ul className="thread">{o.messages.map((m, i) => <li key={i}><small>{m.by === side ? 'You' : m.by === 'buyer' ? o.buyer : o.lister} · {when(m.at)}</small><p>{m.body}</p></li>)}</ul> : null}
      {acts.includes('message') ? <Form action={saleAct} submit="Send" variant="ghost sm" busyText="Sending" testId="sale-message">{hidden('message')}<label className="field"><span>Message the {side === 'buyer' ? 'seller' : 'buyer'}</span><textarea name="text" rows={2} maxLength={2000} required /><small>Phone numbers and emails are hidden. Agree the handover time and place here.</small></label></Form> : null}
    </li>
  );
}
export default async function Orders() {
  const a = await requireAccount('/account/orders');
  const d = await api<{ bought: O[]; sold: O[]; handover_days: number }>('sale_mine', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My orders</h1>
      <p className="muted">Items you bought from listers, and items you sold. Sellers hand over within {d.handover_days} days; after that a buyer may cancel for a full refund.</p>
      <h2>Bought</h2>
      {d.bought.length ? <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>{d.bought.map((o) => <Order key={o.id} o={o} side="buyer" days={d.handover_days} />)}</ul>
        : <p>Nothing bought yet. <Link href="/buy">See items for sale</Link>.</p>}
      <h2>Sold</h2>
      {d.sold.length ? <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>{d.sold.map((o) => <Order key={o.id} o={o} side="seller" days={d.handover_days} />)}</ul>
        : <p>No sales yet. Turn on selling in any of your listings, under &ldquo;Sell this item&rdquo;.</p>}
    </div>
  );
}
