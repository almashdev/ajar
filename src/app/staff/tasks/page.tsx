import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { TodoTable, type Todo } from '@/features/staff/Todos';
import { ROLE_NAME } from '@/features/staff/menu';
import { isMine } from '@/features/staff/today';

// Every open to-do, urgent first. "Mine" is the person's own, their role's and those for anyone; "Everyone" is grouped by role.
export default async function Tasks({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const staff = await requireStaff('/staff/tasks');
  const everyone = (await searchParams).role === 'all';
  const all = await asStaff<Todo[]>('staff_read', 'todos'), mine = all.filter((t) => isMine(t, staff)), open = everyone ? all : mine;
  const groups = everyone ? [...new Set(open.map((t) => t.role ?? 'any'))] : ['mine'];
  return (
    <>
      <h1>Tasks</h1>
      <ul className="chips"><li><Link href="/staff/tasks" aria-current={everyone ? undefined : 'page'}>Mine ({mine.length})</Link></li><li><Link href="/staff/tasks?role=all" aria-current={everyone ? 'page' : undefined}>Everyone ({all.length})</Link></li></ul>
      {open.length === 0 ? <p className="muted">No open tasks. Good work.</p> : groups.map((g) => {
        const rows = everyone ? open.filter((t) => (t.role ?? 'any') === g) : open;
        return <section key={g}>{everyone ? <h2>{g === 'any' ? 'Anyone' : (ROLE_NAME[g] ?? g)} ({rows.length})</h2> : null}<TodoTable rows={rows} empty="No open tasks." label={everyone ? `Tasks for ${ROLE_NAME[g] ?? 'anyone'}` : 'My tasks'} me={staff.id} /></section>;
      })}
    </>
  );
}
