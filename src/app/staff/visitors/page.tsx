import '@almash/kit/lens/lens.css';
import '@almash/kit/live-map/live-map.css';
import { CANADA } from '@almash/kit/live-map';
import { LiveMap } from '@almash/kit/live-map/LiveMap';
import { SIGNAL, sayState } from '@/features/staff/words';
import { LensPanel } from '@almash/kit/lens';
import { liveMap } from '@/server/live-map';
import { asStaff, requireStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface V { visitor: string; events: number; pages: number; last_at: string; last_path: string; came_from: string | null; kinds: string[]; score: number; level: string }
export default async function Visitors() {
  const staff = await requireStaff('/staff/visitors');
  const [rows, now] = await Promise.all([asStaff<V[]>('staff_read', 'visitors'), liveMap.first()]);
  return (
    <>
      <h1>Visitors</h1>
      <LiveMap endpoint="/api/staff/live-map" initial={now} home={CANADA} theme="light" words={{ area: 'Canada', order: 'Rental or sale', leads: 'Leads and rentals' }} />
      <h2>Last 24 hours, by interest</h2>
      <p className="muted">A visitor is a code that changes every day, never an address. A hot visitor raises one alert.</p>
      <Table head={['Visitor', 'Interest', 'Pages', 'Last page', 'Last seen', 'Came from', 'Signals']} empty="No visits recorded in the last day."
        rows={rows.map((v) => [v.visitor, <span key="i" className={`badge ${v.level === 'hot' ? 'warn' : v.level === 'warm' ? 'ok' : ''}`}>{v.level === 'hot' ? 'Hot' : v.level === 'warm' ? 'Warm' : 'Browsing'} {v.score}</span>, v.pages, v.last_path, when(v.last_at), v.came_from ? new URL(v.came_from).host : 'Direct', v.kinds.filter((k) => k !== 'page_view').map((k) => sayState(SIGNAL, k)).join(', ') || 'Browsing'])} />
      {(staff.role === 'admin' || staff.role === 'marketing') && <section aria-labelledby="lens-h"><h2 id="lens-h">Lens</h2><LensPanel admin={staff.role === 'admin'} /></section>}
    </>
  );
}
