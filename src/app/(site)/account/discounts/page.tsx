import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { redeemPoints } from '@/server/actions/promo';

// My discounts (row 100): codes sent to me, what codes saved me, and reward points turned into wallet credit.
export const metadata = privateMeta('My discounts');
export const dynamic = 'force-dynamic';
interface M { rewards_on: boolean; saved_cents: number; points: { earned: number; spent: number; balance: number; per_dollar: number; redeem_points: number; redeem_cents: number };
  codes: Array<{ code: string; label: string; expires_at: string | null; used: boolean; live: boolean }> }
export default async function MyDiscounts() {
  const a = await requireAccount('/account/discounts');
  const m = await api<M>('my_discounts', { account_id: a.id });
  const p = m.points;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My discounts</h1>
      <p className="muted">Enter a code on the rent form, under Promo code. Codes have saved you {money(m.saved_cents)} so far. Ajar pays every discount: the lister gets their full share.</p>
      <h2>My codes</h2>
      {m.codes.length ? <ul className="files" data-testid="my-codes">{m.codes.map((c) => <li key={c.code}><strong>{c.code}</strong>: {c.label}{c.used ? ' (used)' : !c.live ? ' (expired)' : c.expires_at ? `, until ${day(c.expires_at)}` : ''}</li>)}</ul>
        : <p className="muted">No codes yet. Codes come from games on the site and from Ajar&rsquo;s emails.</p>}
      {m.rewards_on ? <section className="card stack" aria-labelledby="pts-h" data-testid="rewards">
        <h2 id="pts-h" style={{ marginTop: 0 }}>Reward points</h2>
        <p>You have <strong>{p.balance}</strong> points. You earn {p.per_dollar} {p.per_dollar === 1 ? 'point' : 'points'} for each dollar of every finished rental. {p.redeem_points} points become {money(p.redeem_cents)} of wallet credit.</p>
        {p.balance >= p.redeem_points ? <Form action={redeemPoints} submit={`Turn ${p.redeem_points} points into ${money(p.redeem_cents)}`} busyText="Adding" /> : <p className="small muted">{p.redeem_points - p.balance} more points to your next credit.</p>}
      </section> : null}
    </div>
  );
}
