import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

interface G { prizes: Array<{ id: string; label: string; kind: string; weight: number; active: boolean }>; plays_7d: number; claims_7d: number }
export default async function Game() {
  const g = await asStaff<G>('admin_read', 'prizes');
  const total = g.prizes.filter((p) => p.active).reduce((n, p) => n + p.weight, 0) || 1;
  return (
    <>
      <h1>Prize game</h1>
      <p className="muted">Plays in 7 days: {g.plays_7d}. Codes claimed: {g.claims_7d}. Each claim is a lead. When it shows is in <Link href="/admin/settings">Settings</Link>.</p>
      <Table head={['Prize', 'Chance', 'Change']} rows={g.prizes.map((p) => [p.label, p.active ? `${Math.round((p.weight / total) * 100)}%` : 'Off',
        <Do key="d" name="prize_set" values={{ id: p.id }} label="Save" done="Saved."><div className="grid2"><label className="field"><span>Weight</span><input type="number" name="weight" min="0" defaultValue={p.weight} required /></label>
          <label className="field"><span>In the game</span><select name="active" defaultValue={String(p.active)}><option value="true">Yes</option><option value="false">No</option></select></label></div></Do>])} />
    </>
  );
}
