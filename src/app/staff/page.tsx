import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do, Table, type Overview } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface Todo { id: string; title: string; kind: string; priority: number; url: string | null; created_at: string; assignee: string | null }
export default async function Today() {
  const [o, todos] = await Promise.all([asStaff<Overview>('staff_read', 'overview'), asStaff<Todo[]>('staff_read', 'todos')]);
  const tiles: Array<[string, number, string, boolean?]> = [['Requests waiting', o.requests_new, '/staff/requests', true], ['Accepted, to confirm', o.requests_accepted, '/staff/requests?status=accepted', true], ['Listings to review', o.listings_review, '/staff/listings', true],
    ['Lister profiles', o.listers_pending, '/staff/listers', true], ['New leads', o.leads_new, '/staff/leads', true], ['Unread alerts', o.alerts_unread, '/staff/alerts', true], ['Live listings', o.listings_live, '/rent'], ['New accounts, 7 days', o.accounts_7d, '/staff/accounts'], ['Visitors, 24 hours', o.visitors_24h, '/staff/visitors']];
  return (
    <>
      <h1>Today</h1>
      <ul className="statgrid">{tiles.map(([k, v, href, hot]) => <li key={k}><Link className={`stat ${hot && v > 0 ? 'hot' : ''}`} href={href}><b>{v}</b>{k}</Link></li>)}</ul>
      <h2>To-dos</h2>
      <Table head={['To-do', 'Opened', 'Owner', '']} empty="No open to-dos."
        rows={todos.map((t) => [t.url ? <Link key="t" href={t.url}>{t.title}</Link> : t.title, when(t.created_at), t.assignee ?? 'Unassigned',
          t.kind === 'task' ? <Do key="d" name="todo_close" values={{ id: t.id }} label="Done" /> : <Do key="s" name="todo_snooze" values={{ id: t.id, days: '1' }} label="Snooze a day" variant="ghost sm" />])} />
    </>
  );
}
