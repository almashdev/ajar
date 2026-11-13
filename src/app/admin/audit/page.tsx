import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface A { id: number; at: string; actor: string; action: string; subject: string | null }
export default async function Audit() {
  const rows = await asStaff<A[]>('admin_read', 'audit');
  return (<><h1>Audit log</h1><p className="muted">Every sensitive change and sign-in. It cannot be edited.</p><Table head={['When', 'Who', 'Action', 'On']} rows={rows.map((a) => [when(a.at), a.actor, a.action.replace(/_/g, ' '), a.subject ?? ''])} /></>);
}
