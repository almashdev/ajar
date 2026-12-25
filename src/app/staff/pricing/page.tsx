import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { RuleFields, ruleSays, KIND_WORDS, type Rule } from '@/features/market/RuleFields';

// Price rules (YP-26): Ajar's rules per category or for all, by dates, weekdays or booking lead time. A lister's own
// rule comes first; the cap and the floor are settings. Admin and Marketing change them; listers with live listings
// in the category are emailed.
export default async function Pricing() {
  const st = await requireStaff('/staff/pricing');
  const d = await asStaff<{ team: Rule[]; listers: number; categories: Array<{ id: string; name: string }>; cap: number; floor: number }>('staff_read', 'price_rules');
  const edit = st.role === 'admin' || st.role === 'marketing';
  return (<>
    <h1>Price rules</h1>
    <p className="muted">On any day a price moves at most between {d.floor}% and +{d.cap}% (an Admin sets both limits in Settings). Listers have {d.listers === 1 ? '1 rule' : `${d.listers} rules`} of their own, which come before these. Agreed prices never move.</p>
    {d.team.length ? <ul className="plain stack" data-testid="rules-team">{d.team.map((r) => <li key={r.id} className="card row" style={{ justifyContent: 'space-between' }}><span><strong>{r.name}</strong> ({KIND_WORDS[r.kind]}): {ruleSays(r)}</span>
      {edit ? <Do name="price_rule_save" values={{ id: r.id, remove: 'true' }} label="Remove" variant="ghost sm" confirm="Remove this rule?" done="Removed." /> : null}</li>)}</ul> : <p className="muted">No team rules.</p>}
    {edit ? <><h2>Add a rule</h2><Do name="price_rule_save" label="Save the rule" done="Saved. Listers in the category are emailed."><RuleFields categories={d.categories} /></Do></> : null}
  </>);
}
