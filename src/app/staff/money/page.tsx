import Link from 'next/link';
import { owedLine, PAY_STATE, payoutLine, sayState, type Balance } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money, when } from '@/lib/format';
import { BankBox } from '@/features/staff/BankBox';
import type { BankReceiptData } from '@almash/kit/payments/BankReceipts';

// Money for Finance, Admin, Support and Trust and Safety: what was charged, held and paid out. Finance and Admin
// refund from the rental (above the Finance limit a second Admin approves), release a deposit hold and put a payout on hold; the others read.
interface M { payments: Array<{ id: string; reference: string; kind: string; method: string; status: string; amount_cents: number; captured_cents: number; refunded_cents: number; card: string | null; created_at: string; disputed: boolean; request_id: string | null }>;
  payouts: Array<{ id: string; reference: string; lister: string; lister_id: string; amount_cents: number; status: string; eligible_at: string; sent_at: string | null; error: string | null; hold_reason: string | null; account_ready: boolean }>;
  disputes: Array<{ id: string; reference: string | null; request_id: string | null; amount_cents: number; reason: string | null; due_at: string | null }>;
  totals: { charged_cents: number; holds_cents: number; paid_out_cents: number; owed_cents: number }; refund_admin_above_cents: number }
interface Recorded { id: string; reference: string; payer: string | null; amount_cents: number; method: string; bank_ref: string | null; at: string; by: string | null; from_email: boolean }
interface TakenBack { id: string; reference: string; title: string | null; payer: string | null; amount_cents: number; currency: string; owed_cents: number | null; reason: string; moved_to: string | null; at: string; by: string | null; settled_at: string | null; paid_again: boolean; closed_why: string | null; share: 'ask' | 'pay' | 'keep' | null; share_cents: number | null; request_id: string | null }
interface Waiting { declined_at: string | null; declined_why: string | null; reference: string; what: string | null; payer: string | null; amount_cents: number; sent_at: string | null; created_at: string; plan: string }
const HOW: Record<string, string> = { etransfer: 'e-Transfer', bank: 'bank transfer', cheque: 'cheque', cash: 'cash' };
const SHARE: Record<'ask' | 'pay' | 'keep', string> = { ask: 'The lister\'s share waits for you', pay: 'The lister is paid all the same', keep: 'The lister gets no share' };
const backState = (b: TakenBack): string => b.closed_why ? [`Ended: ${b.closed_why}`, b.share ? SHARE[b.share] : ''].filter(Boolean).join(' ') : b.paid_again ? `Paid again ${when(b.settled_at!)}` : [b.moved_to ? `Moved to ${b.moved_to}.` : '', b.owed_cents ? `${money(b.owed_cents, b.currency)} open` : 'Nothing open'].filter(Boolean).join(' ');
const KIND: Record<string, string> = { charge: 'Charge', hold: 'Deposit hold', refund: 'Refund', manual: 'By hand', setup: 'Card saved' };
export default async function Money() {
  const staff = await requireStaff('/staff/money');
  const m = await asStaff<M>('staff_read', 'money');
  const can = staff.role === 'admin' || staff.role === 'finance';
  const [et, bank] = can ? await Promise.all([asStaff<{ rows: Waiting[]; recorded: Recorded[]; back: TakenBack[] }>('staff_read', 'etransfers'), asStaff<BankReceiptData>('staff_read', 'bank_receipts')]) : [null, null];
  const waiting = et?.rows ?? [];
  const owed = can ? await asStaff<Balance[]>('staff_read', 'balances_owed') : [];
  return (
    <>
      <h1>Money</h1>
      <ul className="stats"><li><strong>{money(m.totals.charged_cents)}</strong> charged, less refunds</li><li><strong>{money(m.totals.holds_cents)}</strong> in deposit holds</li><li><strong>{money(m.totals.paid_out_cents)}</strong> paid to listers</li><li><strong>{money(m.totals.owed_cents)}</strong> owed to listers</li></ul>
      {m.disputes.length ? <section id="disputes" data-testid="disputes"><h2>Card disputes to answer</h2>
        <Table label="Card disputes" head={['Rental', 'Amount', 'What the renter says', 'Answer before']} ids={m.disputes.map((r) => r.id)} rows={m.disputes.map((d) => [d.request_id ? <Link key="r" href={`/staff/requests/${d.request_id}`}>{d.reference}</Link> : d.reference ?? 'No rental found', money(d.amount_cents), d.reason ?? 'No reason given', d.due_at ? <span key="d" className="badge bad">{day(d.due_at)}</span> : 'No date given'])} />
        <p className="small muted">Open the rental for the signed terms, the photos and the messages. The answer is sent in Airwallex: Payments, Disputes.</p></section> : null}
      {bank && (bank.waiting.length || bank.settled.length || bank.owner) ? <BankBox data={bank} /> : null}
      {can ? <details className="card" open={waiting.some((w) => w.sent_at) || undefined} data-testid="etransfers"><summary><strong>Record an e-Transfer</strong>{waiting.length ? ` (${waiting.length} waiting)` : ''}</summary>
        <Do name="etransfer_record" label="Record it" confirm="Record this e-Transfer? It books the rental or order." done="Recorded and booked. The payer gets a receipt by email.">
          <p className="small muted">Check your bank first. Only the exact amount can be recorded, once.</p>
          <div className="grid2">
            <label className="field"><span>Reference in the message</span><input name="reference" required maxLength={20} placeholder="AJ-1001" list="et-refs" autoComplete="off" /></label>
            <label className="field"><span>Amount that arrived (CAD)</span><input name="amount" required inputMode="decimal" /></label>
            <label className="field"><span>The bank's reference number</span><input name="bank_ref" required minLength={4} maxLength={40} autoComplete="off" /></label>
          </div>
          <label className="check"><input type="checkbox" name="anyway" /> <span>Record it anyway</span> <small>It is not the one the bank email is about.</small></label>
          <datalist id="et-refs">{waiting.map((w) => <option key={w.reference} value={w.reference}>{money(w.amount_cents)}</option>)}</datalist>
        </Do>
        <Table label="Waiting for an e-Transfer" head={['Reference', 'From', 'Amount', 'Said sent']} empty="Nothing is waiting." ids={waiting.map((r) => r.reference)} rows={waiting.map((w) => [<span key="r">{w.reference}<br /><span className="small muted">{w.what}</span></span>, w.payer ?? '', money(w.amount_cents), w.declined_at ? `Did not work ${when(w.declined_at)}: ${w.declined_why}` : w.sent_at ? when(w.sent_at) : 'Not yet'])} />
      </details> : null}
      {can ? <details className="card" data-testid="payment-hand"><summary><strong>Record cash, a cheque, a bank transfer or a split payment</strong></summary>
        <Do name="payment_hand" label="Record it" confirm="Record this payment? It pays each line." done="Recorded. Each line is paid, and the payer gets a receipt by email.">
          <p className="small muted">Is the money there? Each line takes exactly what is open on it. One payment for several rentals or invoices: use one line for each.</p>
          <div className="grid2">
            <label className="field"><span>How it was paid</span><select name="method" required defaultValue="cash"><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="bank">Bank transfer</option><option value="etransfer">e-Transfer</option></select></label>
            <label className="field"><span>Bank reference or cheque number</span><input name="bank_ref" maxLength={38} autoComplete="off" /></label>
            <label className="field"><span>Note</span><input name="note" maxLength={300} /></label>
          </div>
          {[1, 2, 3, 4].map((n) => <div className="grid2" key={n} role="group" aria-label={`Line ${n}`}><label className="field"><span>Reference {n}</span><input name={`reference_${n}`} required={n === 1} maxLength={20} placeholder={n === 1 ? 'AJ-1001' : ''} list="et-refs" autoComplete="off" /></label><label className="field"><span>Amount {n} (CAD)</span><input name={`amount_${n}`} required={n === 1} inputMode="decimal" /></label></div>)}
          <label className="check"><input type="checkbox" name="anyway" /> <span>Record it anyway</span> <small>It is not the one a bank email is about.</small></label>
        </Do>
      </details> : null}
      {can ? <details className="card" data-testid="etransfer-declined"><summary><strong>An e-Transfer did not work</strong></summary>
        <Do name="etransfer_declined" label="Tell the customer" done="They get an email with the reason and what is still to pay.">
          <div className="grid2">
            <label className="field"><span>Reference</span><input name="reference" required maxLength={20} placeholder="AJ-1001" list="et-refs" autoComplete="off" /></label>
            <label className="field"><span>What went wrong (the customer reads this)</span><input name="reason" required minLength={5} maxLength={300} placeholder="The answer to the security question was wrong." /></label>
          </div>
        </Do>
      </details> : null}
      {et?.recorded.length ? <details className="card" data-testid="payment-fix"><summary><strong>Put a recorded payment right</strong></summary>
        <p className="small muted">No money moves here. What is open again is asked from the customer, and the lister is not paid until it is in.</p>
        <Do name="payment_fix" label="Put it right" confirm="Change this payment? The customer gets an email when an amount is open again." done="Put right. A payout that waits on this money is on hold.">
          <div className="grid2">
            <label className="field"><span>Payment</span><select name="payment_id" required defaultValue=""><option value="" disabled>Choose one</option>{et.recorded.map((y) => <option key={y.id} value={y.id}>{[y.reference, money(y.amount_cents), y.payer, HOW[y.method] ?? 'by hand', y.bank_ref, day(y.at)].filter(Boolean).join(', ')}</option>)}</select></label>
            <label className="field"><span>What to do</span><select name="do" defaultValue="back"><option value="back">Take it back: the money is not there</option><option value="move">Move it to the right record</option><option value="ref">Correct the bank reference</option></select></label>
            <label className="field"><span>Right reference, to move it</span><input name="to" maxLength={20} placeholder="AJ-1002" list="et-refs" autoComplete="off" /></label>
            <label className="field"><span>Right bank reference, to correct it</span><input name="bank_ref" maxLength={40} autoComplete="off" /></label>
            <label className="field"><span>Why (kept with the payment)</span><input name="reason" required minLength={5} maxLength={300} /></label>
          </div>
        </Do>
      </details> : null}
      {et?.back.length ? <details className="card" id="taken-back" open={et.back.some((b) => !b.settled_at || b.share === 'ask') || undefined} data-testid="taken-back"><summary><strong>Payments taken back</strong></summary>
        <Table label="Payments taken back" head={['Reference', 'From', 'Amount', 'Why', 'Now', '']} ids={et.back.map((r) => r.id)} rows={et.back.map((b) => [b.request_id ? <Link key="r" href={`/staff/requests/${b.request_id}`}>{b.reference}</Link> : b.reference, b.payer ?? '', money(b.amount_cents, b.currency),
          <span key="w">{b.reason}<br /><span className="small muted">{[b.by, when(b.at)].filter(Boolean).join(', ')}</span></span>, backState(b),
          !b.settled_at ? <Do key="c" name="payment_fix" values={{ do: 'close', back_id: b.id }} label="Let it go" variant="ghost sm" confirm="Stop asking for this money?" done="Nobody asks for it any more. When the lister's share waits, decide it in the same line."><label className="field"><span>Why</span><input name="reason" required minLength={5} maxLength={300} /></label></Do>
            : b.share === 'ask' ? <div key="s" className="stack">
              <Do name="payment_fix" values={{ do: 'share', back_id: b.id, pay: 'true' }} label={`Pay the lister ${money(b.share_cents ?? 0, b.currency)}`} variant="ghost sm" confirm="Pay the lister although the customer's money never came? We carry it." done="Their payout goes on." />
              <Do name="payment_fix" values={{ do: 'share', back_id: b.id, pay: 'false' }} label="No share for the lister" variant="ghost sm" confirm="Take this share out of what the lister is paid?" done="The lister is not paid for it." /></div> : ''])} />
      </details> : null}
      {owed.length ? <section id="owed" data-testid="owed"><h2>Money owed to us</h2>
        <p className="small muted">The renter is reminded every few days until it is paid. Finance gets this list each morning.</p>
        <Table label="Money owed" head={['Rental', 'Amount', 'What we know']} rows={owed.map((b) => [<Link key="r" href={`/staff/requests/${b.id}`}>{b.number}</Link>, money(b.cents, b.currency), owedLine(b)])} /></section> : null}
      <h2>Payments</h2>
      <Table head={['Rental', 'What', 'Amount', 'State', 'Card', 'When', '']} empty="No payments yet." ids={m.payments.map((r) => r.id)} rows={m.payments.map((y) => [
        y.request_id ? <Link key="r" href={`/staff/requests/${y.request_id}`}>{y.reference}</Link> : y.reference, KIND[y.kind] ?? y.kind,
        <span key="a">{money(y.amount_cents)}{y.refunded_cents ? <><br /><span className="small muted">{money(y.refunded_cents)} refunded</span></> : null}</span>,
        <span key="s" className={`badge ${y.status === 'succeeded' || y.status === 'authorized' ? 'ok' : y.status === 'failed' ? 'bad' : ''}`}>{sayState(PAY_STATE, y.status)}{y.disputed ? ', disputed' : ''}</span>, y.card ?? HOW[y.method] ?? y.method, when(y.created_at),
        can && y.kind === 'charge' && y.status === 'succeeded' && y.refunded_cents < y.captured_cents && y.request_id ? <Link key="f" className="btn btn--ghost btn--sm ghost sm" href={`/staff/requests/${y.request_id}`}>Refund</Link> : ''])} />
      <p className="small muted">Refunds are made from the rental. Finance refunds up to {money(m.refund_admin_above_cents)} at once; above that, another Admin approves on <Link href="/staff/approvals">Refund approvals</Link>.</p>
      <h2>Payouts to listers</h2>
      <Table head={['Rental', 'Lister', 'Amount', 'State', 'When', '']} empty="No payouts yet." ids={m.payouts.map((r) => r.id)} rows={m.payouts.map((o) => [o.reference, <Link key="l" href={`/staff/accounts/${o.lister_id}`}>{o.lister}</Link>, money(o.amount_cents),
        payoutLine(o), when(o.sent_at ?? o.eligible_at),
        can && o.status === 'pending' ? <Do key="h" name="payout_hold" values={{ id: o.id, hold: 'true' }} label="Hold" variant="ghost sm" done="On hold until someone lifts it."><label className="field"><span>Why</span><input type="text" name="reason" maxLength={200} required /></label></Do>
          : can && (o.status === 'held' || o.status === 'failed') ? <Do key="h" name="payout_hold" values={{ id: o.id, hold: 'false' }} label={o.status === 'failed' ? 'Release to send again' : 'Lift the hold'} variant="ghost sm" /> : ''])} />
    </>
  );
}
