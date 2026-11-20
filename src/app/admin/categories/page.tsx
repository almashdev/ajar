import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

// YP-02 per category: listings in a category can require approval. The deposit hold applies from the payments release.
interface C { id: string; name: string; deposit_cents: number; requires_approval: boolean; active: boolean }
export default async function Categories() {
  const rows = await asStaff<C[]>('admin_read', 'categories');
  return (
    <>
      <h1>Categories</h1>
      <Table head={['Category', 'Change']} rows={rows.map((c) => [c.name,
        <Do key="d" name="category_set" values={{ id: c.id }} label="Save" done="Saved.">
          <div className="grid2">
            <label className="field"><span>New listings need approval</span><select name="requires_approval" defaultValue={String(c.requires_approval)}><option value="false">No</option><option value="true">Yes</option></select></label>
            <label className="field"><span>Deposit hold (CAD)</span><input type="number" inputMode="numeric" name="deposit" min="0" step="1" defaultValue={c.deposit_cents / 100} /></label>
            <label className="field"><span>Shown on the site</span><select name="active" defaultValue={String(c.active)}><option value="true">Yes</option><option value="false">No</option></select></label>
          </div>
        </Do>])} />
    </>
  );
}
