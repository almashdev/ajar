import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { reviewRental } from '@/server/actions/request';

export const metadata = { title: 'Review your rental', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
interface View { role: 'lister' | 'renter'; request: { id: string; number: string; title: string; slug: string; status: string }; review: { rating: number; body: string } | null }
interface RS { listing_review: { status: string; mine: boolean } | null; blind_days: number }
// The page the review email opens: one question, one form. Listers and anyone without a finished rental land on the request page.
export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const a = await requireAccount(`/review/${id}`);
  const [v, rs] = await Promise.all([api<View | null>('request_view', { account_id: a.id, id }), api<RS | null>('review_state', { account_id: a.id, id })]);
  if (!v) notFound();
  if (v.role !== 'renter') redirect(`/account/requests/${id}`);
  const done = Boolean(v.review) || Boolean(rs?.listing_review);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }} data-testid="review-page">
      <h1>How was {v.request.title}?</h1>
      <p className="lead">A short review helps the next renter. It takes a minute.</p>
      {done ? <div className="card stack"><p className="note ok">Thank you. Your review is in{rs?.listing_review?.status === 'waiting' ? `: it shows once the lister rates you too, or after ${rs.blind_days} days` : ''}.</p>
        <p className="row"><Link className="btn btn--primary" href={`/account/requests/${id}`}>Back to rental {v.request.number}</Link></p></div>
        : v.request.status === 'closed' ? <div className="card stack"><Form action={reviewRental} submit="Send my review"><input type="hidden" name="id" value={id} />
          <label className="field"><span>Stars</span><select name="rating" required defaultValue=""><option value="">Choose</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}</select></label>
          <label className="field"><span>How was the item and the lister?</span><textarea name="body" maxLength={2000} /></label></Form></div>
        : <div className="card stack"><p>The review opens when the rental is finished.</p><p className="row"><Link className="btn btn--primary" href={`/account/requests/${id}`}>Open the rental</Link></p></div>}
    </div>
  );
}
