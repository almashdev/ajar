import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { dayRange, money, plural } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { payCart } from '@/server/actions/cart';

// My cart (YP-37): rentals from any lister that are accepted and waiting for payment, paid together in one checkout.
// Requests still waiting for a lister's answer are listed so the renter knows what joins next.
export const metadata = privateMeta('My cart');
export const dynamic = 'force-dynamic';
interface Line { id: string; number: string; title: string; slug: string; start_date: string; end_date: string; units: number; total_cents: number; deposit_cents: number; currency: string; signed: boolean; lister: string }
interface C { on: boolean; max: number; ready: Line[]; waiting: Array<{ id: string; number: string; title: string; start_date: string; end_date: string }> }
export default async function Cart() {
  const a = await requireAccount('/account/cart');
  const c = await api<C>('cart', { account_id: a.id });
  const groups = [...new Set(c.ready.map((l) => l.currency))].map((cur) => ({ cur, lines: c.ready.filter((l) => l.currency === cur) }));
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My cart</h1>
      <p className="muted">Rentals join your cart when the lister accepts your request. Pay for them all at once, even from different listers: you sign each rental&rsquo;s terms, then pay one total. Each rental keeps its own deposit hold and cancellation rules.</p>
      {!c.on ? <p className="note">Paying several rentals together is paused. Pay each from its own rental page.</p> : null}
      {groups.length ? groups.map((g) => {
        const total = g.lines.reduce((s, l) => s + l.total_cents, 0);
        return (
          <section key={g.cur} className="card stack" aria-label={`Rentals in ${g.cur}`} data-testid="cart">
            {groups.length > 1 ? <h2 style={{ marginTop: 0 }}>Priced in {g.cur}</h2> : null}
            <Form action={payCart} submit={`Pay ${money(total, g.cur)} for ${plural(g.lines.length, 'rental')}`} busyText="Starting" className="stack" testId="cart-pay"><input type="hidden" name="currency" value={g.cur} />
              {g.lines.map((l) => <label key={l.id} className="check"><input type="checkbox" name="ids" value={l.id} defaultChecked /> <span><Link href={`/listing/${l.slug}`}>{l.title}</Link> from {l.lister}, {dayRange(l.start_date, l.end_date)}{l.units > 1 ? `, ${l.units} items` : ''}: <strong>{money(l.total_cents, l.currency)}</strong>{l.deposit_cents ? ` (deposit hold ${money(l.deposit_cents, l.currency)})` : ''}</span></label>)}
              {g.lines.length > c.max ? <p className="small">Up to {c.max} rentals go in one payment; untick some and pay them next.</p> : null}
            </Form>
          </section>
        );
      }) : <div className="card"><p>Nothing to pay right now. <Link href="/rent">Find something to rent</Link>.</p></div>}
      {c.waiting.length ? <><h2>Waiting for the lister</h2><ul>{c.waiting.map((w) => <li key={w.id}><Link href={`/account/requests/${w.id}`}>{w.title}</Link>, {dayRange(w.start_date, w.end_date)}</li>)}</ul></> : null}
    </div>
  );
}
