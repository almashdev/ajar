import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface V { visitor: string; events: number; pages: number; last_at: string; last_path: string; came_from: string | null; kinds: string[] }
export default async function Visitors() {
  const rows = await asStaff<V[]>('staff_read', 'visitors');
  return (
    <>
      <h1>Visitors, last 24 hours</h1>
      <p className="muted">From our own first-party beacon. A visitor is a code that changes every day, never an address.</p>
      <Table head={['Visitor', 'Pages', 'Last page', 'Last seen', 'Came from', 'Signals']} empty="No visits recorded in the last day."
        rows={rows.map((v) => [v.visitor, v.pages, v.last_path, when(v.last_at), v.came_from ? new URL(v.came_from).host : 'Direct', v.kinds.filter((k) => k !== 'page_view').join(', ') || 'Browsing'])} />
    </>
  );
}
