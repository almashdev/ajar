import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { walletPref } from '@/server/actions/money';

// The renter wallet (YP-33): credit from refunds (when the member chose the wallet), gifts and reimbursements, spent
// first at checkout. Every movement is listed.
export const metadata = privateMeta('My wallet');
export const dynamic = 'force-dynamic';
interface W { on: boolean; balance_cents: number; refund_to: 'card' | 'wallet'; entries: Array<{ id: string; amount_cents: number; kind: string; note: string; at: string; request_id: string | null; number: string | null }> }
const KIND: Record<string, string> = { refund: 'Refund', gift: 'Credit from our team', reimbursement: 'Paid back', spent: 'Spent on a rental', returned: 'Back from a cancelled rental', adjust: 'Correction', gift_card: 'Gift card' };
export default async function Wallet() {
  const a = await requireAccount('/account/wallet');
  const w = await api<W>('wallet', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My wallet</h1>
      <div className="card stack" data-testid="wallet">
        <p className="big"><strong>{money(w.balance_cents)}</strong> credit</p>
        <p className="small muted">{w.on ? 'Credit is used first when you pay for a rental, and it does not expire. The card still pays at least a dollar, so it is saved for the deposit hold.' : 'Wallet credit is paused on Ajar for now. Your balance is kept.'}</p>
        <p className="row"><Link className="btn btn--ghost btn--sm ghost sm" href="/account/gift-cards">Gift cards: add a code or buy one</Link></p>
      </div>
      <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="refund-h">
        <h2 id="refund-h" style={{ marginTop: 0 }}>Where refunds go</h2>
        <Form action={walletPref} submit="Save" className="stack" testId="refund-to">
          <label className="check"><input type="radio" name="refund_to" value="card" defaultChecked={w.refund_to === 'card'} /> <span>Back to my card (a few business days)</span></label>
          <label className="check"><input type="radio" name="refund_to" value="wallet" defaultChecked={w.refund_to === 'wallet'} /> <span>Into my wallet (at once, to use on my next rental)</span></label>
        </Form>
      </section>
      <h2>Every movement</h2>
      {w.entries.length ? <table className="table"><thead><tr><th scope="col">Date</th><th scope="col">What</th><th scope="col">Amount</th></tr></thead>
        <tbody>{w.entries.map((e) => <tr key={e.id}><td>{day(e.at)}</td><td>{KIND[e.kind] ?? e.kind}{e.number && e.request_id ? <>: <Link href={`/account/requests/${e.request_id}`}>{e.number}</Link></> : null}<br /><span className="small muted">{e.note}</span></td>
          <td>{e.amount_cents > 0 ? '+' : ''}{money(e.amount_cents)}</td></tr>)}</tbody></table> : <p className="muted">No credit yet. Refunds can come here if you choose the wallet above.</p>}
    </div>
  );
}
