import Link from 'next/link';
import { owedLine, PAY_STATE, payoutLine, sayState, type Balance } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money, when } from '@/lib/format';

// Money for Finance, Admin, Support and Trust and Safety: what was charged, held and paid out. Finance and Admin
// refund from the rental (above the Finance limit a second Admin approves), release a deposit hold and put a payout on hold; the others read.
interface M { payments: Array<{ id: string; reference: string; kind: string; method: string; status: string; amount_cents: number; captured_cents: number; refunded_cents: number; card: string | null; created_at: string; disputed: boolean; request_id: string | null }>;
  payouts: Array<{ id: string; reference: string; lister: string; lister_id: string; amount_cents: number; status: string; eligible_at: string; sent_at: string | null; error: string | null; hold_reason: string | null; account_ready: boolean }>;
  disputes: Array<{ id: string; reference: string | null; request_id: string | null; amount_cents: number; reason: string | null; due_at: string | null }>;
  totals: { charged_cents: number; holds_cents: number; paid_out_cents: number; owed_cents: number }; refund_admin_above_cents: number }
interface Waiting { reference: string; what: string | null; payer: string | null; amount_cents: number; sent_at: string | null; created_at: string; plan: string }
const KIND: Record<string, string> = { charge: 'Charge', hold: 'Deposit hold', refund: 'Refund', manual: 'By hand', setup: 'Card saved' };
export default async function Money() {
  const staff = await requireStaff('/staff/money');
  const m = await asStaff<M>('staff_read', 'money');
  const can = staff.role === 'admin' || staff.role === 'finance';
  const waiting = can ? (await asStaff<{ rows: Waiting[] }>('staff_read', 'etransfers')).rows : [];
  const owed = can ? await asStaff<Balance[]>('staff_read', 'balances_owed') : [];
  return (
    <>
      <h1>Money</h1>
      <ul className="stats"><li><strong>{money(m.totals.charged_cents)}</strong> charged, less refunds</li><li><strong>{money(m.totals.holds_cents)}</strong> in deposit holds</li><li><strong>{money(m.totals.paid_out_cents)}</strong> paid to listers</li><li><strong>{money(m.totals.owed_cents)}</strong> owed to listers</li></ul>
      {m.disputes.length ? <section id="disputes" data-testid="disputes"><h2>Card disputes to answer</h2>
        <Table label="Card disputes" head={['Rental', 'Amount', 'What the renter says', 'Answer before']} rows={m.disputes.map((d) => [d.request_id ? <Link key="r" href={`/staff/requests/${d.request_id}`}>{d.reference}</Link> : d.reference ?? 'No rental found', money(d.amount_cents), d.reason ?? 'No reason given', d.due_at ? <span key="d" className="badge bad">{day(d.due_at)}</span> : 'No date given'])} />
        <p className="small muted">Open the rental for the signed terms, the photos and the messages. The answer is sent in Airwallex: Payments, Disputes.</p></section> : null}
      {can ? <details className="card" open={waiting.some((w) => w.sent_at) || undefined} data-testid="etransfers"><summary><strong>Record an e-Transfer</strong>{waiting.length ? ` (${waiting.length} waiting)` : ''}</summary>
        <Do name="etransfer_record" label="Record it" confirm="Record this e-Transfer? It books the rental or order and cannot be undone here." done="Recorded and booked. The payer gets a receipt by email.">
          <p className="small muted">Check your bank first. Only the exact amount can be recorded, once.</p>
          <div className="grid2">
            <label className="field"><span>Reference in the message</span><input name="reference" required maxLength={20} placeholder="AJ-1001" list="et-refs" autoComplete="off" /></label>
            <label className="field"><span>Amount that arrived (CAD)</span><input name="amount" required inputMode="decimal" /></label>
            <label className="field"><span>The bank's reference number</span><input name="bank_ref" required minLength={4} maxLength={40} autoComplete="off" /></label>
          </div>
          <datalist id="et-refs">{waiting.map((w) => <option key={w.reference} value={w.reference}>{money(w.amount_cents)}</option>)}</datalist>
        </Do>
        <Table label="Waiting for an e-Transfer" head={['Reference', 'From', 'Amount', 'Said sent']} empty="Nothing is waiting." rows={waiting.map((w) => [<span key="r">{w.reference}<br /><span className="small muted">{w.what}</span></span>, w.payer ?? '', money(w.amount_cents), w.sent_at ? when(w.sent_at) : 'Not yet'])} />
      </details> : null}
      {owed.length ? <section id="owed" data-testid="owed"><h2>Money owed to us</h2>
        <p className="small muted">The renter is reminded every few days until it is paid. Finance gets this list each morning.</p>
        <Table label="Money owed" head={['Rental', 'Amount', 'What we know']} rows={owed.map((b) => [<Link key="r" href={`/staff/requests/${b.id}`}>{b.number}</Link>, money(b.cents, b.currency), owedLine(b)])} /></section> : null}
      <h2>Payments</h2>
      <Table head={['Rental', 'What', 'Amount', 'State', 'Card', 'When', '']} empty="No payments yet." rows={m.payments.map((y) => [
        y.request_id ? <Link key="r" href={`/staff/requests/${y.request_id}`}>{y.reference}</Link> : y.reference, KIND[y.kind] ?? y.kind,
        <span key="a">{money(y.amount_cents)}{y.refunded_cents ? <><br /><span className="small muted">{money(y.refunded_cents)} refunded</span></> : null}</span>,
        <span key="s" className={`badge ${y.status === 'succeeded' || y.status === 'authorized' ? 'ok' : y.status === 'failed' ? 'bad' : ''}`}>{sayState(PAY_STATE, y.status)}{y.disputed ? ', disputed' : ''}</span>, y.card ?? y.method, when(y.created_at),
        can && y.kind === 'charge' && y.status === 'succeeded' && y.refunded_cents < y.captured_cents && y.request_id ? <Link key="f" className="btn btn--ghost btn--sm ghost sm" href={`/staff/requests/${y.request_id}`}>Refund</Link> : ''])} />
      <p className="small muted">Refunds are made from the rental. Finance refunds up to {money(m.refund_admin_above_cents)} at once; above that, another Admin approves on <Link href="/staff/approvals">Refund approvals</Link>.</p>
      <h2>Payouts to listers</h2>
      <Table head={['Rental', 'Lister', 'Amount', 'State', 'When', '']} empty="No payouts yet." rows={m.payouts.map((o) => [o.reference, <Link key="l" href={`/staff/accounts/${o.lister_id}`}>{o.lister}</Link>, money(o.amount_cents),
        payoutLine(o), when(o.sent_at ?? o.eligible_at),
        can && o.status === 'pending' ? <Do key="h" name="payout_hold" values={{ id: o.id, hold: 'true' }} label="Hold" variant="ghost sm" done="On hold until someone lifts it."><label className="field"><span>Why</span><input type="text" name="reason" maxLength={200} required /></label></Do>
          : can && (o.status === 'held' || o.status === 'failed') ? <Do key="h" name="payout_hold" values={{ id: o.id, hold: 'false' }} label={o.status === 'failed' ? 'Release to send again' : 'Lift the hold'} variant="ghost sm" /> : ''])} />
    </>
  );
}
