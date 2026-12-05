import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface T { id: string; title: string; kind: string; priority: number; due: string | null; url: string | null; role: string | null; created_at: string; snoozed_until: string | null; assignee: string | null }
const ROLE: Record<string, string> = { admin: 'Admin', support: 'Support', trust_safety: 'Trust and Safety', finance: 'Finance', marketing: 'Marketing' };
// Every open task, urgent first, grouped by who should do it. Mine and my role first; "Everyone" shows all.
export default async function Tasks({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const staff = await requireStaff('/staff/tasks');
  const { role } = await searchParams;
  const all = await asStaff<T[]>('staff_read', 'todos');
  const mine = role === 'all' ? null : (role && ROLE[role] ? role : staff.role);
  const open = all.filter((t) => !mine || t.role === mine || t.role === null);
  const groups = [...new Set(open.map((t) => t.role ?? 'any'))];
  return (
    <>
      <h1>Tasks</h1>
      <p className="muted">Everything the team has to do, urgent first. <Link href="/staff/tasks?role=all">Everyone</Link> · <Link href="/staff/tasks">My role</Link></p>
      {open.length === 0 ? <p className="muted">No open tasks. Good work.</p> : groups.map((g) => (
        <section key={g}><h2>{g === 'any' ? 'Anyone' : (ROLE[g] ?? g)} ({open.filter((t) => (t.role ?? 'any') === g).length})</h2>
          <Table head={['Task', 'Added', 'Owner', '']} label={`Tasks for ${g}`} rows={open.filter((t) => (t.role ?? 'any') === g).map((t) => [
            <span key="t">{t.url ? <Link href={t.url}>{t.title}</Link> : t.title}{t.priority === 1 ? <> <span className="badge bad">Urgent</span></> : null}</span>, when(t.created_at), t.assignee ?? 'Unassigned',
            t.kind === 'task' ? <Do key="d" name="todo_close" values={{ id: t.id }} label="Done" /> : <Do key="s" name="todo_snooze" values={{ id: t.id, days: '1' }} label="Snooze a day" variant="ghost sm" />])} /></section>))}
    </>
  );
}
