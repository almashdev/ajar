import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { money } from '@/lib/format';

// Fees on both ends of a rental: the renter's service fee and the lister's commission, per category and per lister.
// The most specific rate applies (lister, then category, then the default in Settings). Admin and Finance change them;
// every staff role can read them to answer a caller. A change applies to quotes made from then on.
interface R { categories: Array<{ id: string; name: string; commission_bps: number | null; renter_fee_bps: number | null }>; default_percent: number; renter_default_percent: number; commission_min_cents: number | null;
  overrides: Array<{ id: string; name: string; email: string; commission_bps: number | null; renter_fee_bps: number | null }> }
const pct = (bps: number | null) => (bps == null ? '' : String(bps / 100));
const shown = (bps: number | null, d: number) => (bps == null ? `${d}% (default)` : `${bps / 100}%`);
export default async function Fees() {
  const s = await requireStaff('/staff/fees');
  const r = await asStaff<R>('staff_read', 'rental_rules');
  const edit = s.role === 'admin' || s.role === 'finance';
  const rate = (side: 'renter' | 'lister', values: Record<string, string>, bps: number | null, label: string) => edit
    ? <Do name="commission_set" values={{ ...values, side }} label="Save" done="Saved."><label className="field"><span>{label}</span><input type="number" name="percent" min="0" max="50" step="0.1" defaultValue={pct(bps)} placeholder="Default" /></label></Do>
    : null;
  return (
    <>
      <h1>Fees</h1>
      <p className="muted">Ajar earns on both ends of a rental. The renter pays a service fee on top of the rental price; the lister pays a commission out of it. A lister&rsquo;s own rate wins over the category&rsquo;s, and the category&rsquo;s over the default (Admin, Settings: {r.renter_default_percent}% renter fee, {r.default_percent}% commission{r.commission_min_cents ? `, at least ${money(r.commission_min_cents)} a rental` : ''}). Leave a box empty to use the next level. New quotes use the new rate; booked rentals keep theirs.</p>
      <h2>By category</h2>
      <Table label="Fees by category" head={['Category', 'Renter service fee', 'Lister commission', ...(edit ? ['Change the renter fee', 'Change the commission'] : [])]} rows={r.categories.map((c) => [c.name, shown(c.renter_fee_bps, r.renter_default_percent), shown(c.commission_bps, r.default_percent),
        ...(edit ? [rate('renter', { category: c.id }, c.renter_fee_bps, 'Renter fee, percent'), rate('lister', { category: c.id }, c.commission_bps, 'Commission, percent')] : [])])} />
      <h2>Listers with their own rate</h2>
      <Table label="Lister rates" empty="No lister has a rate of their own." head={['Lister', 'Renter service fee', 'Lister commission', ...(edit ? ['Change the renter fee', 'Change the commission'] : [])]} rows={r.overrides.map((o) => [<span key="n">{o.name}<br /><span className="small muted">{o.email}</span></span>,
        o.renter_fee_bps == null ? 'Category rate' : `${o.renter_fee_bps / 100}%`, o.commission_bps == null ? 'Category rate' : `${o.commission_bps / 100}%`,
        ...(edit ? [rate('renter', { account: o.id }, o.renter_fee_bps, 'Renter fee, percent'), rate('lister', { account: o.id }, o.commission_bps, 'Commission, percent')] : [])])} />
      {edit ? <>
        <h2>Give a lister their own rate</h2>
        <Do name="commission_set" label="Save the rate" done="Saved.">
          <div className="grid2">
            <label className="field"><span>Lister&rsquo;s email</span><input type="email" name="email" required /></label>
            <label className="field"><span>Which fee</span><select name="side" defaultValue="lister"><option value="lister">Lister commission</option><option value="renter">Renter service fee on their items</option></select></label>
            <label className="field"><span>Percent</span><input type="number" name="percent" min="0" max="50" step="0.1" required /></label>
          </div>
        </Do>
      </> : null}
    </>
  );
}
