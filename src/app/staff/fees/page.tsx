import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { inDays, todayIso } from '@/lib/dates';
import { day, money, when } from '@/lib/format';

// Fees on both ends of a rental: the renter's service fee and the lister's commission, per category and per lister.
// The most specific rate applies (lister, then category, then the default in Settings). Admin and Finance change them;
// every staff role can read them to answer a caller. A change applies to quotes made from then on.
interface Pv { subtotal_cents: number; renter_fee_bps: number; renter_fee_cents: number; tax_cents: number; renter_pays_cents: number; commission_bps: number; commission_cents: number; lister_keeps_cents: number; ajar_earns_cents: number }
interface R { notice_days: number; planned: Array<{ id: string; what: string; bps: number | null; before_bps: number | null; starts_on: string }>; tax: Array<{ id: string; label: string; bps: number; applies_to: string; active: boolean }>; renter_fee_min_cents: number | null; history: Array<{ at: string; action: string; subject: string; detail: Record<string, unknown>; by: string }>; categories: Array<{ id: string; name: string; commission_bps: number | null; renter_fee_bps: number | null }>; default_percent: number; renter_default_percent: number; commission_min_cents: number | null;
  overrides: Array<{ id: string; name: string; email: string; commission_bps: number | null; renter_fee_bps: number | null }> }
const pct = (bps: number | null) => (bps == null ? '' : String(bps / 100));
const shown = (bps: number | null, d: number) => (bps == null ? `${d}% (default)` : `${bps / 100}%`);
type Sp = { amount?: string; category?: string; email?: string };
export default async function Fees({ searchParams }: { searchParams: Promise<Sp> }) {
  const [s, sp] = await Promise.all([requireStaff('/staff/fees'), searchParams]);
  const r = await asStaff<R>('staff_read', 'rental_rules');
  const pv = sp.amount ? await asStaff<Pv>('staff_read', 'fee_preview', { amount: String(sp.amount).slice(0, 12), category: String(sp.category ?? '').slice(0, 40), email: String(sp.email ?? '').slice(0, 200) }).catch((e: Error) => ({ error: e.message })) : null;
  const today = todayIso(), from = inDays(today, r.notice_days);
  const edit = s.role === 'admin' || s.role === 'finance';
  const rate = (side: 'renter' | 'lister', values: Record<string, string>, bps: number | null, label: string) => edit
    ? <Do name="commission_set" values={{ ...values, side }} label="Save" done="Saved.">{side === 'lister' ? <label className="field"><span>Starts on</span><input type="date" name="from" min={today} defaultValue={from} /></label> : null}<label className="field"><span>{label}</span><input type="number" inputMode="decimal" name="percent" min="0" max="50" step="0.1" defaultValue={pct(bps)} placeholder="Default" /></label></Do>
    : null;
  return (
    <>
      <h1>Fees</h1>
      <p className="muted">A lister&rsquo;s own rate comes first, then the category&rsquo;s, then the default: {r.renter_default_percent}% renter fee, {r.default_percent}% commission{r.commission_min_cents ? `, at least ${money(r.commission_min_cents)} a rental` : ''}. Booked rentals keep their rate.</p>
      <h2>What a rental pays</h2>
      <form method="get" className="row" data-testid="fee-preview"><label className="field"><span>Rental price</span><input name="amount" inputMode="decimal" defaultValue={sp.amount ?? '100'} /></label>
        <label className="field"><span>Category</span><select name="category" defaultValue={sp.category ?? ''}><option value="">Default</option>{r.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Lister email (optional)</span><input name="email" type="email" defaultValue={sp.email ?? ''} /></label><button className="btn btn--primary btn--sm sm" type="submit">Work it out</button></form>
      {pv && 'error' in pv ? <p className="note bad">{String(pv.error)}</p> : pv ? <dl className="kv" data-testid="fee-preview-result"><dt>Renter pays</dt><dd>{money(pv.renter_pays_cents)} (rental {money(pv.subtotal_cents)}, service fee {pv.renter_fee_bps / 100}% {money(pv.renter_fee_cents)}, tax {money(pv.tax_cents)})</dd>
        <dt>Lister keeps</dt><dd>{money(pv.lister_keeps_cents)} (commission {pv.commission_bps / 100}% {money(pv.commission_cents)})</dd><dt>Ajar earns</dt><dd>{money(pv.ajar_earns_cents)} before card costs</dd></dl> : null}
      <h2>Defaults and minimums</h2>
      <dl className="kv"><dt>Renter service fee</dt><dd>{r.renter_default_percent}%, at least {money(r.renter_fee_min_cents ?? 0)}</dd><dt>Lister commission</dt><dd>{r.default_percent}%, at least {money(r.commission_min_cents ?? 0)}</dd></dl>
      {edit ? <Do name="fees_default_set" label="Save the defaults" done="Saved. A new commission percent starts on its day, the rest applies to new quotes now.">
        <div className="row">
          <label className="field"><span>Renter fee, percent</span><input type="number" inputMode="numeric" name="renter_percent" min="0" max="50" step="1" defaultValue={String(r.renter_default_percent)} /></label>
          <label className="field"><span>Smallest renter fee</span><input name="renter_min" inputMode="decimal" defaultValue={String((r.renter_fee_min_cents ?? 0) / 100)} /></label>
          <label className="field"><span>Commission, percent</span><input type="number" inputMode="numeric" name="lister_percent" min="0" max="50" step="1" defaultValue={String(r.default_percent)} /></label>
          <label className="field"><span>Smallest commission</span><input name="lister_min" inputMode="decimal" defaultValue={String((r.commission_min_cents ?? 0) / 100)} /></label>
          <label className="field"><span>A new commission percent starts on</span><input type="date" name="from" min={today} defaultValue={from} /></label>
        </div><p className="small muted">The listers who pay a commission get an email when it changes. Today&rsquo;s date changes it at once.</p></Do> : null}
      {r.planned.length ? <><h2>Planned changes</h2>
        <Table label="Planned changes" head={['Who', 'Now', 'New', 'Starts', ...(edit ? [''] : [])]} rows={r.planned.map((x) => [x.what, x.before_bps == null ? 'Default' : `${x.before_bps / 100}%`, x.bps == null ? 'Default' : `${x.bps / 100}%`, day(x.starts_on),
          ...(edit ? [<Do key="c" name="fee_change_cancel" values={{ id: x.id }} label="Take it back" confirm="Take back this change? Listers who already read about it get an email that their rate stays." done="Taken back. The rate stays." />] : [])])} /></> : null}
      <h2>Tax</h2>
      <Table label="Tax rules" head={['Tax', 'Rate', 'On', ...(edit ? ['Change'] : [])]} rows={r.tax.map((t) => [t.label, `${t.bps / 100}%${t.active ? '' : ' (off)'}`, t.applies_to === 'fee' ? 'Service fee' : t.applies_to === 'rental' ? 'Rental' : 'Rental and fee',
        ...(edit ? [<Do key="t" name="tax_rule_set" values={{ id: t.id }} label="Save" done="Saved."><label className="field"><span>Percent</span><input type="number" inputMode="decimal" name="percent" min="0" max="30" step="0.01" defaultValue={String(t.bps / 100)} /></label>
          <input type="hidden" name="active" value="false" /><label className="check"><input type="checkbox" role="switch" className="switch" name="active" defaultChecked={t.active} /> <span>Charged</span></label></Do>] : [])])} />
      <h2>By category</h2>
      <Table label="Fees by category" head={['Category', 'Renter service fee', 'Lister commission', ...(edit ? ['Change the renter fee', 'Change the commission'] : [])]} rows={r.categories.map((c) => [c.name, shown(c.renter_fee_bps, r.renter_default_percent), shown(c.commission_bps, r.default_percent),
        ...(edit ? [rate('renter', { category: c.id }, c.renter_fee_bps, 'Renter fee, percent'), rate('lister', { category: c.id }, c.commission_bps, 'Commission, percent')] : [])])} />
      <h2>Listers with their own rate</h2>
      <Table label="Lister rates" empty="No lister has a rate of their own." head={['Lister', 'Renter service fee', 'Lister commission', ...(edit ? ['Change the renter fee', 'Change the commission'] : [])]} rows={r.overrides.map((o) => [<span key="n">{o.name}<br /><span className="small muted">{o.email}</span></span>,
        o.renter_fee_bps == null ? 'Category rate' : `${o.renter_fee_bps / 100}%`, o.commission_bps == null ? 'Category rate' : `${o.commission_bps / 100}%`,
        ...(edit ? [rate('renter', { account: o.id }, o.renter_fee_bps, 'Renter fee, percent'), rate('lister', { account: o.id }, o.commission_bps, 'Commission, percent')] : [])])} />
      <h2>Changes</h2>
      <Table label="Fee changes" empty="No fee changes yet." head={['When', 'Who', 'What']} rows={r.history.map((h) => [when(h.at), h.by, `${h.action.replace('fees.', '')} ${h.subject === 'settings' ? 'defaults' : h.subject}: ${Object.entries(h.detail ?? {}).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v === null ? 'default' : String(v)}`).join(', ')}`])} />
      {edit ? <>
        <h2>Give a lister their own rate</h2>
        <Do name="commission_set" label="Save the rate" done="Saved.">
          <div className="grid2">
            <label className="field"><span>Lister&rsquo;s email</span><input type="email" name="email" required /></label>
            <label className="field"><span>Which fee</span><select name="side" defaultValue="lister"><option value="lister">Lister commission</option><option value="renter">Renter service fee on their items</option></select></label>
            <label className="field"><span>Percent</span><input type="number" inputMode="decimal" name="percent" min="0" max="50" step="0.1" required /></label>
            <label className="field"><span>A commission starts on</span><input type="date" name="from" min={today} defaultValue={from} /></label>
          </div>
        </Do>
      </> : null}
    </>
  );
}
