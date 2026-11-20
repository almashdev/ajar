import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';

// Lister plans (YP-23) and every monthly plan: who is on what, the monthly total, and (Admin) the plans themselves.
interface P { packages: Array<{ id: string; name: string; blurb: string; price_cents: number; listing_limit: number | null; commission_off_bps: number; featured_days: number; active: boolean }>;
  subscribers: Array<{ name: string; email: string; product: string; status: string; period_end: string; cancel: boolean; granted: boolean }>; mrr_cents: number }
const PRODUCT: Record<string, string> = { store_domain: 'Store on its own domain', lister_plus: 'Plus', lister_pro: 'Pro' };
export default async function Plans() {
  const st = await requireStaff('/staff/plans');
  const p = await asStaff<P>('staff_read', 'plans');
  return (
    <>
      <h1>Plans</h1>
      <ul className="stats"><li><strong>{money(p.mrr_cents)}</strong> a month from paid plans</li><li><strong>{p.subscribers.length}</strong> on a plan</li></ul>
      <Table label="On a plan" empty="Nobody is on a paid plan yet." head={['Member', 'Plan', 'State', 'Until']} rows={p.subscribers.map((s) => [<span key="n">{s.name}<br /><span className="small muted">{s.email}</span></span>, PRODUCT[s.product] ?? s.product,
        s.status === 'past_due' ? 'Payment failed' : s.granted ? 'Given by Admin' : s.cancel ? 'Cancelled' : 'Paying', day(s.period_end)])} />
      <h2>Lister plans</h2>
      <Table label="Lister plans" head={['Plan', 'Price a month', 'Listings', 'Points off', 'Featured days', ...(st.role === 'admin' ? ['Change'] : [])]} rows={p.packages.map((k) => [k.name, money(k.price_cents), k.listing_limit ? String(k.listing_limit) : 'No limit', String(k.commission_off_bps / 100), String(k.featured_days),
        ...(st.role === 'admin' ? [<Do key="e" name="lister_package_set" values={{ id: k.id }} label="Save" done="Saved."><div className="grid2">
          <label className="field"><span>Name</span><input name="name" defaultValue={k.name} /></label>
          <label className="field"><span>Price a month (CAD)</span><input type="number" inputMode="decimal" name="price" min="0" step="0.01" defaultValue={(k.price_cents / 100).toFixed(2)} /></label>
          <label className="field"><span>Listing limit (empty: none)</span><input type="number" inputMode="numeric" name="listing_limit" min="1" defaultValue={k.listing_limit ?? ''} /></label>
          <label className="field"><span>Points off the commission</span><input type="number" inputMode="decimal" name="commission_off" min="0" max="50" step="0.5" defaultValue={k.commission_off_bps / 100} /></label>
          <label className="field"><span>Featured days a month</span><input type="number" inputMode="numeric" name="featured_days" min="0" max="365" defaultValue={k.featured_days} /></label>
          <label className="field"><span>What it says</span><input name="blurb" maxLength={200} defaultValue={k.blurb} /></label></div></Do>] : [])])} />
      {st.role === 'admin' ? <><h2>Give a plan by hand</h2>
        <Do name="plan_grant" label="Give the plan" done="Given."><div className="grid2">
          <label className="field"><span>Lister&rsquo;s email</span><input type="email" name="email" required /></label>
          <label className="field"><span>Plan</span><select name="product" defaultValue="lister_plus"><option value="lister_plus">Plus</option><option value="lister_pro">Pro</option><option value="store_domain">Store on its own domain</option></select></label>
          <label className="field"><span>Until</span><input type="date" name="until" required /></label></div></Do></> : null}
    </>
  );
}
