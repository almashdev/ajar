import '@almash/kit/lens/lens.css';
import { SIGNAL, sayState } from '@/features/staff/words';
import { LensPanel } from '@almash/kit/lens';
import { asStaff, requireStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface V { visitor: string; events: number; pages: number; last_at: string; last_path: string; came_from: string | null; kinds: string[]; score: number; level: string }
export default async function Visitors() {
  const staff = await requireStaff('/staff/visitors');
  const rows = await asStaff<V[]>('staff_read', 'visitors');
  return (
    <>
      <h1>Visitors, last 24 hours</h1>
      <p className="muted">From our own first-party beacon. A visitor is a code that changes every day, never an address. Interest is a score from what they did; a hot visitor raises one alert.</p>
      <Table head={['Visitor', 'Interest', 'Pages', 'Last page', 'Last seen', 'Came from', 'Signals']} empty="No visits recorded in the last day."
        rows={rows.map((v) => [v.visitor, <span key="i" className={`badge ${v.level === 'hot' ? 'warn' : v.level === 'warm' ? 'ok' : ''}`}>{v.level === 'hot' ? 'Hot' : v.level === 'warm' ? 'Warm' : 'Browsing'} {v.score}</span>, v.pages, v.last_path, when(v.last_at), v.came_from ? new URL(v.came_from).host : 'Direct', v.kinds.filter((k) => k !== 'page_view').map((k) => sayState(SIGNAL, k)).join(', ') || 'Browsing'])} />
      {(staff.role === 'admin' || staff.role === 'marketing') && <section aria-labelledby="lens-h"><h2 id="lens-h">Lens</h2><LensPanel admin={staff.role === 'admin'} /></section>}
    </>
  );
}
