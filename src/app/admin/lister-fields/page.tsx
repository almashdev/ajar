import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

// YP-01: choose what "Become a lister" asks, per lister type. Required fields block the form; hidden fields
// disappear from the form and from new profiles.
interface F { key: string; label: string; help: string | null; kind: string; lister_type: string; state: string; sort: number }
const Sel = ({ name, value, options }: { name: string; value: string; options: Array<[string, string]> }) => <select name={name} defaultValue={value} aria-label={name.replace(/_/g, ' ')}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
const TYPES: Array<[string, string]> = [['all', 'Everyone'], ['individual', 'People'], ['business', 'Businesses']];
const STATES: Array<[string, string]> = [['required', 'Required'], ['optional', 'Optional'], ['hidden', 'Hidden']];
const KINDS: Record<string, string> = { text: 'One line', textarea: 'Several lines', phone: 'Phone number', categories: 'Categories' };
export default async function ListerFields() {
  const rows = await asStaff<F[]>('admin_read', 'lister_fields');
  return (
    <>
      <h1>Lister form</h1>
      <p className="muted">The fields "Become a lister" asks. Changes apply to the next application.</p>
      <Table head={['Field', 'Change']} rows={rows.map((f) => [<span key="l"><strong>{f.label}</strong><br /><span className="small muted">{KINDS[f.kind] ?? f.kind}</span></span>,
        <Do key="d" name="lister_field_set" values={{ key: f.key, kind: f.kind, sort: String(f.sort) }} label="Save" done="Saved.">
          <div className="grid2"><label className="field"><span>Label</span><input type="text" name="label" defaultValue={f.label} required maxLength={80} /></label>
            <label className="field"><span>Asked of</span><Sel name="lister_type" value={f.lister_type} options={TYPES} /></label><label className="field"><span>State</span><Sel name="state" value={f.state} options={STATES} /></label></div>
        </Do>])} />
      <h2>Add a field</h2>
      <div className="card" style={{ maxWidth: 640 }}>
        <Do name="lister_field_set" label="Add field" done="Added.">
          <label className="field"><span>Label</span><input type="text" name="label" required maxLength={80} placeholder="Business number" /></label>
          <div className="grid2"><label className="field"><span>Asked of</span><Sel name="lister_type" value="business" options={TYPES} /></label><label className="field"><span>State</span><Sel name="state" value="required" options={STATES} /></label>
            <label className="field"><span>Kind</span><Sel name="kind" value="text" options={[['text', 'One line'], ['textarea', 'Several lines']]} /></label></div>
          <label className="field"><span>Help text (optional)</span><input type="text" name="help" maxLength={160} /></label>
        </Do>
      </div>
    </>
  );
}
