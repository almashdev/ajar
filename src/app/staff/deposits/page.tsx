import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';

interface D { id: string; number: string; status: string; end_date: string; listing: string; deposit_cents: number; hold: string | null; deposit_error: string | null; ready: boolean; open_claims: number }
// Deposit holds still on a renter's card, and holds that failed. Ready: the item is back and nothing is open. Finance releases from the request page.
export default async function Deposits() {
  const rows = await asStaff<D[]>('staff_read', 'deposits');
  return (
    <>
      <h1>Deposits</h1>
      <p className="muted">A hold is not money received. Open the request to release a ready one.</p>
      <Table head={['Last day', 'Request', 'Item', 'Hold', 'Claims', 'State']} empty="No deposit holds are open." label="Deposits"
        rows={rows.map((d) => [day(d.end_date), <Link key="r" href={`/staff/requests/${d.id}`}>{d.number}</Link>, d.listing, money(d.deposit_cents), d.open_claims > 0 ? <span key="c" className="badge warn">{d.open_claims} open</span> : 'None open',
          d.deposit_error ? <span key="e" className="badge bad">Hold failed</span> : d.ready && d.open_claims === 0 ? <span key="s" className="badge">Ready to release</span> : <span key="s" className="small muted">{d.status === 'active' ? 'Still out' : 'Waiting'}</span>])} />
    </>
  );
}
