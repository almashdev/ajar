import Link from 'next/link';
import { asStaff, mayChange, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { when } from '@/lib/format';

// Reviews: what renters wrote about a rental. Trust and Safety and Admin hide one that breaks the rules (the database has had
// this since the reviews were built; it had no screen). Support reads them.
export interface Review { id: string; rating: number; body: string; reply: string | null; status: string; at: string; title: string; slug: string | null; renter: string; lister: string }
export default async function Reviews() {
  const st = await requireStaff('/staff/reviews');
  const [rows, write] = await Promise.all([asStaff<Review[]>('staff_read', 'reviews'), mayChange('listings')]);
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
  </>);
}
