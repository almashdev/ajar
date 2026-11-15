import { api } from '@/lib/db/repo';
import { requireStore } from '@/server/store';
import { ListingCard } from '@/features/site/parts';
import type { Card } from '@/server/site';

// A store's home: its introduction and every live item of its owner.
export async function generateMetadata() {
  const s = await requireStore();
  const description = (s.tagline || s.bio || `Rent from ${s.name}: see every item, the price per day, and book online.`).slice(0, 160);
  return { title: s.name, description, alternates: { canonical: s.origin }, openGraph: { title: s.name, description, url: s.origin, siteName: s.name }, icons: s.logo ? { icon: `/media/${s.logo}` } : undefined };
}
export default async function StoreHome() {
  const s = await requireStore();
  const shop = await api<{ listings: Card[]; area: { name: string } | null; rating: { count: number; average: number | null } | null } | null>('shop_get', { handle: s.handle });
  const ld = { '@context': 'https://schema.org', '@type': 'Store', name: s.name, url: s.origin, ...(s.bio ? { description: s.bio.slice(0, 300) } : {}), ...(shop?.area ? { areaServed: shop.area.name } : {}) };
  return (
    <div className="wrap">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      {s.banner ? <img className="store-banner" src={`/media/${s.banner}`} alt="" width={1200} height={300} /> : null}
      <h1>{s.name}</h1>
      {s.tagline ? <p className="lead">{s.tagline}</p> : null}
      {s.bio ? <p style={{ whiteSpace: 'pre-line' }}>{s.bio}</p> : null}
      <h2>Items to rent{shop?.area ? ` in ${shop.area.name}` : ''}</h2>
      {shop?.listings.length ? <ul className="cards" data-testid="store-items">{shop.listings.map((c, i) => <ListingCard key={c.id} c={{ ...c, featured: false }} eager={i < 4} />)}</ul> : <p className="muted">New items are on their way. Check back soon.</p>}
    </div>
  );
}
