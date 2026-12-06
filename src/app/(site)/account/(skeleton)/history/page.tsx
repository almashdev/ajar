import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';

// The lister's rental history (ported in shape from the reference platform's release 44 owner rental history): every
// rental on your listings, oldest or newest first, one listing or all, with what you earn. Only what a lister may see:
// never the renter's details, payments, deposits or notes. A cancelled rental is listed only when a charge was kept.
export const metadata = privateMeta('Rental history');
interface H { count: number; days: number; earnings_cents: number; listings: Array<{ id: string; title: string }>;
  rows: Array<{ id: string; number: string; title: string; start_date: string; end_date: string; days: number; earnings_cents: number; status: string }> }
const STATUS: Record<string, string> = { upcoming: 'Upcoming', on_rent: 'On rent', completed: 'Completed', cancelled_kept: 'Cancelled, charge kept' };

export default async function History({ searchParams }: { searchParams: Promise<{ listing?: string; order?: string; page?: string }> }) {
  const a = await requireAccount('/account/history');
  const sp = await searchParams;
  const listing = /^[0-9a-f-]{36}$/.test(sp.listing ?? '') ? sp.listing! : '';
  const order = sp.order === 'newest' ? 'newest' : 'oldest';
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));
  const h = await api<H>('rental_history', { account_id: a.id, ...(listing ? { listing_id: listing } : {}), order, page });
  const q = (o: Record<string, string>) => `/account/history?${new URLSearchParams({ ...(listing ? { listing } : {}), order, ...o })}`;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Rental history</h1>
      <ul className="stats" data-testid="history-totals"><li><strong>{h.count}</strong> rentals</li><li><strong>{h.days}</strong> rental days</li><li><strong>{money(h.earnings_cents)}</strong> you earn</li></ul>
      <form className="form row" method="get" aria-label="Filter">
        <label className="field"><span>Listing</span><select name="listing" defaultValue={listing}><option value="">All listings</option>{h.listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
        <label className="field"><span>Order</span><select name="order" defaultValue={order}><option value="oldest">Oldest first</option><option value="newest">Newest first</option></select></label>
        <button className="btn btn--primary btn--sm sm">Show</button>
      </form>
      {h.rows.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Rental history"><table className="tbl"><thead><tr><th scope="col">Rental</th><th scope="col">Item</th><th scope="col">Pickup</th><th scope="col">Return</th><th scope="col">Days</th><th scope="col">Status</th><th scope="col">You earn</th></tr></thead><tbody>
        {h.rows.map((r) => <tr key={r.id}><td>{r.number}</td><td>{r.title}</td><td>{day(r.start_date)}</td><td>{day(r.end_date)}</td><td>{r.days}</td><td>{STATUS[r.status] ?? r.status}</td><td>{money(r.earnings_cents)}</td></tr>)}</tbody></table></div>
        : <p className="muted">No rentals on your listings yet.</p>}
      <p className="row">{page > 1 ? <Link href={q({ page: String(page - 1) })}>Previous 50</Link> : null}{h.rows.length === 50 ? <Link href={q({ page: String(page + 1) })}>Next 50</Link> : null}</p>
    </div>
  );
}
