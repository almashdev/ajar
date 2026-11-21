import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money, when } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { buyFeatured, savePromo, topUpAds } from '@/server/actions/sponsored';

// Sponsored listings for a lister: featured placement by package (YP-29) and promoted listings paid per click from a
// prepaid ad balance (YP-34), with the numbers of the last 30 days. Renters always see these marked Sponsored.
export const metadata = privateMeta('Promote my listings');
interface Pkg { id: string; name: string; placement: string; days: number; price_cents: number }
interface Camp { id: string; listing_id: string; title: string; bid_cents: number; daily_cap_cents: number; budget_cents: number | null; spent_cents: number; status: string; stopped_reason: string | null; today_cents: number;
  impressions: number; clicks: number; spend_30_cents: number; days: Array<{ day: string; impressions: number; clicks: number; spend_cents: number }> }
interface M { on: boolean; balance_cents: number; topup_min_cents: number; min_cpc_cents: number; max_cpc_cents: number; min_daily_cents: number; packages: Pkg[];
  listings: Array<{ id: string; title: string; slug: string; featured: boolean; home: boolean }>; features: Array<{ id: string; title: string; placement: string; starts_at: string; ends_at: string; status: string }>;
  campaigns: Camp[]; ledger: Array<{ at: string; kind: string; amount_cents: number; note: string | null }> }
const STATUS: Record<string, string> = { active: 'Showing', paused: 'Paused', out_of_budget: 'Stopped: out of money', ended: 'Ended', waiting: 'Starts soon', cancelled: 'Stopped by Ajar' };
const KIND: Record<string, string> = { topup: 'Top-up', featured: 'Featured placement', grant: 'Credit from Ajar', refund: 'Correction', click: 'Clicks' };
const d2 = (c: number) => (c / 100).toFixed(2);
export default async function Promote() {
  const a = await requireAccount('/account/promote');
  const m = await api<M>('sponsored_mine', { account_id: a.id });
  const free = m.listings.filter((l) => !m.campaigns.some((c) => c.listing_id === l.id));
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Promote my listings</h1>
      <p className="muted">Put your items in front of more renters. Paid places are always marked <strong>Sponsored</strong> to renters, and you only pay for what you choose.</p>
      {!m.on ? <p className="note">Sponsored listings are switched off right now.</p> : null}
      {!m.listings.length ? <p className="note">You need a live listing first. <Link href="/account/listings/new">List an item</Link>.</p> : null}

      <h2>Your ad balance</h2>
      <ul className="stats" data-testid="ad-balance"><li><strong>{money(m.balance_cents)}</strong> to spend</li></ul>
      <p className="small muted">Promoted listings are paid from this balance, click by click. Featured placement can be paid from it or by card.</p>
      <div className="card"><Form action={topUpAds} submit="Top up by card" busyText="Opening" testId="topup">
        <label className="field"><span>Amount (CAD)</span><input type="number" inputMode="numeric" name="amount" min={m.topup_min_cents / 100} max="5000" step="1" defaultValue={Math.max(25, m.topup_min_cents / 100)} required /><small>At least {money(m.topup_min_cents)}. Unspent balance stays yours for your next promotion.</small></label>
      </Form></div>

      <h2>Feature a listing</h2>
      <p className="small muted">A featured listing comes first in its category for the days you choose, with a Featured mark. Home page packages also show it on the Ajar home page.</p>
      {m.listings.length && m.packages.length ? <div className="card"><Form action={buyFeatured} submit="Feature it" busyText="Opening" testId="feature">
        <div className="grid2">
          <label className="field"><span>Listing</span><select name="listing_id" required>{m.listings.map((l) => <option key={l.id} value={l.id}>{l.title}{l.featured ? ' (featured now)' : ''}</option>)}</select></label>
          <label className="field"><span>Package</span><select name="package" required>{m.packages.map((k) => <option key={k.id} value={k.id}>{k.name}: {money(k.price_cents)}</option>)}</select></label>
          <label className="field"><span>Pay with</span><select name="pay" defaultValue={m.balance_cents > 0 ? 'ad_balance' : 'card'}><option value="card">Card</option><option value="ad_balance">Ad balance ({money(m.balance_cents)})</option></select></label>
        </div>
        <p className="small muted">Featuring a listing that is featured now adds the days after the current period ends.</p>
      </Form></div> : null}
      {m.features.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Featured placements"><table className="tbl"><thead><tr><th scope="col">Listing</th><th scope="col">Where</th><th scope="col">From</th><th scope="col">Until</th><th scope="col">State</th></tr></thead><tbody>
        {m.features.map((f) => <tr key={f.id}><td>{f.title}</td><td>{f.placement === 'home' ? 'Home page and category' : 'Top of its category'}</td><td>{day(f.starts_at)}</td><td>{day(f.ends_at)}</td><td>{STATUS[f.status] ?? f.status}</td></tr>)}</tbody></table></div> : null}

      <h2>Promoted listings, pay per click</h2>
      <p className="small muted">Your listing shows in a Sponsored place above the results when renters search its category or area. You pay your bid only when someone opens it: never for a robot, never twice for the same person within a short time, and never above your daily cap or total budget. It stops by itself when the money runs out.</p>
      {m.campaigns.map((c) => (
        <div key={c.id} className="card stack" data-testid="campaign">
          <h3 style={{ margin: 0 }}>{c.title} <span className="badge">{STATUS[c.status] ?? c.status}</span></h3>
          <ul className="stats"><li><strong>{c.impressions}</strong> times shown</li><li><strong>{c.clicks}</strong> clicks</li><li><strong>{c.impressions ? ((c.clicks / c.impressions) * 100).toFixed(1) : '0.0'}%</strong> clicked</li><li><strong>{money(c.spend_30_cents)}</strong> spent</li></ul>
          <p className="small muted">Last 30 days. Today {money(c.today_cents)} of {money(c.daily_cap_cents)}. All time {money(c.spent_cents)}{c.budget_cents ? ` of ${money(c.budget_cents)}` : ''}.</p>
          {c.days.length ? <details><summary>By day</summary><div className="scroll" tabIndex={0} role="region" aria-label="By day"><table className="tbl"><thead><tr><th scope="col">Day</th><th scope="col">Shown</th><th scope="col">Clicks</th><th scope="col">Spent</th></tr></thead><tbody>
            {c.days.map((x) => <tr key={x.day}><td>{day(x.day)}</td><td>{x.impressions}</td><td>{x.clicks}</td><td>{money(x.spend_cents)}</td></tr>)}</tbody></table></div></details> : null}
          <Form action={savePromo} submit="Save changes" busyText="Saving"><input type="hidden" name="listing_id" value={c.listing_id} />
            <div className="grid2">
              <label className="field"><span>Bid per click (CAD)</span><input type="number" inputMode="decimal" name="bid" min={m.min_cpc_cents / 100} max={m.max_cpc_cents / 100} step="0.05" defaultValue={d2(c.bid_cents)} required /></label>
              <label className="field"><span>Daily cap (CAD)</span><input type="number" inputMode="numeric" name="daily_cap" min={m.min_daily_cents / 100} step="1" defaultValue={d2(c.daily_cap_cents)} required /></label>
              <label className="field"><span>Total budget (CAD, optional)</span><input type="number" inputMode="numeric" name="budget" min="1" step="1" defaultValue={c.budget_cents ? d2(c.budget_cents) : ''} /></label>
            </div></Form>
          <p className="row">{c.status === 'active' ? <Form action={savePromo} submit="Pause" variant="ghost sm" className=""><input type="hidden" name="what" value="pause" /><input type="hidden" name="id" value={c.id} /></Form>
            : <Form action={savePromo} submit="Show it again" variant="ghost sm" className=""><input type="hidden" name="what" value="resume" /><input type="hidden" name="id" value={c.id} /></Form>}
            <Form action={savePromo} submit="End this promotion" variant="ghost sm" className="" confirm="End this promotion? Your balance stays yours."><input type="hidden" name="what" value="end" /><input type="hidden" name="id" value={c.id} /></Form></p>
        </div>
      ))}
      {free.length ? <div className="card"><h3 style={{ marginTop: 0 }}>Promote a listing</h3><Form action={savePromo} submit="Promote it" busyText="Saving" testId="promo-new">
        <div className="grid2">
          <label className="field"><span>Listing</span><select name="listing_id" required>{free.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
          <label className="field"><span>Bid per click (CAD)</span><input type="number" inputMode="decimal" name="bid" min={m.min_cpc_cents / 100} max={m.max_cpc_cents / 100} step="0.05" defaultValue={d2(Math.max(m.min_cpc_cents, 50))} required /><small>From {money(m.min_cpc_cents)} to {money(m.max_cpc_cents)}. A higher bid shows first.</small></label>
          <label className="field"><span>Daily cap (CAD)</span><input type="number" inputMode="numeric" name="daily_cap" min={m.min_daily_cents / 100} step="1" defaultValue={Math.max(5, m.min_daily_cents / 100)} required /></label>
          <label className="field"><span>Total budget (CAD, optional)</span><input type="number" inputMode="numeric" name="budget" min="1" step="1" /><small>Leave empty to run until your balance runs out.</small></label>
        </div></Form></div> : null}

      {m.ledger.length ? <><h2>Balance history</h2><div className="scroll" tabIndex={0} role="region" aria-label="Balance history"><table className="tbl"><thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Amount</th></tr></thead><tbody>
        {m.ledger.map((g, i) => <tr key={i}><td>{when(g.at)}</td><td>{KIND[g.kind] ?? g.kind}{g.note ? `: ${g.note}` : ''}</td><td>{money(g.amount_cents)}</td></tr>)}</tbody></table></div></> : null}
    </div>
  );
}
