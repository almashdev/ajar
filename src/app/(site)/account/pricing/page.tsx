import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { RuleFields, ruleSays, KIND_WORDS, type Rule } from '@/features/market/RuleFields';
import { priceRuleSave } from '@/server/actions/market';

// Price rules (YP-26): a lister moves day prices on dates, on days of the week or by how far ahead a rental is booked.
// Renters always see the final price; the cap and the floor hold every day.
export const metadata = privateMeta('My pricing');
export default async function Pricing() {
  const a = await requireAccount('/account/pricing');
  const m = await api<{ mine: Rule[]; team: Rule[]; listings: Array<{ id: string; title: string }>; categories: Array<{ id: string; name: string }>; cap: number; floor: number }>('price_rules_mine', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My pricing</h1>
      <p>Charge more on busy dates and weekends, or less for early bookings and quiet weeks. Renters see the final price for their days before they send a request. On any day the change stays between {m.floor}% and +{m.cap}%.</p>
      <p className="small muted">When rules overlap, the most specific one counts: a listing&rsquo;s rule, then yours for a category, then yours for all, then ours. A lead-time rule adds to a date or weekday rule. Agreed prices (offers and quotes) never move.</p>
      <h2>My rules</h2>
      {m.mine.length ? <ul data-testid="rules-mine">{m.mine.map((r) => <li key={r.id} className="row"><span><strong>{r.name}</strong> ({KIND_WORDS[r.kind]}): {ruleSays(r)}</span>
        <Form action={priceRuleSave} submit="Remove" variant="ghost sm" className="" confirm="Remove this rule?"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="remove" value="true" /></Form></li>)}</ul>
        : <p className="muted">No rules yet. Your listings use their day and week prices as they are.</p>}
      <details className="card" open={!m.mine.length}><summary>Add a rule</summary>
        <Form action={priceRuleSave} submit="Save the rule" testId="rule-new"><RuleFields categories={m.categories} listings={m.listings} /></Form></details>
      {m.team.length ? <><h2>Ajar rules for your categories</h2><ul>{m.team.map((r) => <li key={r.id}><strong>{r.name}</strong>: {ruleSays(r)}</li>)}</ul></> : null}
    </div>
  );
}
