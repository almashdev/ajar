import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';

// Pickup and return checklists (YP-20): ours per category and the general one. Admin and Trust and Safety edit them;
// listers can make their own in their account.
interface CL { id: string; name: string; category_id: string | null; items: Array<{ label: string; photo: boolean }> }
export default async function Checklists() {
  const st = await requireStaff('/staff/checklists');
  const d = await asStaff<{ team: CL[]; listers: number; categories: Array<{ id: string; name: string }> }>('staff_read', 'checklists');
  const edit = st.role === 'admin' || st.role === 'trust_safety';
  const cat = (id: string | null) => d.categories.find((c) => c.id === id)?.name ?? 'Every category (general)';
  const fields = (c?: CL) => (<>
    <label className="field"><span>Name</span><input name="name" maxLength={60} required defaultValue={c?.name ?? ''} /></label>
    {c ? null : <label className="field"><span>Category</span><select name="category_id" defaultValue=""><option value="">Every category</option>{d.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    <label className="field"><span>Items, one per line; end a line with (photo) to ask for a photo</span><textarea name="items" rows={6} required defaultValue={c ? c.items.map((i) => `${i.label}${i.photo ? ' (photo)' : ''}`).join('\n') : ''} /></label></>);
  return (<>
    <h1>Checklists</h1>
    <p className="muted">Used at every pickup and return. A listing uses its lister&rsquo;s choice, else the lister&rsquo;s own for the category, else ours for the category, else the general one. Listers have made {d.listers} of their own.</p>
    {d.team.map((c) => <section key={c.id} className="card stack"><h2 style={{ margin: 0 }}>{c.name} <span className="small muted">{cat(c.category_id)}</span></h2>
      {edit ? <><Do name="checklist_save" values={{ id: c.id }} label="Save" done="Saved.">{fields(c)}</Do>{c.category_id ? <Do name="checklist_save" values={{ id: c.id, remove: 'true' }} label="Remove" variant="ghost sm" confirm="Remove this checklist?" done="Removed." /> : null}</>
        : <ul>{c.items.map((i, n) => <li key={n}>{i.label}{i.photo ? ' (photo)' : ''}</li>)}</ul>}</section>)}
    {edit ? <><h2>Add a checklist</h2><Do name="checklist_save" label="Add" done="Added.">{fields()}</Do></> : null}
  </>);
}
