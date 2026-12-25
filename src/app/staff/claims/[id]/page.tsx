import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff, mayChange, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { money } from '@/lib/format';
import { Results, type Check } from '@/features/handover/Results';
import { CLAIM_KIND as KIND, CLAIM_STATE as STATE } from '@/features/handover/words';
import { Evidence, type Ev } from '@/features/handover/Evidence';
import { EvidenceUpload } from '@/features/handover/EvidenceUpload';

// One claim: both photo sets side by side, the lister's words and the renter's answer; decide, then collect.
interface C { id: string; number: string; request_id: string; title: string; kind: string; status: string; amount_cents: number; approved_cents: number | null; description: string; renter_note: string | null; decision_note: string | null;
  deposit_cents: number | null; currency: string; hold: string | null; kind_label: string | null; collected_cents: number; extra_error: string | null; evidence: Ev[]; missing: string[]; finance_limit_cents: number; handovers: Check[] }
export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const st = await requireStaff(`/staff/claims/${id}`);
  const [c, rentalsWrite, payWrite] = await Promise.all([asStaff<C | null>('staff_read', 'claim', { id }), mayChange('rentals'), mayChange('payments')]);
  if (!c?.id) notFound();
  const decide = c.status === 'open' && (st.role === 'admin' || st.role === 'trust_safety') && rentalsWrite;
  const collect = c.status === 'approved' && (st.role === 'admin' || (st.role === 'finance' && (c.approved_cents ?? 0) <= c.finance_limit_cents)) && payWrite;
  return (<>
    <p><Link href="/staff/claims">All claims</Link> · <Link href={`/staff/requests/${c.request_id}`}>Rental {c.number}</Link></p>
    <h1>Charge on {c.number}: {c.kind_label ?? KIND[c.kind] ?? c.kind}</h1>
    <ul className="stats"><li><strong>{money(c.amount_cents, c.currency)}</strong> asked</li><li><strong>{money(c.deposit_cents ?? 0, c.currency)}</strong> deposit hold ({c.hold === 'authorized' ? 'in place' : 'none in place'})</li><li><strong>{STATE[c.status] ?? c.status}</strong></li></ul>
    <h2>The lister says</h2><p style={{ whiteSpace: 'pre-line' }}>{c.description}</p>
    <h2>The renter says</h2><p>{c.renter_note ?? 'No answer yet.'}</p>
    {c.decision_note ? <><h2>Decision</h2><p>{c.decision_note}{c.approved_cents ? ` (${money(c.approved_cents, c.currency)})` : ''}</p></> : null}
    <Evidence items={c.evidence} missing={c.status === 'open' ? c.missing : []} />
    {(c.status === 'open' || c.status === 'approved') && (st.role === 'admin' || st.role === 'trust_safety') && rentalsWrite ? <details><summary>Add evidence for the team</summary><div style={{ marginTop: 10 }}>
      <EvidenceUpload claim={c.id} staff kinds={[['upload', 'A photo or document'], ['return_photo', 'Stands in for the return check photo'], ['pickup_photo', 'Stands in for the pickup check photo'], ['document', 'The ticket, invoice or report']]} /></div></details> : null}
    {st.role === 'support' ? null : <p><a className="btn btn--ghost btn--sm ghost sm" href={`/staff/claims/${c.id}/kit`}>Download the dispute kit (PDF, with payment facts)</a></p>}
    {c.extra_error ? <p className="note bad">The card on file was not charged: {c.extra_error}</p> : null}
    <h2>Pickup and return, side by side</h2>
    {c.handovers.length ? <div className="grid2">{c.handovers.map((h) => <Results key={h.id} c={h} />)}</div> : <p className="muted">Neither side finished a check on this rental.</p>}
    {decide ? <><h2>Decide</h2>
      <Do name="claim_decide" values={{ id: c.id, approve: 'true' }} label="Approve" done="Approved. The renter was told and Finance is asked to collect it.">{c.missing.length ? <p className="note bad">Approval waits for the evidence listed above.</p> : null}<div className="grid2">
        <label className="field"><span>Amount to approve ({c.currency.toUpperCase()})</span><input type="number" inputMode="decimal" name="amount" min="0.01" step="0.01" max={(c.amount_cents / 100).toFixed(2)} defaultValue={(c.amount_cents / 100).toFixed(2)} /></label>
        <label className="field"><span>Reason both sides read</span><input name="note" minLength={10} maxLength={1000} required /></label></div></Do>
      <Do name="claim_decide" values={{ id: c.id, approve: 'false' }} label="Decline" variant="ghost sm" done="Declined. Both sides were emailed."><label className="field"><span>Reason both sides read</span><input name="note" minLength={10} maxLength={1000} required /></label></Do></> : null}
    {collect ? <Do name="claim_capture" values={{ id: c.id }} label="Collect the charge" variant="danger sm" confirm={`Collect ${money(c.approved_cents ?? 0, c.currency)}? It comes from the deposit hold first (the rest of the hold is let go), then from the renter's card on file.`} done="Collected. The renter and the lister were emailed." /> : null}
    {c.status === 'approved' && !collect ? <p className="muted">Waiting for Finance{(c.approved_cents ?? 0) > c.finance_limit_cents ? ' (above the Finance limit: an Admin collects it)' : ''}.</p> : null}
  </>);
}
