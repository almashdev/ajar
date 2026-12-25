import Link from 'next/link';
import { when } from '@/lib/format';
import { Do, Table } from './ui';

export interface Todo { id: string; title: string; detail: string | null; kind: string; priority: number; due: string | null; url: string | null; role: string | null; created_at: string; snoozed_until: string | null; assignee_id: string | null; assignee: string | null }
/** To-dos on Today and on Tasks: the title opens the record; a task is done by hand, a signal closes itself and can only wait. */
export const TodoTable = ({ rows, empty, label, me }: { rows: Todo[]; empty: string; label: string; me: string }) => (
  <Table head={['To-do', 'Opened', 'Owner', '']} empty={empty} label={label} rows={rows.map((t) => [
    <span key="t">{t.url ? <Link href={t.url}>{t.title}</Link> : t.title}{t.priority === 1 ? <> <span className="badge bad">Urgent</span></> : null}{t.detail ? <><br /><span className="small muted">{t.detail.slice(0, 160)}</span></> : null}</span>, when(t.created_at), t.assignee ?? 'Nobody yet',
    <span key="a" className="row">{t.assignee_id ? null : <Do name="todo_assign" values={{ id: t.id, staff_id: me }} label="Take it" variant="ghost sm" done="It is yours." />}
    {t.kind === 'task' ? <Do key="d" name="todo_close" values={{ id: t.id }} label="Done" done="Done." /> : <Do key="s" name="todo_snooze" values={{ id: t.id, days: '1' }} label="Snooze a day" variant="ghost sm" done="It comes back tomorrow." />}</span>])} />
);
