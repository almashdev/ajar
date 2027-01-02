import { CallButton } from '@/features/staff/CallButton';
import { EMAIL_STOPPED, PAY_STATE, PAYOUT_STATE, plainWords, sayState } from '@/features/staff/words';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff, currentStaff, mayChange } from '@/server/staff';
import { settle } from '@/lib/settle';
import { Do, Contact } from '@/features/staff/ui';
import { STATUS_WORDS, dayRange, money, plural, when } from '@/lib/format';
import { owedRows, type OwedRaw } from '@/features/pay/owed';
import { GoodToGo, type ReadyLine } from '@almash/kit/ready';
import { waitLine, type Hold, type HoldWait } from '@/features/rentals/deposit';
import { LeadEmailBox } from '@almash/kit/ui/lead-email-box';
import '@almash/kit/ui/lead-email.css';
import { emailLead } from '@/server/actions/staff';
import type { StaffRequest } from '../page';

interface More { /** Good to go, while it is accepted or booked */ ready?: ReadyLine[] | null; hold?: Hold | null; /** what keeps the deposit from going back; null when none is held */ hold_waits?: HoldWait[] | null; deposit_agreed_cents?: number | null; answers?: Array<{ label: string; value: string }>; conflicts: Array<{ id: string; number: string; status: string; start_date: string; end_date: string; units: number }>; units: number; free: number; signed_at: string | null; document_id: string | null; booked_by: string | null; book_now_reason: string | null;
  cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null; paid_cents: number; refund_left_cents: number | null; card_payment_id: string | null;
  owed: OwedRaw[]; rental_cents: number; handoff: string; handoff_cents: number; offer_expires_at: string | null; untold: boolean;
  refunds: Array<{ id: string; amount_cents: number; reason: string; status: string; asked_by: string; decided_by: string | null; error: string | null; created_at: string }> }
const REFUND: Record<string, string> = { waiting: 'Waiting for an Admin', approved: 'Approved, sending', sending: 'Sending', done: 'Refunded', declined: 'Declined', failed: 'Failed at the provider' };
export default async function RequestDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ booked?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [r, m, me, payWrite, rentWrite, peopleWrite] = await Promise.all([asStaff<StaffRequest | null>('staff_read', 'request', { id }), settle(asStaff<More | null>('staff_read', 'request_more', { id }), null, 'request more'), currentStaff(), mayChange('payments'), mayChange('rentals'), mayChange('users')]);
  if (!r) notFound();
  const money_ = (me?.role === 'admin' || me?.role === 'finance') && payWrite;
  const ops = ['admin', 'support', 'trust_safety'].includes(me?.role ?? '') && rentWrite, release = money_ && r.deposit_state === 'authorized' && ['returned', 'closed', 'cancelled'].includes(r.status);
  const mail = ['admin', 'support', 'trust_safety'].includes(me?.role ?? '') && peopleWrite;
  const waits = m?.hold_waits ?? [], admin = me?.role === 'admin', claimOpen = waits.some((w) => w.kind === 'claim');
  const reads = ['admin', 'finance', 'trust_safety'].includes(me?.role ?? '') && payWrite, change = money_ && ['confirmed', 'active'].includes(r.status) && !!r.deposit_cents;
  const open = ops && (r.status === 'new' || r.status === 'needs_info');
  const canChange = ops && m && ['offered', 'accepted', 'confirmed', 'active', 'returned', 'closed'].includes(r.status);
  return (
    <>
      <p><Link href="/staff/requests">All rent requests</Link></p>
      <h1 data-guide="request-head">Request {r.number}</h1>
      {sp.booked ? <p className="note ok" role="status">Booked for the renter. They were emailed to sign the rental terms and pay.</p> : null}
      {m?.conflicts.length ? <div className="note bad" role="alert" data-testid="conflicts"><p><strong>Other rentals on the same days</strong> ({m.units} {m.units === 1 ? 'unit' : 'units'}, {m.free} available for these days):</p><ul>{m.conflicts.map((c) => <li key={c.id}><Link href={`/staff/requests/${c.id}`}>{c.number}</Link>: {STATUS_WORDS[c.status] ?? c.status}, {dayRange(c.start_date, c.end_date)}{c.units > 1 ? `, ${c.units} units` : ''}</li>)}</ul></div> : null}
      <div className="grid2">
        <div className="card"><dl className="kv"><dt>Status</dt><dd>{STATUS_WORDS[r.status] ?? r.status}{r.answered_by ? ` (answered by ${r.answered_by})` : ''}</dd><dt>Item</dt><dd>{r.slug ? <Link href={`/listing/${r.slug}`}>{r.title}</Link> : r.title}</dd>
          <dt>Days</dt><dd>{dayRange(r.start_date, r.end_date)} ({plural(r.days, 'day')})</dd>{r.back_by && ['accepted', 'confirmed', 'active'].includes(r.status) ? <><dt>Back by</dt><dd>{r.back_by.replace(/^the /, 'The ')}{r.return_agreed_at ? ' (later return agreed)' : ''}</dd></> : null}<dt>Rental</dt><dd>{money(r.subtotal_cents, r.currency)}{r.units > 1 ? ` (${r.units} items)` : ''}{r.instant ? ' · instant book' : ''}{r.book_choice_note ? <><br /><span className="badge" data-testid="asked-instant">Asked to book instantly</span> <small>{r.book_choice_note}</small></> : r.book_choice === 'request' ? <><br /><small>The renter chose Request to book.</small></> : null}</dd><dt>Renter pays</dt><dd>{money(r.total_cents ?? r.subtotal_cents, r.currency)} (fee {money(r.renter_fee_cents ?? 0, r.currency)}, tax {money(r.tax_cents ?? 0, r.currency)})</dd>
          <dt>Lister keeps</dt><dd>{money(r.lister_earnings_cents ?? r.subtotal_cents, r.currency)} (commission {money(r.commission_cents ?? 0, r.currency)})</dd>{r.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(r.deposit_cents, r.currency)}</dd></> : null}<dt>Payment</dt><dd>{r.paid_at ? `Paid ${when(r.paid_at)}` : m?.owed.some((w) => w.kind === 'again') ? 'Taken back, open again' : r.payment_mode === 'manual' ? 'Confirmed by hand' : r.payment_mode === 'pickup' ? 'Cash at pickup (card saved for the deposit)' : r.status === 'accepted' ? 'Waiting for the renter to pay' : 'Not yet'}{r.deposit_state ? ` · deposit: ${sayState(PAY_STATE, r.deposit_state).toLowerCase()}` : r.deposit_error ? ` · deposit hold failed: ${r.deposit_error}` : ''}{r.payout_state ? ` · payout: ${sayState(PAYOUT_STATE, r.payout_state).toLowerCase()}` : ''}</dd><dt>Sent</dt><dd>{when(r.created_at)}</dd></dl></div>
        <div className="card stack"><div><strong>Renter</strong><br /><Contact p={r.renter} line="1" {...(mail && !r.email_stopped.renter ? { write: <LeadEmailBox to={r.renter.email} send={emailLead.bind(null, `inbox:${r.renter.id}`)} /> } : {})} />{r.email_stopped.renter ? <><br /><strong className="small">{EMAIL_STOPPED[r.email_stopped.renter]}</strong><br /></> : mail ? null : ' · '}<Link href={`/staff/accounts/${r.renter.id}`}>Account</Link>{r.renter.phone ? <> <CallButton kind="request" id={r.id} side="renter" label="Call the renter" /></> : null}</div><div><strong>Lister</strong><br /><Contact p={r.lister} line="1" {...(mail && !r.email_stopped.lister ? { write: <LeadEmailBox to={r.lister.email} send={emailLead.bind(null, `inbox:${r.lister.id}`)} /> } : {})} />{r.email_stopped.lister ? <><br /><strong className="small">{EMAIL_STOPPED[r.email_stopped.lister]}</strong><br /></> : mail ? null : ' · '}<Link href={`/staff/accounts/${r.lister.id}`}>Account</Link>{r.lister.phone ? <> <CallButton kind="request" id={r.id} side="lister" label="Call the lister" /></> : null}</div>
          <p className="small muted">Never read one side's phone or email to the other. Pass messages on.</p></div>
      </div>
      {m ? <div className="card" style={{ marginTop: 14 }}><dl className="kv">
        <dt>Rental terms</dt><dd>{m.signed_at ? <>Signed {when(m.signed_at)}{m.document_id ? <> · <a href={`/account/documents/${m.document_id}`}>Signed copy</a></> : ' · copy being made'}</> : r.status === 'accepted' ? 'Not signed yet (the renter signs on the pay page)' : 'Not signed'}</dd>
        {m.answers?.map((x, i) => <div key={`a${i}`} style={{ display: 'contents' }}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}
        {m.booked_by ? <><dt>Booked by</dt><dd>{m.booked_by}: {m.book_now_reason}</dd></> : null}
        {m.cancelled_at ? <><dt>Cancelled</dt><dd>{when(m.cancelled_at)} by the {m.cancelled_by === 'staff' ? 'team' : m.cancelled_by}{m.cancel_reason ? `: ${m.cancel_reason}` : ''}</dd></> : null}
        {m.offer_expires_at ? <><dt>Offer</dt><dd>With the renter until {when(m.offer_expires_at)}</dd></> : null}
        {m.owed.length ? <><dt>Still to pay</dt><dd data-testid="staff-owed">{owedRows(m.owed).map((o) => <span key={o.key} style={{ display: 'block' }}>{money(o.cents, o.currency)} ({o.key}): {o.note}{o.overdue ? ' Overdue.' : ''}{m.owed.find((x) => x.reference === o.key)?.sent ? ' The renter says an e-Transfer is on its way.' : ''}</span>)}</dd></> : null}
        {m.refunds.length ? <><dt>Refunds</dt><dd>{m.refunds.map((x) => <span key={x.id} style={{ display: 'block' }}>{money(x.amount_cents, r.currency)}, {REFUND[x.status] ?? x.status} ({x.asked_by}{x.decided_by ? `, decided by ${x.decided_by}` : ''}): {x.reason}{x.error ? `. ${x.error}` : ''}</span>)}</dd></> : null}
      </dl></div> : null}
      {m?.ready ? <div style={{ marginTop: 14 }} data-testid="ready"><GoodToGo lines={m.ready} what="the pickup" /></div> : null}
      {m?.hold || m?.hold_waits ? <section className="card stack" id="deposit" data-testid="deposit" aria-labelledby="dep-h" style={{ marginTop: 14 }}><h2 id="dep-h" style={{ marginTop: 0 }}>Deposit</h2>
        {m.hold ? <p>{m.hold.state === 'done' ? `${money(m.hold.amount_cents, r.currency)} is held.` : m.hold.refused ? `The card refused the hold of ${money(m.hold.amount_cents, r.currency)}${m.hold.tries ? ` (${plural(m.hold.tries, 'try', 'tries')})` : ''}. It is tried a few times by itself, and the renter can use another card on their rental page.` : m.hold.state === 'needed' ? `The hold of ${money(m.hold.amount_cents, r.currency)} is not placed${m.hold.has_card ? '' : ': there is no card on file'}.` : `The hold of ${money(m.hold.amount_cents, r.currency)} is placed by itself before the pickup.`}</p> : null}
        {m.hold_waits ? waits.length ? <><p><strong>It does not go back by itself while this is open:</strong></p><ul className="thread" data-testid="deposit-waits">{waits.map((w, i) => <li key={w.source ?? i}><p>{waitLine(w)}</p>
          {w.source && reads ? <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Not damage to charge</summary><Do name="deposit_clear" values={{ id: r.id, source: w.source }} label="Clear it" done="Cleared."><label className="field"><span>Why this is not damage to charge</span><input type="text" name="reason" minLength={5} maxLength={500} required /></label></Do></details> : null}</li>)}</ul></>
          : <p className="small muted">Nothing keeps it. It goes back by itself after the rental is closed.</p> : null}
        {change ? <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Lower the deposit</summary><Do name="deposit_change" values={{ id: r.id }} label="Change the deposit" done="Changed. The new hold is placed first, then the old one goes back.">
          <label className="field"><span>New deposit (CAD), up to {money(m.deposit_agreed_cents ?? r.deposit_cents ?? 0, r.currency)}</span><input type="number" inputMode="decimal" name="amount" min="0.01" step="0.01" max={(m.deposit_agreed_cents ?? r.deposit_cents ?? 0) / 100} required /></label>
          <label className="field"><span>Why</span><input type="text" name="reason" minLength={5} maxLength={300} required /></label></Do></details> : null}
      </section> : null}
      <h2>Actions</h2>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {open ? <Do name="request_answer" values={{ id: r.id, action: 'accept' }} label="Accept for the lister" confirm="Accept this request for the lister?" /> : null}
        {open ? <Do name="request_answer" values={{ id: r.id, action: 'decline' }} label="Decline for the lister" variant="danger sm" confirm="Decline this request?" /> : null}
        {release && !waits.length ? <Do name="deposit_release" values={{ id: r.id }} label="Release the deposit hold" confirm="Release the deposit hold?" /> : null}
        {release && waits.length && admin && !claimOpen ? <details className="act"><summary className="btn btn--sm danger sm">Release the deposit anyway</summary><Do name="deposit_release" values={{ id: r.id }} label="Release it anyway" variant="danger sm" confirm="Release the deposit although something is still open?" done="Released.">
          <label className="field"><span>Why it goes back anyway (kept in the log)</span><input type="text" name="reason" minLength={10} maxLength={400} required /></label></Do></details> : null}
        {ops && r.status === 'confirmed' ? <Do name="request_mark" guide="request-picked-up" values={{ id: r.id, what: 'picked_up' }} label="Mark picked up" done="Marked as picked up." /> : null}
        {ops && r.status === 'active' ? <Do name="request_mark" guide="request-returned" values={{ id: r.id, what: 'returned' }} label="Mark returned" done="Marked as returned." /> : null}
        {ops && (r.status === 'confirmed' || r.status === 'active') ? <details className="act"><summary className="btn btn--ghost btn--sm ghost sm" data-guide="request-later">Later return</summary><Do name="request_later" values={{ id: r.id }} label="Save the later return" done="Saved. Both sides were emailed.">
          <div className="grid2"><label className="field"><span>Back on</span><input type="date" name="day" min={r.end_date} required /></label><label className="field"><span>Back by</span><input type="time" name="time" required /></label></div>
          <label className="field"><span>Who agreed, and how</span><input type="text" name="reason" minLength={5} maxLength={500} required /></label></Do></details> : null}
        {canChange ? <details className="act"><summary className="btn btn--ghost btn--sm ghost sm" data-guide="request-change">Change the days or the price</summary><Do name="request_change" values={{ id: r.id }} label="Save the change">
          {r.hours ? null : <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" defaultValue={r.start_date} /></label><label className="field"><span>Last day</span><input type="date" name="end" defaultValue={r.end_date} /></label></div>}
          <label className="field"><span>Price for the whole rental, before fees (now {money(m.rental_cents, r.currency)})</span><input type="number" inputMode="decimal" name="price" min="1" step="0.01" /><small>Empty keeps the agreed price a day. Add-ons, the tip and the promo stay as they are.</small></label>
          {m.handoff !== 'pickup' ? <label className="field"><span>Delivery (now {money(m.handoff_cents, r.currency)})</span><input type="number" inputMode="decimal" name="delivery" min="0" step="0.01" /></label> : null}
          <label className="check"><input type="checkbox" name="tell" defaultChecked /> <span>Tell the renter and the lister by email</span></label>
          <p className="small muted">{r.status === 'offered' ? 'This sends the next version of the offer. The one before it no longer counts.' : r.status === 'accepted' ? 'The renter signs and pays the new total. An older payment link closes.' : 'More to pay shows on the renter\'s page with a Pay button. Less to pay becomes one refund that waits on Refund approvals.'}</p>
          <label className="field" style={{ marginBottom: 48 }}><span>Message to the renter (it is in the email and on their page)</span><textarea name="note" maxLength={2000} /></label></Do></details> : null}
        {canChange && m.untold ? <Do name="request_change_send" values={{ id: r.id }} label="Email the last change" done="Sent to the renter and the lister." /> : null}
        {money_ && m?.card_payment_id && (m.refund_left_cents ?? 0) > 0 ? <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Refund</summary><Do name="refund_ask" values={{ id: r.id }} label="Refund to the card" variant="danger sm" confirm="Refund this amount to the renter's card?" done="Done.">
          <label className="field"><span>Amount (CAD), up to {money(m.refund_left_cents ?? 0, r.currency)}</span><input type="number" inputMode="decimal" name="amount" min="0.01" step="0.01" max={(m.refund_left_cents ?? 0) / 100} required /></label>
          <label className="field"><span>Why (the renter does not see this)</span><input type="text" name="reason" minLength={3} maxLength={500} required /></label>
          <p className="small muted">Above the Finance limit, another Admin approves it on Refund approvals.</p></Do></details> : null}
        {me?.role !== 'marketing' && (r.status === 'confirmed' || r.status === 'active') ? <details className="act"><summary className="btn btn--sm danger sm">Cancel the rental</summary><Do name="rental_cancel" values={{ id: r.id }} label="Cancel and refund" variant="danger sm" confirm="Cancel this rental? The renter and the lister are emailed.">
          <label className="field"><span>Why (the renter and the lister read this)</span><textarea name="reason" maxLength={1000} required /></label>
          <label className="field"><span>Refund (CAD), empty for everything paid{m ? `: ${money(m.refund_left_cents ?? m.paid_cents, r.currency)}` : ''}</span><input type="number" inputMode="decimal" name="refund" min="0" step="0.01" /></label></Do></details> : null}
        {ops && r.status === 'accepted' ? <Do name="request_confirm" values={{ id: r.id }} label="Confirm without a payment" confirm="Book it with no payment on Ajar? The lister gets nothing from Ajar for it. An e-Transfer is recorded on Money instead." done="Confirmed. The renter was emailed." /> : null}
      </div>
      <h2>Messages and notes</h2>
      {r.messages?.length ? null : <p className="muted">No messages yet.</p>}
      <ul className="thread">{(r.messages ?? []).map((m, i) => <li key={i} className={m.staff_only ? 'me' : ''}><small>{m.staff_only ? 'Staff note' : plainWords(m.from)} · {when(m.at)}</small>{m.body}</li>)}</ul>
      <div className="card" style={{ marginTop: 14, maxWidth: 560 }}><Do name="order_note" values={{ id: r.id }} label="Add note" done="Note added."><label className="field"><span>Staff note (never shown to customers)</span><textarea name="text" maxLength={2000} required /></label></Do></div>
    </>
  );
}
