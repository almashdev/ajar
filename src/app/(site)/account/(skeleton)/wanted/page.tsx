import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { listYours, type WantedNear } from '@/features/wanted/near';
import { api } from '@/lib/db/repo';
import { dayRange, money } from '@/lib/format';
import { requireAccount } from '@/server/account';

// What people near a lister are looking for (REQ-031). It never says who asked; "List yours" opens a draft with the
// name and the category filled in, and the person hears the moment it goes live.
export const metadata = privateMeta('Wanted near you');
export const dynamic = 'force-dynamic';
export default async function Wanted() {
  const a = await requireAccount('/account/wanted');
  const w = await api<WantedNear>('wanted_near', { account_id: a.id });
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Wanted near you</h1>
      <p className="muted">{w.place ? `What people within ${w.km} km of ${w.place} want to rent.` : <>What people want to rent. <Link href="/account/profile">Add your town</Link> to see the ones near you.</>} List yours and we tell them the same day.</p>
      {w.rows.length ? <ul className="shop-cards" data-testid="wanted-near">{w.rows.map((q) => (
        <li key={q.id} className="shop-card">
          <h2>{q.title}{q.quantity > 1 ? ` (${q.quantity})` : ''}</h2>
          <p className="small muted">{q.place ?? 'Anywhere'}{q.km !== null ? `, about ${q.km} km away` : ''}</p>
          <p className="small">{dayRange(q.start_date, q.end_date)}{q.budget_cents ? `, up to ${money(q.budget_cents)} a day` : ''}</p>
          {q.details ? <p className="small muted">{q.details}</p> : null}
          <p className="shop-ask row">{q.invited ? <Link className="btn btn--primary btn--sm sm" href="/account/quotes">Send a price</Link> : null}<Link className={`btn btn--sm sm ${q.invited ? 'btn--ghost ghost' : 'btn--primary'}`} href={listYours(q)} aria-label={`List yours: ${q.title}`}>List yours</Link></p>
        </li>))}</ul> : <div className="card center"><p>Nobody near you is looking for something right now.</p><p><Link className="btn btn--primary amber" href="/account/listings/new">List an item anyway</Link></p></div>}
    </div>
  );
}
