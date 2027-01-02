import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';
import { monthName } from '@/features/money/words';

// The monthly statement of each lister (0290): drafted from the same rentals, fees and payouts as their balance, checked by a person, then sent.
export const dynamic = 'force-dynamic';
interface ByHand { id: string; item: string; rental: string; request_id: string; lister: string; account_id: string; cents: number; currency: string; since: string; wait: boolean }
interface D { on: boolean; last_month: string; today: string; by_hand: ByHand[]; rows: Array<{ id: string; month: string; lister: string; account_id: string; currency: string; status: 'draft' | 'sent'; carried_cents: number; net_cents: number; sent_at: string | null; waiting_cents: number }> }
export default async function Statements() {
  await requireStaff('/staff/statements');
  const d = await asStaff<D>('staff_read', 'statements');
  const drafts = [...new Set(d.rows.filter((r) => r.status === 'draft').map((r) => r.month))];
  return (<>
    <h1>Lister statements</h1>
    <p className="muted">One statement a month for each lister: what was open, what they earned, what we paid out and what is open now. Nothing is sent before you approve it, and no money moves here.</p>
    {d.by_hand.length ? <section id="by-hand" data-testid="by-hand"><h2>Pay these by hand</h2>
      <p className="small muted">The customer paid a late charge or extra days after the lister was paid out. Pay the lister at the bank, then record it here. This is a record only: no money moves.</p>
      <Table label="Pay these by hand" head={['For', 'Lister', 'Amount', 'Since', '']} ids={d.by_hand.map((h, i) => d.by_hand.findIndex((x) => x.item === h.item) === i ? h.item : h.id)} rows={d.by_hand.map((h) => [<span key="f">{h.item}<br /><Link className="small" href={`/staff/requests/${h.request_id}`}>Rental {h.rental}</Link></span>, <Link key="l" href={`/staff/accounts/${h.account_id}`}>{h.lister}</Link>, money(h.cents, h.currency), day(h.since),
        h.wait ? "Wait: the customer's payment was taken back. Settle that on Money first." : <Do key="p" name="statement_do" values={{ do: 'paid', id: h.id }} label="I paid it" variant="ghost sm" confirm={`Did you pay ${h.lister} ${money(h.cents, h.currency)}?`} done="Recorded. It is on their next statement.">
          <div className="grid2"><label className="field"><span>Day you paid it</span><input type="date" name="day" required defaultValue={d.today} min={h.since} max={d.today} /></label><label className="field"><span>Reference of your payment</span><input name="bank_ref" required minLength={2} maxLength={80} autoComplete="off" /></label></div></Do>])} /></section> : null}
    <h2>Draft a month</h2>
    <Do name="statement_do" values={{ do: 'draft' }} label="Draft the statements" done="Drafted. Check them below."><div className="row"><label className="field"><span>Month</span><input type="month" name="month" required defaultValue={d.last_month.slice(0, 7)} max={d.last_month.slice(0, 7)} /></label></div>
      <p className="small muted">{d.on ? 'Last month is also drafted by itself, and Finance gets a to do.' : 'An Admin can have last month drafted by itself in Settings, under Payouts.'} A month waits until the one before it is sent. Draft a month again to take in what changed.</p></Do>
    {drafts.map((m) => <Do key={m} name="statement_do" values={{ do: 'send_all', month: m.slice(0, 7) }} label={`Approve and send all drafts of ${monthName(m)}`} variant="ghost sm" confirm="Did you check them? Each lister gets an email now." done="Sent. Each lister has an email with a link to the statement." />)}
    <h2>All statements</h2>
    <Table label="Statements" head={['Lister', 'Month', 'Before', 'Now open', 'Not collected', 'State']} empty="No statements yet." ids={d.rows.map((r) => r.id)} rows={d.rows.map((r) => [<Link key="l" href={`/staff/statements/${r.id}`}>{r.lister}</Link>, monthName(r.month), money(r.carried_cents, r.currency), money(r.net_cents, r.currency), r.waiting_cents ? money(r.waiting_cents, r.currency) : '',
      <span key="s" className={`badge ${r.status === 'sent' ? 'ok' : ''}`}>{r.sent_at ? `Sent ${day(r.sent_at)}` : 'Draft'}</span>])} />
  </>);
}
