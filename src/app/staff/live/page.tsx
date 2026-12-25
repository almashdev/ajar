import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { dayRange } from '@/lib/format';

interface R { id: string; number: string; status: string; start_date: string; end_date: string; listing: string; renter: string; lister: string }
interface Live { out_now: R[]; late: R[]; pickups: R[]; returns_today: R[] }
const head = ['Request', 'Item', 'Renter', 'Lister', 'Dates'];
const rows = (l: R[]) => l.map((r) => [<Link key="r" href={`/staff/requests/${r.id}`}>{r.number}</Link>, r.listing, r.renter, r.lister, dayRange(r.start_date, r.end_date)]);
// What is happening today: late returns first, then pickups, returns due and everything out now. Refreshes with the page.
export default async function LivePage() {
  const l = await asStaff<Live>('staff_read', 'live');
  return (
    <>
      <h1>Pickups and returns</h1>
      <h2>Late ({l.late.length})</h2><Table head={head} rows={rows(l.late)} empty="Nothing is late." label="Late rentals" />
      <h2>Pickups today and tomorrow ({l.pickups.length})</h2><Table head={head} rows={rows(l.pickups)} empty="No pickups." label="Pickups" />
      <h2>Returns due today ({l.returns_today.length})</h2><Table head={head} rows={rows(l.returns_today)} empty="No returns due today." label="Returns today" />
      <h2>Out now ({l.out_now.length})</h2><Table head={head} rows={rows(l.out_now)} empty="Nothing is out." label="Out now" />
    </>
  );
}
