import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { cancelPlan, saveStore, startStorePlan } from '@/server/actions/store';
import { listerTermsSave } from '@/server/actions/addons';

// The lister's own store: free on a subdomain, or on their own domain with the monthly plan.
export const metadata = privateMeta('My store');
interface M { on: boolean; approved: boolean; price_cents: number; cname_target: string; root: string; grace_days: number;
  shop: { handle: string; name: string; store_on: boolean; color: string; tagline: string | null; custom_domain: string | null; domain_status: string; domain_token: string | null; domain_checked_at: string | null; origin: string } | null;
  plan: { status: string; period_end: string; cancel_at_period_end: boolean; price_cents: number; failed_at: string | null; live: boolean } | null; card: { brand: string; last4: string } | null }
const DOMAIN: Record<string, string> = { none: '', pending: 'Waiting for your DNS records', verified: 'Verified', failed: 'Not found yet: check the records' };
export default async function MyStore() {
  const a = await requireAccount('/account/store');
  const [m, t] = await Promise.all([api<M>('store_mine', { account_id: a.id }), api<{ terms: string }>('lister_terms', { account_id: a.id })]);
  const s = m.shop;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My store</h1>
      <p className="muted">Your own rental website with your name, logo and colour, showing only your items. Renters book and pay on it, and it never shows the marketplace. Free on {m.root}; on your own domain for {money(m.price_cents)} a month.</p>
      <section className="card stack" aria-labelledby="terms-h" data-testid="store-terms-form">
        <h2 id="terms-h" style={{ marginTop: 0 }}>My rental terms for all my items</h2>
        <p className="small muted">Your own terms for every item you rent out, on Ajar and on your store. Renters read them on each listing and sign them with the rental agreement before they pay. Ajar&rsquo;s own terms always apply too; terms on one listing are added after these.</p>
        <Form action={listerTermsSave} submit="Save my terms" busyText="Saving"><label className="field"><span>Terms (optional)</span><textarea name="terms" maxLength={4000} rows={6} defaultValue={t.terms} placeholder="Clean it before return. Report damage the same day." /></label></Form>
      </section>
      {!m.approved ? <p className="note">Your store opens once your lister profile is approved.</p> : !s ? <p className="note">Set up <Link href="/account/shop">your shop page</Link> first: your store uses its name, logo, banner and introduction.</p> : <>
        <div className="card">
          <Form action={saveStore} submit="Save my store" busyText="Saving" testId="store-form">
            <label className="field"><span>Store</span><select name="store_on" defaultValue={String(s.store_on)}><option value="true">Open</option><option value="false">Closed</option></select><small>Its address: <strong>{s.handle}.{m.root}</strong></small></label>
            <label className="field"><span>Tagline</span><input name="tagline" maxLength={160} defaultValue={s.tagline ?? ''} placeholder="Party gear for every celebration in Mississauga" /></label>
            <label className="field"><span>Colour</span><input type="color" name="color" defaultValue={s.color} /></label>
            <label className="field"><span>Your own domain (optional)</span><input name="custom_domain" defaultValue={s.custom_domain ?? ''} placeholder="rentals.example.com" /><small>Needs the own-domain plan below.</small></label>
          </Form>
        </div>
        {s.store_on ? <p>Your store is open at <a href={s.origin} target="_blank" rel="noopener">{s.origin}</a>.</p> : null}
        {s.custom_domain ? <div className="card stack" data-testid="dns">
          <h2 style={{ marginTop: 0 }}>Connect {s.custom_domain}</h2>
          <p>Status: <strong>{DOMAIN[s.domain_status] ?? s.domain_status}</strong>{s.domain_checked_at ? ` (checked ${day(s.domain_checked_at)})` : ''}</p>
          <p className="small">At the company where you bought your domain, add these two DNS records. We check every few minutes and email you when it works; the secure certificate is made by itself.</p>
          <dl className="kv"><dt>CNAME</dt><dd><code>{s.custom_domain}</code> pointing to <code>{m.cname_target}</code></dd><dt>TXT</dt><dd><code>_ajar-verify.{s.custom_domain}</code> with the value <code>{s.domain_token}</code></dd></dl>
        </div> : null}
        <h2>Own-domain plan</h2>
        {m.plan ? <div className="card stack" data-testid="plan">
          <p><strong>{m.plan.status === 'past_due' ? 'Payment failed' : m.plan.cancel_at_period_end ? 'Cancelled' : 'On'}</strong> · {money(m.plan.price_cents)} a month · {m.plan.cancel_at_period_end ? 'ends' : 'renews'} {day(m.plan.period_end)}{m.card ? ` from your ${m.card.brand} card ending ${m.card.last4}` : ''}</p>
          {m.plan.status === 'past_due' ? <><p className="note bad">The last renewal did not go through. Your domain keeps working for {m.grace_days} days from the failure; pay now to keep it.</p><Form action={startStorePlan} submit="Pay now by card" busyText="Opening" /></> : null}
          <Form action={cancelPlan} submit={m.plan.cancel_at_period_end ? 'Keep my plan' : 'Cancel my plan'} variant="ghost sm" className="" confirm={m.plan.cancel_at_period_end ? undefined : 'Cancel? Your store goes back to its free address at the end of the paid month.'}>
            <input type="hidden" name="product" value="store_domain" /><input type="hidden" name="undo" value={String(m.plan.cancel_at_period_end)} /></Form>
        </div> : s.store_on ? <div className="card"><p>Put your store on your own domain for {money(m.price_cents)} a month. Paid by card, renewed each month from the same card, cancel any time: your store goes back to {s.handle}.{m.root} at the end of the paid month.</p><Form action={startStorePlan} submit="Start the own-domain plan" busyText="Opening" testId="plan-start" /></div> : <p className="muted">Open your store first.</p>}
      </>}
    </div>
  );
}
