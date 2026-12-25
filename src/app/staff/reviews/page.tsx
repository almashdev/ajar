import Link from 'next/link';
import { asStaff, mayChange, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { questionState, type Question, type Review } from '@/features/staff/reviews';
import { when } from '@/lib/format';

// Reviews: what renters wrote about a rental. Trust and Safety and Admin hide one that breaks the rules (the database has had
// this since the reviews were built; it had no screen). Support reads them.
export default async function Reviews() {
  const st = await requireStaff('/staff/reviews');
  const [rows, asks, write] = await Promise.all([asStaff<Review[]>('staff_read', 'reviews'), asStaff<Question[]>('staff_read', 'questions'), mayChange('listings')]);
  const can = (st.role === 'admin' || st.role === 'trust_safety') && write;
  return (<>
    <h1>Reviews</h1>
    <p className="muted">What renters wrote about a rental, newest first. Hide one only when it breaks the rules: personal details, threats, or not about the rental. A low rating is not a reason.</p>
    {rows.length ? <div className="stack">{rows.map((r) => <article className="card" key={r.id}>
      <h2 style={{ marginTop: 0 }}>{r.rating} of 5: {r.slug ? <Link href={`/listing/${r.slug}`}>{r.title}</Link> : r.title}</h2>
      <p className="small muted">{r.renter} about {r.lister} · {when(r.at)}{r.status === 'published' ? null : <> <span className="badge warn">{r.status === 'hidden' ? 'Hidden' : 'Waiting for the other side'}</span></>}</p>
      <p style={{ whiteSpace: 'pre-line' }}>{r.body || 'No words, stars only.'}</p>{r.reply ? <p className="small">{r.lister} answered: {r.reply}</p> : null}
      {can && r.status !== 'waiting' ? <Do name="review_hide" values={{ id: r.id, hide: r.status === 'hidden' ? 'false' : 'true' }} label={r.status === 'hidden' ? 'Show again' : 'Hide'} variant="ghost sm" confirm={r.status === 'hidden' ? 'Show this review again?' : 'Hide this review from everyone?'} done={r.status === 'hidden' ? 'Shown again.' : 'Hidden.'} /> : null}
    </article>)}</div> : <p className="muted">No reviews yet.</p>}
    <h2 id="questions">Questions on listings</h2>
    <p className="muted">What members asked on a listing page, newest first. Hide one only when it breaks the rules. The lister cannot bring it back.</p>
    {asks.length ? <div className="stack">{asks.map((q) => { const state = questionState(q); return <article className="card" key={q.id}>
      <h3 style={{ marginTop: 0 }}>{q.slug ? <Link href={`/listing/${q.slug}`}>{q.title}</Link> : q.title}</h3>
      <p className="small muted">{q.asker} asked {q.lister} · {when(q.at)}{state ? <> <span className="badge warn">{state}</span></> : null}</p>
      <p style={{ whiteSpace: 'pre-line' }}>{q.body}</p>{q.answer ? <p className="small">{q.lister} answered: {q.answer}</p> : null}
      {can && (q.staff_hidden || q.status !== 'hidden') ? <Do name="question_hide" values={{ id: q.id, hide: q.staff_hidden ? 'false' : 'true' }} label={q.staff_hidden ? 'Show again' : 'Hide'} variant="ghost sm" confirm={q.staff_hidden ? 'Show this question again?' : 'Hide this question from everyone?'} done={q.staff_hidden ? 'Shown again.' : 'Hidden.'} /> : null}
    </article>; })}</div> : <p className="muted">No questions yet.</p>}
  </>);
}
