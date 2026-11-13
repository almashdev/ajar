import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { STATUS_WORDS, dayRange, money, plural, when } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { Notice } from '@/features/site/parts';
import { answerRequest, cancelRequest, replyRequest } from '@/server/actions/request';

// My request page: the renter and the lister each see their own view. Neither view carries the other's contact details.
export const metadata = privateMeta('Rent request');
interface View { role: 'lister' | 'renter'; request: { id: string; number: string; status: string; start_date: string; end_date: string; days: number; subtotal_cents: number; currency: string; title: string; slug: string; other_first: string; other_verified: boolean; pickup_area?: string; payment_mode: string | null };
  messages: Array<{ from: string; body: string; at: string }> }
export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const a = await requireAccount(`/account/requests/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const v = await api<View | null>('request_view', { account_id: a.id, id });
  if (!v) notFound();
  const r = v.request, open = r.status === 'new' || r.status === 'needs_info';
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Request {r.number}</h1>
      {sp.sent ? <Notice kind="ok">Sent. The lister has been asked, and you will get an email with the answer.</Notice> : null}
      <div className="card stack">
        <p><span className="badge">{STATUS_WORDS[r.status] ?? r.status}</span></p>
        <dl className="kv">
          <dt>Item</dt><dd><Link href={`/listing/${r.slug}`}>{r.title}</Link></dd>
          <dt>{v.role === 'lister' ? 'Renter' : 'Lister'}</dt><dd>{r.other_first}{r.other_verified ? ' (email confirmed)' : ''}</dd>
          <dt>Days</dt><dd>{dayRange(r.start_date, r.end_date)} ({plural(r.days, 'day')})</dd>
          <dt>Rental</dt><dd>{money(r.subtotal_cents, r.currency)}</dd>
          {r.pickup_area ? <><dt>Pickup area</dt><dd>{r.pickup_area}</dd></> : null}
        </dl>
        {r.status === 'accepted' ? <p className="note">{v.role === 'renter' ? 'The lister said yes. Our team confirms the rental next and sends you a payment link.' : 'You accepted. Our team confirms the rental with the renter and takes payment by link.'}</p> : null}
        {r.status === 'confirmed' ? <p className="note ok">This rental is confirmed. Our team shares the pickup details with both of you.</p> : null}
      </div>
      <h2>Messages</h2>
      {v.messages.length ? <ul className="thread">{v.messages.map((m, i) => <li key={i} className={m.from === v.role ? 'me' : ''}><small>{m.from === v.role ? 'You' : m.from === 'staff' ? 'Ajar team' : m.from === 'lister' ? 'Lister' : 'Renter'} · {when(m.at)}</small>{m.body}</li>)}</ul> : <p className="muted">No messages yet.</p>}
      <p className="small muted">Phone numbers and emails are hidden in messages. That keeps both sides protected.</p>
      {v.role === 'lister' && open ? (
        <div className="card stack" style={{ marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Your answer</h2>
          <Form action={answerRequest} submit="Accept" testId="accept"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="accept" /></Form>
          <Form action={answerRequest} submit="Ask the renter" variant="ghost"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="needs_info" /><label className="field"><span>A question for the renter</span><textarea name="note" maxLength={2000} required /></label></Form>
          <Form action={answerRequest} submit="Decline" variant="danger" confirm="Decline this request?"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="decline" /></Form>
        </div>
      ) : null}
      {v.role === 'renter' && open ? (
        <div className="card stack" style={{ marginTop: 16 }}>
          <Form action={replyRequest} submit="Send message"><input type="hidden" name="id" value={r.id} /><label className="field"><span>Message to the lister</span><textarea name="body" maxLength={2000} required /></label></Form>
        </div>
      ) : null}
      {v.role === 'renter' && (open || r.status === 'accepted') ? <div style={{ marginTop: 16 }}><Form action={cancelRequest} submit="Cancel my request" variant="danger" className="" confirm="Cancel this request?"><input type="hidden" name="id" value={r.id} /></Form></div> : null}
    </div>
  );
}
