import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { startListerPlan, usePlanFeatured } from '@/server/actions/plan';
import { cancelPlan } from '@/server/actions/store';

// The lister's plan (YP-23): what each plan gives, the plan now, and its featured days.
export const metadata = privateMeta('My plan');
interface K { id: string; name: string; blurb: string; price_cents: number; listing_limit: number | null; commission_off_bps: number; featured_days: number }
interface M { approved: boolean; current: K; featured_left: number; listings: number; packages: K[]; live_listings: Array<{ id: string; title: string }>;
  plan: { product: string; status: string; period_end: string; cancel_at_period_end: boolean; price_cents: number; granted: boolean } | null; card: { brand: string; last4: string } | null }
export default async function MyPlan() {
  const a = await requireAccount('/account/plan');
  const m = await api<M>('plan_mine', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My plan</h1>
      <p data-testid="plan-now">You are on <strong>{m.current.name}</strong>: {m.listings} of {m.current.listing_limit ?? 'unlimited'} listings used{m.current.commission_off_bps ? `, ${m.current.commission_off_bps / 100} points off your commission` : ''}{m.current.featured_days ? `, ${m.featured_left} featured days left this month` : ''}.</p>
      {m.plan ? <div className="card stack">
        <p>{m.plan.status === 'past_due' ? 'The last renewal did not go through: pay now to keep the plan.' : m.plan.granted ? `Given by the team until ${day(m.plan.period_end)}.` : `${money(m.plan.price_cents)} a month, ${m.plan.cancel_at_period_end ? 'ends' : 'renews'} ${day(m.plan.period_end)}${m.card ? ` from your ${m.card.brand} card ending ${m.card.last4}` : ''}.`}</p>
        {m.plan.granted ? null : <Form action={cancelPlan} submit={m.plan.cancel_at_period_end ? 'Keep my plan' : 'Cancel my plan'} variant="ghost sm" className="" confirm={m.plan.cancel_at_period_end ? undefined : 'Cancel? You move to Free at the end of the paid month. Your listings all stay live.'}>
          <input type="hidden" name="product" value={m.plan.product} /><input type="hidden" name="undo" value={String(m.plan.cancel_at_period_end)} /></Form>}
      </div> : null}
      <h2>Plans</h2>
      <div className="grid2">{m.packages.map((k) => (
        <div key={k.id} className="card stack" data-testid={`plan-${k.id}`}>
          <h3 style={{ margin: 0 }}>{k.name} <span className="muted small">{k.price_cents ? `${money(k.price_cents)} a month` : 'Free'}</span></h3>
          <p className="small">{k.blurb}</p>
          <ul className="small"><li>{k.listing_limit ? `Up to ${k.listing_limit} listings` : 'No listing limit'}</li><li>{k.commission_off_bps ? `${k.commission_off_bps / 100} points off your commission` : 'The usual commission'}</li><li>{k.featured_days ? `${k.featured_days} featured days a month` : 'Featuring paid per package'}</li></ul>
          {k.price_cents && m.approved && m.current.id !== k.id ? <Form action={startListerPlan} submit={`Choose ${k.name}`} busyText="Opening"><input type="hidden" name="package" value={k.id} /></Form> : m.current.id === k.id ? <p className="badge ok">Your plan</p> : null}
        </div>))}</div>
      <p className="small muted">Paid by card and renewed each month from the same card. If a plan ends, every listing stays live; only new listings beyond the free limit, the discount and the featured days stop.</p>
      {m.featured_left > 0 && m.live_listings.length ? <><h2>Use your featured days</h2><div className="card"><Form action={usePlanFeatured} submit="Feature it" busyText="Saving" testId="plan-feature">
        <div className="grid2"><label className="field"><span>Listing</span><select name="listing_id">{m.live_listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
          <label className="field"><span>Days</span><input type="number" inputMode="numeric" name="days" min="1" max={m.featured_left} defaultValue={Math.min(7, m.featured_left)} /></label></div></Form></div></> : null}
    </div>
  );
}
