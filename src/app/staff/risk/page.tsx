import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';

// The risk queue (row 28): people active lately with the most warning signs first. Each opens the person's risk panel.
type Row = { id: string; name: string; suspended: boolean; score: number; flags: Array<{ code: string; level: number; text: string }> };
const LEVEL = ['', 'Watch', 'Look now', 'Act'];
export default async function Risk() {
  await requireStaff('/staff/risk');
  const rows = await asStaff<Row[]>('staff_read', 'risk_queue');
  return (
    <>
      <h1>Risk</h1>
      <p className="muted">The people with the most warning signs first. Open a person for the timeline and to suspend.</p>
      <Table label="Risk queue" empty="Nobody has a warning sign right now." head={['Person', 'Score', 'Signs']} rows={rows.map((r) => [
        <Link key="p" href={`/staff/accounts/${r.id}`}>{r.name}{r.suspended ? ' (suspended)' : ''}</Link>, String(r.score),
        <ul key="f" className="small">{r.flags.map((f) => <li key={f.code}>{LEVEL[f.level] ?? ''}: {f.text}</li>)}</ul>])} />
    </>
  );
}
