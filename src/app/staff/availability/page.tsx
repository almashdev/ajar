import { todayIso } from '@/lib/dates';
import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { said } from '@/lib/db/repo';
import { Table } from '@/features/staff/ui';
import { day, money, perDay } from '@/lib/format';

// Which items are available (ported in shape from the reference platform's release 44 availability view): pick a pickup and a
// return; every live listing says Available or Not available with the reason and when it is available next for the same length. The
// rule is the rentals' own (units free, blocks, closed days). No renter is named. Every staff role and Admin get it.
interface Row { id: string; slug: string; title: string; category: string | null; place: string | null; units: number; price_day_cents: number | null; free: boolean; free_units: number; reason: string | null; next_free: string | null }
const WHY: Record<string, string> = { booked: 'Booked', blocked: 'Blocked by the lister', closed: 'Closed on one of those days', not_yet: 'Not available yet', still_out: 'Still out: mark that rental returned first' };
const today = () => todayIso();

export default async function Availability({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; category?: string; max_day?: string }> }) {
  await requireStaff('/staff/availability');
  const sp = await searchParams;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : today();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to! : from;
  let rows: Row[] = []; let problem = '';
  try { rows = await asStaff<Row[]>('staff_read', 'availability', { from, to, category: sp.category ?? '', max_day: sp.max_day ?? '' }); } catch (e) { problem = said(e); }
  const free = rows.filter((r) => r.free).length;
  return (
    <>
      <h1>Which items are available</h1>
      <form className="form row" method="get" aria-label="Dates">
        <label className="field"><span>Pickup</span><input type="date" name="from" defaultValue={from} required /></label>
        <label className="field"><span>Return</span><input type="date" name="to" defaultValue={to} required /></label>
        <label className="field"><span>Category (optional)</span><input name="category" defaultValue={sp.category ?? ''} /></label>
        <label className="field"><span>Highest price a day (optional)</span><input name="max_day" inputMode="decimal" defaultValue={sp.max_day ?? ''} /></label>
        <button className="btn btn--primary btn--sm sm">Show</button>
      </form>
      {problem ? <p className="note bad" role="alert">{problem}</p> : <p className="small muted" data-testid="availability-count">{free} of {rows.length} live listings are available from {day(from)} to {day(to)}.</p>}
      <Table head={['Listing', 'Price a day', 'Available', 'Why not', 'Available next']} empty="No live listings match."
        rows={rows.map((r) => [<Link key="l" href={`/listing/${r.slug}`}>{r.title}</Link>, r.category === 'stays' ? perDay(r.price_day_cents, r.category) : money(r.price_day_cents), r.free ? `Available (${r.free_units} of ${r.units})` : 'Not available',
          r.reason ? WHY[r.reason] ?? r.reason : '', r.next_free ? day(r.next_free) : r.free ? '' : 'Not in the next 90 days'])} />
    </>
  );
}
