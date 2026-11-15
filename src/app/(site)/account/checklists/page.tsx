import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { checklistSave, listingChecklist } from '@/server/actions/trust';

// Pickup and return checklists (YP-20): the team's per category, the lister's own, and which one each listing uses.
export const metadata = privateMeta('My checklists');
interface CL { id: string; name: string; category_id: string | null; items: Array<{ label: string; photo: boolean }> }
interface M { mine: CL[]; team: CL[]; listings: Array<{ id: string; title: string; checklist_id: string | null; uses: string }>; categories: Array<{ id: string; name: string }> }
const lines = (c: CL) => c.items.map((i) => `${i.label}${i.photo ? ' (photo)' : ''}`).join('\n');
export default async function Checklists() {
  const a = await requireAccount('/account/checklists');
  const m = await api<M>('checklist_mine', { account_id: a.id });
  const cat = (id: string | null) => m.categories.find((c) => c.id === id)?.name ?? 'Every category';
  const editor = (c?: CL) => (<>
    {c ? <input type="hidden" name="id" value={c.id} /> : null}
    <label className="field"><span>Name</span><input name="name" maxLength={60} required defaultValue={c?.name ?? ''} /></label>
    <label className="field"><span>Category</span><select name="category_id" defaultValue={c?.category_id ?? ''}><option value="">Every category</option>{m.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <label className="field"><span>Items, one per line. End a line with (photo) to ask for a photo.</span><textarea name="items" rows={6} required defaultValue={c ? lines(c) : ''} /></label></>);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My checklists</h1>
      <p>Both of you tick these at pickup and return. Items marked (photo) need a photo before the check can finish. A listing uses its own choice, else yours for its category, else ours.</p>
      <h2>Which checklist each listing uses</h2>
      {m.listings.map((l) => (
        <Form key={l.id} action={listingChecklist} submit="Save" variant="ghost sm" className="row"><input type="hidden" name="listing_id" value={l.id} />
          <label className="field"><span>{l.title || 'Untitled draft'} (now: {l.uses})</span><select name="checklist_id" defaultValue={l.checklist_id ?? ''}><option value="">Pick by category</option>
            {[...m.mine, ...m.team].map((c) => <option key={c.id} value={c.id}>{c.name} ({cat(c.category_id)})</option>)}</select></label></Form>))}
      <h2>My own checklists</h2>
      {m.mine.map((c) => <details key={c.id} className="card"><summary>{c.name} · {cat(c.category_id)}</summary><Form action={checklistSave} submit="Save">{editor(c)}</Form>
        <Form action={checklistSave} submit="Remove" variant="ghost sm" className="" confirm="Remove this checklist?"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="remove" value="true" /></Form></details>)}
      <details className="card" open={!m.mine.length}><summary>Make a checklist</summary><Form action={checklistSave} submit="Save the checklist" testId="checklist-new">{editor()}</Form></details>
      <h2>Ours</h2>
      <ul>{m.team.map((c) => <li key={c.id}><strong>{c.name}</strong> ({cat(c.category_id)}): {c.items.map((i) => i.label).join(', ')}</li>)}</ul>
    </div>
  );
}
