import { CallButton } from '@/features/staff/CallButton';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff } from '@/server/staff';
import { Do, Contact } from '@/features/staff/ui';
import { STATUS_WORDS, dayRange, money, plural, when } from '@/lib/format';
import type { StaffRequest } from '../page';

export default async function RequestDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await asStaff<StaffRequest | null>('staff_read', 'request', { id });
  if (!r) notFound();
  const open = r.status === 'new' || r.status === 'needs_info';
  return (
    <>
      <p><Link href="/staff/requests">All rent requests</Link></p>
      <h1>Request {r.number}</h1>
      <div className="grid2">
        <div className="card"><dl className="kv"><dt>Status</dt><dd>{STATUS_WORDS[r.status] ?? r.status}{r.answered_by ? ` (answered by ${r.answered_by})` : ''}</dd><dt>Item</dt><dd><Link href={`/listing/${r.slug}`}>{r.title}</Link></dd>
          <dt>Days</dt><dd>{dayRange(r.start_date, r.end_date)} ({plural(r.days, 'day')})</dd><dt>Rental</dt><dd>{money(r.subtotal_cents, r.currency)}{r.units > 1 ? ` (${r.units} items)` : ''}{r.instant ? ' · instant book' : ''}</dd><dt>Renter pays</dt><dd>{money(r.total_cents ?? r.subtotal_cents, r.currency)} (fee {money(r.renter_fee_cents ?? 0, r.currency)}, tax {money(r.tax_cents ?? 0, r.currency)})</dd>
          <dt>Lister keeps</dt><dd>{money(r.lister_earnings_cents ?? r.subtotal_cents, r.currency)} (commission {money(r.commission_cents ?? 0, r.currency)})</dd>{r.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(r.deposit_cents, r.currency)}</dd></> : null}<dt>Payment</dt><dd>{r.paid_at ? `Paid by card ${when(r.paid_at)}` : r.payment_mode === 'manual' ? 'Confirmed by hand' : r.status === 'accepted' ? 'Waiting for the renter to pay' : 'Not yet'}{r.deposit_state ? ` · deposit hold ${r.deposit_state}` : r.deposit_error ? ` · deposit hold failed: ${r.deposit_error}` : ''}{r.payout_state ? ` · payout ${r.payout_state}` : ''}</dd><dt>Sent</dt><dd>{when(r.created_at)}</dd></dl></div>
        <div className="card stack"><p><strong>Renter</strong><br /><Contact p={r.renter} line="1" /> · <Link href={`/staff/accounts/${r.renter.id}`}>Account</Link>{r.renter.phone ? <> <CallButton kind="request" id={r.id} side="renter" label="Call the renter" /></> : null}</p><p><strong>Lister</strong><br /><Contact p={r.lister} line="1" /> · <Link href={`/staff/accounts/${r.lister.id}`}>Account</Link>{r.lister.phone ? <> <CallButton kind="request" id={r.id} side="lister" label="Call the lister" /></> : null}</p>
          <p className="small muted">Never read one side's phone or email to the other. Pass messages on.</p></div>
      </div>
      <h2>Actions</h2>
      <div className="row">
        {open ? <Do name="request_answer" values={{ id: r.id, action: 'accept' }} label="Accept for the lister" confirm="Accept this request for the lister?" /> : null}
        {open ? <Do name="request_answer" values={{ id: r.id, action: 'decline' }} label="Decline for the lister" variant="danger sm" confirm="Decline this request?" /> : null}
        {r.deposit_state === 'authorized' && ['returned', 'closed', 'cancelled'].includes(r.status) ? <Do name="deposit_release" values={{ id: r.id }} label="Release the deposit hold" confirm="Release the deposit hold?" /> : null}
        {r.status === 'confirmed' ? <Do name="request_mark" values={{ id: r.id, what: 'picked_up' }} label="Mark picked up" done="Marked as picked up." /> : null}
        {r.status === 'active' ? <Do name="request_mark" values={{ id: r.id, what: 'returned' }} label="Mark returned" done="Marked as returned." /> : null}
        {r.status === 'accepted' ? <Do name="request_confirm" values={{ id: r.id }} label="Confirm by hand (paid another way)" confirm="Confirm that the renter paid another way (cash or e-transfer)?" done="Confirmed. The renter was emailed." /> : null}
      </div>
      <h2>Messages and notes</h2>
      <ul className="thread">{(r.messages ?? []).map((m, i) => <li key={i} className={m.staff_only ? 'me' : ''}><small>{m.staff_only ? 'Staff note' : m.from} · {when(m.at)}</small>{m.body}</li>)}</ul>
      <div className="card" style={{ marginTop: 14, maxWidth: 560 }}><Do name="order_note" values={{ id: r.id }} label="Add note" done="Note added."><label className="field"><span>Staff note (never shown to customers)</span><textarea name="text" maxLength={2000} required /></label></Do></div>
    </>
  );
}
