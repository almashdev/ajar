import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { bringBusiness } from '@/server/actions/call-booking';
import { FINDER_STATE, type FinderPage } from '@/features/leads/names';

// Leads you bring (0290): only for a member an Admin made a lead finder. They bring a business, we contact it, and read here where the fee stands.
export const metadata = privateMeta('Leads you bring');
export const dynamic = 'force-dynamic';
export default async function Finder() {
  const a = await requireAccount('/account/finder'), d = await api<FinderPage | null>('finder_mine', { account_id: a.id });
  if (!d) notFound();
  return (
    <div className="wrap narrow acct-page">
      <h1>Leads you bring</h1>
      {d.active ? <><p className="muted">Bring us a business that wants to rent out its items. When it lists with us, you get {money(d.fee_cents)}. A person on our team contacts them and prepares your fee.</p>
        <div className="card"><Form action={bringBusiness} submit="Send" testId="finder-bring">
          <div className="grid2"><label className="field"><span>Name of the business</span><input name="business" maxLength={80} required autoComplete="off" /></label><label className="field"><span>Their phone number</span><input name="phone" type="tel" required autoComplete="off" /></label></div>
          <label className="field"><span>What do they rent out? (optional)</span><textarea name="note" maxLength={1000} rows={2} /></label>
          <label className="check"><input type="checkbox" name="agreed" required /> <span>I asked them, and they agreed that Ajar calls them</span></label></Form></div></> : <p className="muted">You cannot bring new businesses now. Your list stays here.</p>}
      <h2>What you brought</h2>
      {d.rows.length ? <ul className="updates" data-testid="finder-rows">{d.rows.map((r) => <li key={r.id}><small>{day(r.created_at)}</small><strong>{r.business}</strong><span className="small muted">{FINDER_STATE[r.state]}{r.state === 'none' ? '' : `. Fee: ${money(r.fee_cents)}`}{r.why ? `. ${r.why}` : ''}</span></li>)}</ul> : <p className="muted">Nothing yet.</p>}
    </div>
  );
}
