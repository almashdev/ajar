import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import { TodayHero } from '@almash/kit/ui/today';
import '@almash/kit/ui/today.css';
import { asStaff, requireStaff } from '@/server/staff';
import { closedFor, type Overview } from '@/features/staff/ui';
import { TodoRows, type Todo } from '@/features/staff/Todos';
import { deskOf, roleOpens, shutWords } from '@/features/staff/menu';
import { isMine, nowLines } from '@/features/staff/today';

// a read that fails leaves the page up and says so; a redirect (signed out, desk closed) still happens
const read = <T,>(p: Promise<T>): Promise<T | null> => p.catch((e: unknown) => { unstable_rethrow(e); console.error(`[page] Today could not load: ${e instanceof Error ? e.name : 'error'}`); return null; });
// the buttons under the greeting: what each role opens most
const ACTIONS: Record<string, string[]> = {
  admin: ['/staff/requests', '/staff/inbox', '/staff/book'], support: ['/staff/inbox', '/staff/requests', '/staff/book'], trust_safety: ['/staff/id-checks', '/staff/claims', '/staff/inbox'],
  finance: ['/staff/money', '/staff/deposits', '/staff/requests'], marketing: ['/staff/leads', '/staff/visitors', '/staff/book']
};
const ICON = {
  todos: 'M4 6l2 2 3-3M12 6h8M4 13l2 2 3-3M12 13h8M12 19h8', listings: 'M3 11l8-8h9v9l-8 8zM16 8h.01', accounts: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M19 8v6M22 11h-6', visitors: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6z'
};
const icon = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

// Today leads with what waits for this person (by role, most urgent first), then their own to-dos; the figures sit in the head.
export default async function Today({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const staff = await requireStaff('/staff'), { closed } = await searchParams;
  const [o, todos] = await Promise.all([read(asStaff<Overview>('staff_read', 'overview')), read(asStaff<Todo[]>('staff_read', 'todos'))]);
  const shut = closedFor(o ?? {}), open = (href: string) => roleOpens(staff.role, href) && !shut(href);
  const now = o ? nowLines(staff.role, o, shut) : [], mine = (todos ?? []).filter((t) => isMine(t, staff)), others = (todos?.length ?? 0) - mine.length;
  const things = now.reduce((n, l) => n + l.n, 0), urgent = mine.filter((t) => t.priority === 1).length;
  const at = (x: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', ...x }).format(new Date()), hour = Number(at({ hour: 'numeric', hourCycle: 'h23' }));
  const tiles = [
    ...(todos ? [{ label: 'Your to-dos', value: mine.length, href: '#todos', icon: icon(ICON.todos), urgent: urgent > 0, note: urgent ? `${urgent} urgent` : undefined }] : []),
    ...(o ? [{ label: 'Live listings', value: o.listings_live, href: '/rent', icon: icon(ICON.listings) }, { label: 'New accounts, 7 days', value: o.accounts_7d, href: '/staff/accounts', icon: icon(ICON.accounts) },
      { label: 'Visitors, 24 hours', value: o.visitors_24h, href: '/staff/visitors', icon: icon(ICON.visitors) }].filter((t) => open(t.href)) : [])
  ];
  const lead = !o || !todos ? 'Some of today did not load. Open the page again in a moment.'
    : things ? `${things === 1 ? '1 thing needs' : `${things} things need`} you. The most urgent comes first.`
      : mine.length ? `Nothing is waiting in the queues. You have ${mine.length === 1 ? '1 to-do' : `${mine.length} to-dos`}.` : 'All clear. Nothing waits for you.';
  return (
    <>
      {closed ? <p className="note" role="status" data-testid="desk-closed">{shutWords(closed.slice(0, 120), staff.role)}</p> : null}
      <TodayHero link={Link} eyebrow={at({ weekday: 'long', month: 'long', day: 'numeric' })} title={`Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}`} lead={lead}
        actions={(ACTIONS[staff.role] ?? []).filter(open).map((href) => ({ href, label: deskOf(href)!.label }))} tiles={tiles} />
      {now.length ? <>
        <h2>Needs you now</h2>
        <ul className="today-rows card today-list" data-testid="now">{now.map((l) => <li key={l.id} className={`today-row${l.urgent ? ' urgent' : ''}`}>
          <div className="today-row__main"><Link href={l.href} className="today-row__open" data-testid={`now-${l.id}`}><b>{l.n}</b> {l.label}</Link><p className="small muted">{l.hint}</p></div></li>)}</ul>
      </> : null}
      <h2 id="todos">Your to-dos{mine.length ? ` (${mine.length})` : ''}</h2>
      {todos ? <TodoRows rows={mine} empty="No open to-dos." me={staff.id} /> : <p className="note" role="status">Your to-dos did not load this time.</p>}
      {others > 0 ? <p><Link className="btn ghost sm" href="/staff/tasks?role=all">{others === 1 ? '1 more to-do is' : `${others} more to-dos are`} with the rest of the team</Link></p> : null}
    </>
  );
}
