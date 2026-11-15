import { asStaff, requireAdmin, ROLE_WORDS } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

// Team access (YP-18): per-person overrides on top of the role. For each area: the role decides, or none, read, write.
// The database refuses what an override does not allow; the menu hides an area set to none.
const AREAS = [['listings', 'Listings'], ['rentals', 'Rentals'], ['payments', 'Payments'], ['users', 'Members and leads'], ['content', 'Content'], ['settings', 'Settings']] as const;
const LEVEL: Record<string, string> = { none: 'No access', read: 'See only', write: 'See and change' };
interface S { id: string; name: string; email: string; role: string; owner: boolean; perms: Record<string, string> }
export default async function Access() {
  const me = await requireAdmin('/admin/access');
  const rows = await asStaff<S[]>('admin_read', 'permissions');
  return (<>
    <h1>Team access</h1>
    <p className="muted">Each person starts with what their role allows. Narrow or widen one area for one person here. Every change is in the audit log and the person is emailed.</p>
    <Table label="Team access" head={['Person', ...AREAS.map(([, w]) => w)]} rows={rows.map((s) => [<span key="n">{s.name}<br /><span className="small muted">{ROLE_WORDS[s.role] ?? s.role}{s.owner ? ' (owner)' : ''}</span></span>,
      ...AREAS.map(([k]) => s.owner || s.id === me.id ? <span key={k} className="small muted">{s.perms[k] ? LEVEL[s.perms[k]] : 'Role decides'}</span> : (
        <Do key={k} name="permission_set" values={{ staff_id: s.id, area: k }} label="Set" done="Saved. They were emailed.">
          <select aria-label={`${s.name}: ${k}`} name="level" defaultValue={s.perms[k] ?? 'role'}><option value="role">Role decides</option><option value="none">No access</option><option value="read">See only</option><option value="write">See and change</option></select>
        </Do>))])} />
    <p className="small muted">You cannot change your own access or the owner&rsquo;s. Ask another Admin.</p>
  </>);
}
