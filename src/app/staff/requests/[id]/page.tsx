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
          <dt>Days</dt><dd>{dayRange(r.start_date, r.end_date)} ({plural(r.days, 'day')})</dd><dt>Rental</dt><dd>{money(r.subtotal_cents, r.currency)}</dd><dt>Payment</dt><dd>{r.payment_mode === 'payment_by_link' ? 'By link, sent by hand' : 'Not yet'}</dd><dt>Sent</dt><dd>{when(r.created_at)}</dd></dl></div>
        <div className="card stack"><p><strong>Renter</strong><br /><Contact p={r.renter} line="1" /> · <Link href={`/staff/accounts/${r.renter.id}`}>Account</Link></p><p><strong>Lister</strong><br /><Contact p={r.lister} line="1" /> · <Link href={`/staff/accounts/${r.lister.id}`}>Account</Link></p>
          <p className="small muted">Never read one side's phone or email to the other. Pass messages on.</p></div>
      </div>
      <h2>Actions</h2>
      <div className="row">
        {open ? <Do name="request_answer" values={{ id: r.id, action: 'accept' }} label="Accept for the lister" confirm="Accept this request for the lister?" /> : null}
        {open ? <Do name="request_answer" values={{ id: r.id, action: 'decline' }} label="Decline for the lister" variant="danger sm" confirm="Decline this request?" /> : null}
        {r.status === 'accepted' ? <Do name="request_confirm" values={{ id: r.id }} label="Confirm rental (payment link sent)" confirm="Confirm that the renter paid by link?" done="Confirmed. The renter was emailed." /> : null}
      </div>
      <h2>Messages and notes</h2>
      <ul className="thread">{(r.messages ?? []).map((m, i) => <li key={i} className={m.staff_only ? 'me' : ''}><small>{m.staff_only ? 'Staff note' : m.from} · {when(m.at)}</small>{m.body}</li>)}</ul>
      <div className="card" style={{ marginTop: 14, maxWidth: 560 }}><Do name="order_note" values={{ id: r.id }} label="Add note" done="Note added."><label className="field"><span>Staff note (never shown to customers)</span><textarea name="text" maxLength={2000} required /></label></Do></div>
    </>
  );
}
