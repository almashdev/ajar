import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

// Category details (YP-12): the facts a listing in a category fills in (text, number, a list, yes or no). Marked as a
// filter, a detail shows on the category page with a count per value; a required one is needed to go live.
interface A { categories: Array<{ id: string; name: string }>; attributes: Array<{ id: string; category_id: string; key: string; label: string; kind: string; choices: string[]; required: boolean; is_filter: boolean; sort: number; active: boolean; used: number }> }
const KIND: Record<string, string> = { text: 'Text', number: 'Number', choice: 'A list', yes_no: 'Yes or no' };
function Fields({ a }: { a?: A['attributes'][number] }) {
  return (
    <div className="grid2">
      <label className="field"><span>Label</span><input type="text" name="label" defaultValue={a?.label ?? ''} minLength={2} maxLength={60} required /></label>
      <label className="field"><span>Kind</span><select name="kind" defaultValue={a?.kind ?? 'text'}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="field"><span>Choices for a list, with commas</span><input type="text" name="choices" defaultValue={a?.choices.join(', ') ?? ''} maxLength={1000} /></label>
      <label className="field"><span>Order</span><input type="number" inputMode="numeric" name="sort" min={0} max={999} defaultValue={a?.sort ?? 100} /></label>
      <label className="field"><span>Required to go live</span><select name="required" defaultValue={String(a?.required ?? false)}><option value="false">No</option><option value="true">Yes</option></select></label>
      <label className="field"><span>Use as a filter</span><select name="is_filter" defaultValue={String(a?.is_filter ?? false)}><option value="false">No</option><option value="true">Yes</option></select></label>
    </div>
  );
}
export default async function Attributes() {
  const d = await asStaff<A>('admin_read', 'attributes');
  return (
    <>
      <h1>Category details</h1>
      <p className="muted">Facts a listing fills in for its category, for example Brand for cameras or Sleeps for tents. A required detail is asked before a listing can go live; a filter shows on the category page.</p>
      {d.categories.map((c) => {
        const rows = d.attributes.filter((x) => x.category_id === c.id && x.active);
        return (
          <section key={c.id} aria-labelledby={`c-${c.id}`}>
            <h2 id={`c-${c.id}`}>{c.name}</h2>
            <Table label={c.name} head={['Detail', 'Kind', 'Listings', 'Change']} empty="No details yet." rows={rows.map((x) => [x.label, `${KIND[x.kind] ?? x.kind}${x.required ? ', required' : ''}${x.is_filter ? ', filter' : ''}`, String(x.used),
              <span key="e" className="stack"><details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Edit</summary><Do name="attribute_set" values={{ id: x.id }} label="Save" done="Saved."><Fields a={x} /></Do></details>
                <Do name="attribute_set" values={{ id: x.id, remove: 'true' }} label="Remove" variant="ghost sm" confirm="Remove this detail? Listings keep their value hidden." done="Removed." /></span>])} />
            <details className="act"><summary className="btn btn--ghost btn--sm ghost sm" aria-label={`Add a detail to ${c.name}`}>Add a detail</summary><Do name="attribute_set" values={{ category_id: c.id }} label="Add" done="Added."><Fields /></Do></details>
          </section>
        );
      })}
    </>
  );
}
