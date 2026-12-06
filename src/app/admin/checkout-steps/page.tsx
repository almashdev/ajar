import { asStaff, requireAdmin } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

// Checkout steps (YP-38): questions renters answer on the rent form before a request is sent, for every category or
// one. The fixed steps (the lister's answer, signing the rental terms and paying) always follow. Answers are kept on
// the rental and shown to the lister, the renter and staff.
interface S { id: string; label: string; help: string | null; kind: string; choices: string[]; required: boolean; sort: number; active: boolean; category_id: string | null; category: string | null }
const KIND: Record<string, string> = { text: 'Short answer', choice: 'Pick one', agree: 'Tick to agree', notes: 'Longer note' };
function Fields({ s, cats }: { s?: S; cats: Array<{ id: string; name: string }> }) {
  return (<>
    <label className="field"><span>Question renters read</span><input name="label" required maxLength={120} defaultValue={s?.label} /></label>
    <label className="field"><span>Help line (optional)</span><input name="help" maxLength={300} defaultValue={s?.help ?? ''} /></label>
    <div className="row">
      <label className="field"><span>Kind of answer</span><select name="kind" defaultValue={s?.kind ?? 'text'}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="field"><span>Category</span><select name="category_id" defaultValue={s?.category_id ?? ''}><option value="">Every category</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="field"><span>Order</span><input name="sort" inputMode="numeric" defaultValue={s ? String(s.sort) : ''} placeholder="Last" /></label>
    </div>
    <label className="field"><span>Answers to pick from (for Pick one), separated by commas</span><input name="choices" maxLength={600} defaultValue={s?.choices.join(', ')} /></label>
    <div className="row"><label className="check"><input type="checkbox" role="switch" className="switch" name="required" defaultChecked={s?.required} /> <span>Required</span></label>
      {s ? <label className="field"><span>Shown</span><select name="active" defaultValue={String(s.active)}><option value="true">Yes</option><option value="false">No, hidden</option></select></label> : null}</div>
  </>);
}
export default async function CheckoutSteps() {
  await requireAdmin('/admin/checkout-steps');
  const d = await asStaff<{ on: boolean; steps: S[]; categories: Array<{ id: string; name: string }> }>('staff_read', 'checkout_steps');
  return (<>
    <h1>Checkout steps</h1>
    <p className="muted">Questions renters answer before they send a rent request. Signing the rental terms and paying always come after and cannot be removed. {d.on ? '' : 'Checkout steps are switched off in Settings, so none is asked right now.'}</p>
    <Table label="Checkout steps" head={['Order', 'Question', 'Kind', 'Category', 'Required', 'Shown', '']} empty="No checkout steps yet. Renters go straight from dates to sending."
      rows={d.steps.map((s) => [String(s.sort), s.label, `${KIND[s.kind] ?? s.kind}${s.choices.length ? `: ${s.choices.join(', ')}` : ''}`, s.category ?? 'Every category', s.required ? 'Yes' : 'No', s.active ? 'Yes' : 'No',
        <div key={s.id} className="row">
          <Do name="checkout_step_move" values={{ id: s.id, dir: 'up' }} label="Move up" variant="ghost sm" />
          <Do name="checkout_step_move" values={{ id: s.id, dir: 'down' }} label="Move down" variant="ghost sm" />
          <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Edit</summary><Do name="checkout_step_save" values={{ id: s.id }} label="Save the step" done="Saved."><Fields s={s} cats={d.categories} /></Do></details>
          <Do name="checkout_step_save" values={{ id: s.id, remove: 'true' }} label="Remove" variant="danger sm" confirm="Remove this step? Answers already given stay on their rentals." done="Removed." />
        </div>])} />
    <h2>Add a step</h2>
    <Do name="checkout_step_save" label="Add the step" done="Added. Renters see it on the rent form now."><Fields cats={d.categories} /></Do>
  </>);
}
