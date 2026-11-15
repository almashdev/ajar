import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { Results, type Check } from '@/features/handover/Results';
import { CLAIM_KIND as KIND } from '@/features/handover/words';
import { claimAnswer, claimOpen, claimWithdraw } from '@/server/actions/trust';

// Claims (Damage and claims, Extra charges): the lister asks within the return window, with the pickup and return
// checks side by side; the renter answers; Trust and Safety decide and the amount comes from the deposit hold.
export const metadata = privateMeta('Claims');
interface C { id: string; kind: string; status: string; amount_cents: number; approved_cents: number | null; description: string; renter_note: string | null; decision_note: string | null; created_at: string; handovers: Check[] }
interface V { role: 'lister' | 'renter'; number: string; status: string; deposit_cents: number | null; currency: string; price_day_cents: number; can_open: boolean; late_days: number; late_fee_percent: number; claims: C[] }
const STATE: Record<string, string> = { open: 'With Trust and Safety', approved: 'Approved, being collected', declined: 'Declined', charged: 'Collected from the deposit hold', withdrawn: 'Withdrawn' };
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
      <h1>Claims on rental {v.number}</h1>
      {v.claims.map((c) => (
        <section key={c.id} className="card stack" data-testid="claim">
          <p><strong>{KIND[c.kind] ?? c.kind}</strong>: {money(c.approved_cents ?? c.amount_cents, v.currency)} · {STATE[c.status] ?? c.status} · {day(c.created_at)}</p>
          <p style={{ whiteSpace: 'pre-line' }}>{c.description}</p>
          {c.renter_note ? <p className="small"><strong>The renter answered:</strong> {c.renter_note}</p> : null}
          {c.decision_note ? <p className="small"><strong>Trust and Safety:</strong> {c.decision_note}</p> : null}
          {c.status === 'open' && v.role === 'renter' ? <Form action={claimAnswer} submit="Send my answer"><input type="hidden" name="claim_id" value={c.id} /><label className="field"><span>Your side, in a few sentences</span><textarea name="note" maxLength={2000} required defaultValue={c.renter_note ?? ''} /></label></Form> : null}
          {c.status === 'open' && v.role === 'lister' ? <Form action={claimWithdraw} submit="Withdraw the claim" variant="ghost sm" className="" confirm="Withdraw this claim?"><input type="hidden" name="claim_id" value={c.id} /></Form> : null}
          <div className="grid2">{c.handovers.map((h) => <Results key={h.id} c={h} />)}</div>
        </section>))}
      {v.can_open ? <><h2>Open a claim</h2>
        <p className="small muted">Open it while the item is out or within the return window. The amount comes from the deposit hold ({money(v.deposit_cents ?? 0, v.currency)}) once Trust and Safety approve it.{late ? ` For ${v.late_days} late ${v.late_days === 1 ? 'day' : 'days'} the usual claim is ${money(late, v.currency)}.` : ''}</p>
        <Form action={claimOpen} submit="Send the claim" testId="claim-form"><input type="hidden" name="id" value={id} />
          <label className="field"><span>What happened</span><select name="kind" defaultValue={v.late_days ? 'late' : 'damage'}>{Object.entries(KIND).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
          <label className="field"><span>Amount you ask for ({v.currency.toUpperCase()})</span><input type="number" name="amount" min="1" step="0.01" required defaultValue={late ? (late / 100).toFixed(2) : ''} /></label>
          <label className="field"><span>Describe it</span><textarea name="description" minLength={20} maxLength={2000} required /></label></Form></> : v.claims.length ? null : <p className="muted">No claims on this rental.</p>}
    </div>
  );
}
