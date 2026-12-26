import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { Results, type Check } from '@/features/handover/Results';
import { CLAIM_KIND as KIND } from '@/features/handover/words';
import { Evidence, type Ev } from '@/features/handover/Evidence';
import { EvidenceUpload } from '@/features/uploads/parts';
import { claimAnswer, claimNote, claimOpen, claimWithdraw } from '@/server/actions/trust';

// Charges: the lister opens one of the types that apply to the item's category, with its evidence (check photos and
// the timeline are gathered automatically); the renter answers and adds their own; Trust and Safety decide. The amount
// comes from the deposit hold first, then the card on file. Both sides download the same dispute kit.
export const metadata = privateMeta('Charges');
interface T { code: string; label: string; help: string; cents: number | null; per_day: boolean; late_ok: boolean }
interface C { id: string; number: string; kind_label: string | null; collected_cents: number; answer_by: string | null; evidence: Ev[]; missing: string[]; kind: string; status: string; amount_cents: number; approved_cents: number | null; description: string; renter_note: string | null; decision_note: string | null; created_at: string; handovers: Check[] }
interface V { role: 'lister' | 'renter'; number: string; status: string; deposit_cents: number | null; currency: string; price_day_cents: number; can_open: boolean; late_window: boolean; types: T[]; answer_days: number; late_days: number; late_fee_percent: number; claims: C[] }
const STATE: Record<string, string> = { open: 'With Trust and Safety', approved: 'Approved, being collected', declined: 'Declined', charged: 'Collected', withdrawn: 'Withdrawn' };
export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const a = await requireAccount(`/account/requests/${id}/claim`);
  const v = await api<V | null>('claim_view', { account_id: a.id, id });
  if (!v) notFound();
  const late = v.late_days > 0 ? Math.round((v.price_day_cents * v.late_fee_percent) / 100) * v.late_days : 0;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href={`/account/requests/${id}`}>Back to rental {v.number}</Link></p>
      <h1>Charges on rental {v.number}</h1>
      {v.claims.map((c) => (
        <section key={c.id} className="card stack" data-testid="claim">
          <p><strong>{c.kind_label ?? KIND[c.kind] ?? c.kind}</strong> {c.number}: {money(c.approved_cents ?? c.amount_cents, v.currency)} · {STATE[c.status] ?? c.status} · {day(c.created_at)}</p>
          {c.status === 'charged' && c.approved_cents && c.collected_cents < c.approved_cents ? <p className="small">{money(c.approved_cents - c.collected_cents, v.currency)} of it is still to pay.{v.role === 'renter' ? <> <Link href={`/account/requests/${id}#owed`}>Pay it on the rental page</Link></> : ' The renter can pay it from their rental page; it comes to you.'}</p> : null}
          {c.status === 'open' && c.answer_by && v.role === 'renter' ? <p className="small muted">Answer by {day(c.answer_by)}. Nothing is charged before Trust and Safety decide.</p> : null}
          <p style={{ whiteSpace: 'pre-line' }}>{c.description}</p>
          {c.renter_note ? <p className="small"><strong>The renter answered:</strong> {c.renter_note}</p> : null}
          {c.decision_note ? <p className="small"><strong>Trust and Safety:</strong> {c.decision_note}</p> : null}
          {c.status === 'open' && v.role === 'renter' ? <Form action={claimAnswer} submit="Send my answer"><input type="hidden" name="claim_id" value={c.id} /><label className="field"><span>Your side, in a few sentences</span><textarea name="note" maxLength={2000} required defaultValue={c.renter_note ?? ''} /></label></Form> : null}
          {c.status === 'open' && v.role === 'lister' ? <Form action={claimWithdraw} submit="Withdraw the claim" variant="ghost sm" className="" confirm="Withdraw this claim?"><input type="hidden" name="claim_id" value={c.id} /></Form> : null}
          <Evidence items={c.evidence} missing={c.status === 'open' ? c.missing : []} />
          {c.status === 'open' ? <details><summary>Add evidence</summary><div className="stack" style={{ marginTop: 10 }}><EvidenceUpload claim={c.id} />
            <Form action={claimNote} submit="Add the note" variant="ghost sm"><input type="hidden" name="claim_id" value={c.id} /><label className="field"><span>Or add a written note</span><textarea name="label" minLength={10} maxLength={200} required /></label></Form></div></details> : null}
          <p><a className="btn btn--ghost btn--sm ghost sm" href={`/account/requests/${id}/claim/${c.id}/kit`} data-testid="kit-link">Download the dispute kit (PDF)</a></p>
          <details><summary>Pickup and return checks</summary><div className="grid2" style={{ marginTop: 10 }}>{c.handovers.length ? c.handovers.map((h) => <Results key={h.id} c={h} />) : <p className="muted">Neither side finished a check.</p>}</div></details>
        </section>))}
      {v.can_open ? <><h2>Open a charge</h2>
        <p className="small muted">{v.late_window ? 'The return window has passed: only charges that can arrive late (a ticket, roadside help, an item never returned) can still be opened.' : 'Open it while the item is out or within the return window.'} It is collected from the deposit hold ({money(v.deposit_cents ?? 0, v.currency)}) first and then from the renter's card on file, once Trust and Safety approve it. The renter has {v.answer_days} days to answer.{late ? ` For ${v.late_days} late ${v.late_days === 1 ? 'day' : 'days'} the usual charge is ${money(late, v.currency)}.` : ''}</p>
        <Form action={claimOpen} submit="Send the charge" testId="claim-form"><input type="hidden" name="id" value={id} />
          <label className="field"><span>What happened</span><select name="kind" defaultValue={v.late_days ? 'late' : v.late_window ? '' : 'damage'} required>{v.late_window ? <option value="">Choose</option> : null}{v.types.filter((x) => !v.late_window || x.late_ok).map((x) => <option key={x.code} value={x.code}>{x.label}{x.cents ? ` (usually ${money(x.cents, v.currency)})` : ''}</option>)}</select></label>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{v.types.filter((x) => !v.late_window || x.late_ok).map((x) => <li key={x.code}><strong>{x.label}:</strong> {x.help}</li>)}</ul>
          <label className="field"><span>Amount you ask for ({v.currency.toUpperCase()})</span><input type="number" name="amount" min="1" step="0.01" inputMode="decimal" required defaultValue={late ? (late / 100).toFixed(2) : ''} /></label>
          <label className="field"><span>Describe it</span><textarea name="description" minLength={20} maxLength={2000} required /></label></Form></> : v.claims.length ? null : <p className="muted">No charges on this rental.</p>}
    </div>
  );
}
