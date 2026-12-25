import { notFound } from 'next/navigation';
import { api } from '@/lib/db/repo';
import { CONDITIONS, day, money, dayWord, plural } from '@/lib/format';
import { currentAccount } from '@/server/account';
import { requireStore, storeHost } from '@/server/store';
import { RentForm } from '@/features/rentals/RentForm';
import { todayIso } from '@/lib/dates';

// One item of a store, booked on the store: the same rent request, terms and payment as everywhere, in the store's
// own frame. Only the store owner's own live items open here.
interface L { id: string; slug: string; title: string; description: string; rules: string; terms: string; status: string; category: string; category_id: string | null; place: string; condition: string; price_day_cents: number; price_week_cents: number | null;
  price_hour_cents: number | null; min_days: number; deposit_cents: number; units: number; rent_mode: 'daily' | 'hourly' | 'both'; slot_minutes: number; open_hours: Record<string, [number, number]>; instant_book: boolean;
  photos: Array<{ key: string; alt: string }>; rating: { count: number; average: number | null; markup: boolean }; reviews: Array<{ id: string; rating: number; body: string; at: string; by: string }> }
type P = { params: Promise<{ slug: string }> };
async function get(slug: string): Promise<L | null> {
  const host = await storeHost();
  if (!host || !(await api<{ ok: boolean }>('store_listing_ok', { host, slug })).ok) return null;
  return api<L | null>('listing_get', { slug, account_id: (await currentAccount())?.id ?? null });
}
export async function generateMetadata({ params }: P) {
  const [s, l] = await Promise.all([requireStore(), get((await params).slug)]);
  if (!l) return { title: 'Not found', robots: { index: false, follow: false } };
  return { title: `${l.title} | ${s.name}`, description: l.description.slice(0, 155), alternates: { canonical: `${s.origin}/listing/${l.slug}` }, openGraph: { title: l.title, url: `${s.origin}/listing/${l.slug}`, siteName: s.name } };
}
export default async function StoreListing({ params }: P) {
  const { slug } = await params;
  const [s, l] = await Promise.all([requireStore(), get(slug)]);
  if (!l || l.status !== 'published') notFound();
  const today = todayIso();
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: l.title, description: l.description.slice(0, 500), image: l.photos.map((p) => `${s.origin}/media/${p.key}`), brand: { '@type': 'Brand', name: s.name },
    offers: { '@type': 'Offer', price: (l.price_day_cents / 100).toFixed(2), priceCurrency: 'CAD', availability: 'https://schema.org/InStock', url: `${s.origin}/listing/${l.slug}` },
    ...(l.rating.markup && l.rating.average ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(l.rating.average).toFixed(1), reviewCount: l.rating.count } } : {}) };
  return (
    <div className="wrap">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="lp">
        <div>
          <div className="gallery">{l.photos.map((p, i) => <img key={p.key} src={`/media/${p.key}`} alt={p.alt || `${l.title}, photo ${i + 1}`} width={i ? 300 : 900} height={i ? 300 : 675} loading={i ? 'lazy' : 'eager'} />)}</div>
          <h1 style={{ marginTop: 18 }}>{l.title}</h1>
          <p className="row"><span className="badge">{l.category}</span><span className="badge">{CONDITIONS[l.condition] ?? ''}</span><span className="badge">Pickup in {l.place}</span></p>
          <h2>About this item</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{l.description}</p>
          {l.rules ? <><h2>Rules</h2><p style={{ whiteSpace: 'pre-line' }}>{l.rules}</p></> : null}
          {l.terms ? <><h2>Rental terms of {s.name}</h2><p style={{ whiteSpace: 'pre-line' }}>{l.terms}</p></> : null}
          <h2>Reviews{l.rating.count ? ` (${l.rating.count})` : ''}</h2>
          {l.reviews.length ? <ul className="thread">{l.reviews.map((r) => <li key={r.id}><small>{r.by} · {day(r.at)} · {r.rating} of 5</small><p>{r.body}</p></li>)}</ul> : <p className="muted">No reviews yet.</p>}
        </div>
        <aside className="sticky" aria-label="Rent this item"><div className="card stack">
          {l.rent_mode !== 'hourly' ? <p className="price" style={{ fontSize: '1.5rem' }}>{money(l.price_day_cents)} <small>a {dayWord(l.category_id)}</small></p> : null}
          {l.rent_mode !== 'daily' && l.price_hour_cents ? <p className="price">{money(l.price_hour_cents)} <small>an hour</small></p> : null}
          {l.price_week_cents ? <p className="muted">{money(l.price_week_cents)} a week</p> : null}
          <dl className="kv"><dt>Shortest rental</dt><dd>{plural(l.min_days, dayWord(l.category_id))}</dd>{l.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(l.deposit_cents)}</dd></> : null}</dl>
          <RentForm slug={l.slug} today={today} units={l.units} mode={l.rent_mode} slot={l.slot_minutes} hours={l.open_hours} instant={l.instant_book} />
        </div></aside>
      </div>
    </div>
  );
}
