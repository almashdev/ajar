import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';

// Sponsored listings across Ajar: what is featured now, every promoted listing with its numbers (bot hits counted
// apart and never charged), the money of the last 30 days and the balances listers hold. Admin sets the packages;
// Admin and Finance add credit; Admin and Trust and Safety stop a placement; Admin and Marketing feature for free.
interface S { packages: Array<{ id: string; name: string; placement: string; days: number; price_cents: number; active: boolean; sort: number }>; revenue_30_cents: number; balances_cents: number;
  features: Array<{ id: string; title: string; slug: string; lister: string; placement: string; starts_at: string; ends_at: string; granted: boolean }>;
  campaigns: Array<{ id: string; title: string; slug: string; lister: string; bid_cents: number; daily_cap_cents: number; budget_cents: number | null; spent_cents: number; status: string; balance_cents: number; impressions: number; clicks: number; bot_hits: number }> }
const STATUS: Record<string, string> = { active: 'Showing', paused: 'Paused', out_of_budget: 'Out of money' };
export default async function Sponsored() {
  const st = await requireStaff('/staff/sponsored');
  const s = await asStaff<S>('staff_read', 'sponsored');
  const r = st.role;
  return (
    <>
      <h1>Sponsored listings</h1>
      <ul className="stats"><li><strong>{money(s.revenue_30_cents)}</strong> earned, last 30 days</li><li><strong>{money(s.balances_cents)}</strong> in listers&rsquo; ad balances</li><li><strong>{s.features.length}</strong> featured now</li><li><strong>{s.campaigns.filter((c) => c.status === 'active').length}</strong> promoted now</li></ul>
      <h2>Featured now</h2>
      <Table label="Featured now" empty="Nothing is featured right now." head={['Listing', 'Lister', 'Where', 'Until', '']} rows={s.features.map((f) => [<Link key="l" href={`/listing/${f.slug}`}>{f.title}</Link>, f.lister, f.placement === 'home' ? 'Home and category' : 'Category', `${day(f.ends_at)}${f.granted ? ' (free)' : ''}`,
        r === 'admin' || r === 'trust_safety' ? <Do key="s" name="sponsored_stop" values={{ id: f.id, what: 'feature' }} label="Stop" variant="ghost sm" confirm="Stop this featured placement? The lister is not refunded by this button." /> : null])} />
      <h2>Promoted listings</h2>
      <Table label="Promoted listings" empty="No promoted listings yet." head={['Listing', 'Lister', 'Bid', 'Daily cap', 'Spent', 'Balance', 'Shown, 30 days', 'Clicks', 'Bot hits', 'State', '']} rows={s.campaigns.map((c) => [<Link key="l" href={`/listing/${c.slug}`}>{c.title}</Link>, c.lister, money(c.bid_cents), money(c.daily_cap_cents),
        `${money(c.spent_cents)}${c.budget_cents ? ` of ${money(c.budget_cents)}` : ''}`, money(c.balance_cents), String(c.impressions), String(c.clicks), String(c.bot_hits), STATUS[c.status] ?? c.status,
        (r === 'admin' || r === 'trust_safety') && c.status === 'active' ? <Do key="s" name="sponsored_stop" values={{ id: c.id, what: 'campaign' }} label="Pause" variant="ghost sm" confirm="Pause this promoted listing? The lister can start it again." /> : null])} />
      {r === 'admin' || r === 'marketing' ? <><h2>Feature a listing for free</h2>
        <Do name="feature_grant" label="Feature it" done="Featured."><div className="grid2">
          <label className="field"><span>Listing address (the part after /listing/)</span><input name="slug" required /></label>
          <label className="field"><span>Where</span><select name="placement" defaultValue="category"><option value="category">Top of its category</option><option value="home">Home page and category</option></select></label>
          <label className="field"><span>Days</span><input type="number" inputMode="numeric" name="days" min="1" max="90" defaultValue="7" /></label></div></Do></> : null}
      {r === 'admin' || r === 'finance' ? <><h2>Add ad credit</h2>
        <Do name="ad_credit" label="Add credit" done="Credit added."><div className="grid2">
          <label className="field"><span>Member&rsquo;s email</span><input type="email" name="email" required /></label>
          <label className="field"><span>Amount (CAD; below zero takes credit back)</span><input type="number" inputMode="decimal" name="amount" step="0.01" required /></label>
          <label className="field"><span>Why</span><input name="note" maxLength={200} required /></label></div></Do></> : null}
      <h2>Featured packages</h2>
      <Table label="Featured packages" head={['Package', 'Where', 'Days', 'Price', ...(r === 'admin' ? ['Change'] : [])]} rows={s.packages.map((k) => [k.name, k.placement === 'home' ? 'Home and category' : 'Category', String(k.days), `${money(k.price_cents)}${k.active ? '' : ' (off)'}`,
        ...(r === 'admin' ? [<Do key="e" name="feature_package_set" values={{ id: k.id, placement: k.placement, sort: String(k.sort) }} label="Save" done="Saved."><div className="grid2">
          <label className="field"><span>Name</span><input name="name" defaultValue={k.name} required /></label>
          <label className="field"><span>Days</span><input type="number" inputMode="numeric" name="days" min="1" max="365" defaultValue={k.days} /></label>
          <label className="field"><span>Price (CAD)</span><input type="number" inputMode="decimal" name="price" min="0" step="0.01" defaultValue={(k.price_cents / 100).toFixed(2)} /></label>
          <label className="field"><span>Offered</span><select name="active" defaultValue={String(k.active)}><option value="true">Yes</option><option value="false">No</option></select></label></div></Do>] : [])])} />
      <p className="small muted">Bids, caps, the click window and the number of promoted places are in Admin, Settings, under sponsored.</p>
    </>
  );
}
