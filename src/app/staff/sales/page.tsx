import Link from 'next/link';
import { plainWords } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';
import { SALE_WORDS, type SaleStatus } from '@/lib/sale';

// Sales (YP-36): every order for an item bought from a lister, newest first. Support, Finance and Admin settle a
// stuck one: refund it in full (the buyer is told) or close it as final when the item was kept.
interface R { id: string; number: string; title: string; slug: string; qty: number; total_cents: number; lister_earnings_cents: number; currency: string; status: SaleStatus; paid_at: string | null; return_until: string | null;
  final_sale: boolean; buyer_email: string; seller_email: string; return_reason: string | null; refunds: Array<{ amount_cents: number; status: string }> }
const FILTERS: Array<[string, string]> = [['', 'All'], ['paid', 'Waiting for handover'], ['return_asked', 'Returns'], ['handed_over', 'Handed over'], ['closed', 'Complete']];
export default async function Sales({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const st = await requireStaff('/staff/sales');
  const sp = await searchParams;
  const status = FILTERS.some(([k]) => k === sp.status) ? sp.status ?? '' : '';
  const d = await asStaff<{ on: boolean; return_days: number; rows: R[]; totals: { paid_30: number; open_returns: number; waiting_handover: number } }>('staff_read', 'sales', { status });
  const can = ['admin', 'finance', 'support'].includes(st.role);
  const settle = d.rows.filter((r) => ['paid', 'handed_over', 'return_asked'].includes(r.status));
  return (<>
    <h1>Sales</h1>
    <p className="muted">Items members bought from listers. {d.on ? `Regular sales can come back within ${d.return_days} days of handover; clearance is final.` : 'Selling is switched off in Settings.'} Paid in the last 30 days: {d.totals.paid_30}. Waiting for handover: {d.totals.waiting_handover}. Returns open: {d.totals.open_returns}.</p>
    <p className="row">{FILTERS.map(([k, l]) => <Link key={k} className={`btn btn--primary btn--sm sm ${k === status ? '' : 'ghost'}`} href={k ? `/staff/sales?status=${k}` : '/staff/sales'}>{l}</Link>)}</p>
    <Table label="Sales" head={['Order', 'Item', 'Status', 'Paid', 'Total', 'Seller keeps', 'Buyer', 'Seller', 'Returns', 'Refunds']} empty="No orders yet."
      ids={d.rows.map((r) => r.id)} rows={d.rows.map((r) => [r.number, `${r.qty > 1 ? `${r.qty} × ` : ''}${r.title}`, SALE_WORDS[r.status] ?? r.status, r.paid_at ? day(r.paid_at) : '', money(r.total_cents, r.currency), money(r.lister_earnings_cents, r.currency), r.buyer_email, r.seller_email,
        r.final_sale ? 'Final sale' : r.return_until ? `Until ${day(r.return_until)}` : '', r.refunds.map((f) => `${money(f.amount_cents, r.currency)}: ${plainWords(f.status).toLowerCase()}`).join(', ')])} />
    {can && settle.length ? <><h2>Settle an order</h2>
      <Do name="sale_resolve" label="Save" confirm="Settle this order now? A refund goes back to the buyer's card." done="Saved. The buyer has been told when a refund was made.">
        <div className="row"><label className="field"><span>Order</span><select name="id">{settle.map((r) => <option key={r.id} value={r.id}>{r.number}: {SALE_WORDS[r.status]}</option>)}</select></label>
          <label className="field"><span>Do</span><select name="what"><option value="refund">Refund in full</option><option value="close">Close as final (item kept)</option></select></label>
          <label className="check"><input type="checkbox" name="restock" /> <span>Put the item back in stock</span></label></div>
        <label className="field"><span>Why (kept in the audit log)</span><input name="note" required minLength={3} maxLength={300} /></label></Do></> : null}
  </>);
}
