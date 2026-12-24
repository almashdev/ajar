import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { closedFor, type Overview } from '@/features/staff/ui';
import { TodoTable, type Todo } from '@/features/staff/Todos';
import { roleOpens, shutWords } from '@/features/staff/menu';
import { isMine, nowLines } from '@/features/staff/today';

// Today leads with what waits for this person (by role, most urgent first), then their own to-dos, then the figures.
export default async function Today({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const staff = await requireStaff('/staff'), { closed } = await searchParams;
  const [o, todos] = await Promise.all([asStaff<Overview>('staff_read', 'overview'), asStaff<Todo[]>('staff_read', 'todos')]);
  const shut = closedFor(o), now = nowLines(staff.role, o, shut), mine = todos.filter((t) => isMine(t, staff)), others = todos.length - mine.length;
  const tiles = ([['Live listings', o.listings_live, '/rent'], ['New accounts, 7 days', o.accounts_7d, '/staff/accounts'], ['Visitors, 24 hours', o.visitors_24h, '/staff/visitors']] as Array<[string, number, string]>).filter(([, , href]) => roleOpens(staff.role, href) && !shut(href));
  return (
    <>
      <h1>Today</h1>
      {closed ? <p className="note" role="status" data-testid="desk-closed">{shutWords(closed.slice(0, 120), staff.role)}</p> : null}
      <h2>Needs you now</h2>
      {now.length ? <ul className="desk-now" data-testid="now">{now.map((l) => <li key={l.id}><Link href={l.href} className={l.urgent ? 'urgent' : undefined} data-testid={`now-${l.id}`}><b>{l.n}</b><span>{l.label}<small>{l.hint}</small></span></Link></li>)}</ul>
        : <p className="muted">Nothing waits for you. Good work.</p>}
      <h2>Your to-dos{mine.length ? ` (${mine.length})` : ''}</h2>
      <TodoTable rows={mine} empty="No open to-dos." label="Your to-dos" me={staff.id} />
      {others > 0 ? <p className="small"><Link href="/staff/tasks?role=all">{others === 1 ? '1 more to-do is' : `${others} more to-dos are`} with the rest of the team</Link></p> : null}
      <h2>The business</h2>
      <ul className="statgrid">{tiles.map(([k, v, href]) => <li key={k}><Link className="stat" href={href}><b>{v}</b>{k}</Link></li>)}</ul>
    </>
  );
}
