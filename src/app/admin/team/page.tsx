import { asStaff, ROLE_WORDS } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface S { id: string; name: string; role: string; active: boolean; owner: boolean; last_active_at: string | null }
export default async function Team() {
  const rows = await asStaff<S[]>('admin_read', 'staff');
  return (<><h1>Team</h1><p className="muted">People and roles are managed in the Almash hub. This list follows it.</p>
    <Table head={['Name', 'Role', 'State', 'Last active']} rows={rows.map((s) => [s.name, `${ROLE_WORDS[s.role] ?? s.role}${s.owner ? ' (owner)' : ''}`, s.active ? 'Active' : 'Ended', s.last_active_at ? when(s.last_active_at) : 'Never'])} /></>);
}
