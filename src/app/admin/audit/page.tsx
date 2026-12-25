import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { auditWords, type AuditRow } from '@/features/staff/audit';
import { when } from '@/lib/format';

export default async function Audit({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const who = ((await searchParams).who ?? '').slice(0, 60);
  const [rows, team] = await Promise.all([asStaff<AuditRow[]>('admin_read', 'audit', { who }), asStaff<Array<{ id: string; name: string }>>('admin_read', 'staff')]);
  return (<><h1>Audit log</h1><p className="muted">Every sensitive change and sign-in, newest first. It cannot be edited.</p>
    <form className="toolbar" method="get" action="/admin/audit"><label className="field"><span>Who</span><select name="who" defaultValue={who}><option value="">Everyone</option>{team.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button className="btn btn--ghost btn--sm ghost sm">Show</button></form>
    <Table label="Audit log" empty="Nothing recorded for this person." head={['What', 'Who', 'About', 'When']} rows={rows.map((a) => { const w = auditWords(a); return [w.href ? <Link key="w" href={w.href}>{w.what}</Link> : w.what, a.member ? `${w.who} (member)` : w.who, w.about, when(a.at)]; })} /></>);
}
