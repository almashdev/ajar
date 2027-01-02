import Link from 'next/link';
import { when } from '@/lib/format';
import { Do, Table } from './ui';

export interface Todo { id: string; title: string; detail: string | null; kind: string; priority: number; due: string | null; url: string | null; role: string | null; created_at: string; snoozed_until: string | null; assignee_id: string | null; assignee: string | null }
const Acts = ({ t, me }: { t: Todo; me: string }) => (
  <>{t.assignee_id ? null : <Do name="todo_assign" values={{ id: t.id, staff_id: me }} label="Take it" variant="ghost sm" done="It is yours." />}
  {t.kind === 'task' ? <Do key="d" name="todo_close" values={{ id: t.id }} label="Done" done="Done." /> : <Do key="s" name="todo_snooze" values={{ id: t.id, days: '1' }} label="Snooze a day" variant="ghost sm" done="It comes back tomorrow." />}</>
);
const Urgent = ({ t }: { t: Todo }) => (t.priority === 1 ? <> <span className="badge bad">Urgent</span></> : null);
/** Today's to-dos as rows: the whole row opens the record, the buttons sit beside it. */
export const TodoRows = ({ rows, empty, me }: { rows: Todo[]; empty: string; me: string }) => (rows.length ? (
  <ul className="today-rows card today-list" data-testid="todos">{rows.map((t) => <li key={t.id} className="today-row">
    <div className="today-row__main">{t.url ? <Link href={t.url} className="today-row__open">{t.title}</Link> : <b>{t.title}</b>}<Urgent t={t} />{t.detail ? <p className="small muted">{t.detail.slice(0, 160)}</p> : null}<p className="small muted">{when(t.created_at)} · {t.assignee ?? 'Nobody yet'}</p></div>
    <div className="today-row__acts"><Acts t={t} me={me} /></div></li>)}</ul>
) : <p className="muted">{empty}</p>);
/** To-dos on Tasks: the title opens the record; a task is done by hand, a signal closes itself and can only wait. */
export const TodoTable = ({ rows, empty, label, me }: { rows: Todo[]; empty: string; label: string; me: string }) => (
  <Table head={['To-do', 'Opened', 'Owner', '']} empty={empty} label={label} rows={rows.map((t) => [
    <span key="t">{t.url ? <Link href={t.url}>{t.title}</Link> : t.title}<Urgent t={t} />{t.detail ? <><br /><span className="small muted">{t.detail.slice(0, 160)}</span></> : null}</span>, when(t.created_at), t.assignee ?? 'Nobody yet',
    <span key="a" className="row"><Acts t={t} me={me} /></span>])} />
);
