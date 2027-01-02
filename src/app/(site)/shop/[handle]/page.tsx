import { BlockMember } from '@/features/account/BlockMember';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { lastGood } from '@/lib/last-good';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { media, type Card } from '@/server/site';
import { AreaMap } from '@/features/item/AreaMap';
import { WhoCard } from '@/features/item/WhoCard';
import { boot, setting } from '@/server/site';
import { Crumbs, JsonLd, ListingCard } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';

// A lister's shop page (YP-05): name, logo, banner, introduction, area, response time, every live listing and the
// reviews. Never a phone, an email or an address: the area is the centre of the lister's municipality.
interface Shop { handle: string; name: string; bio: string; logo: string | null; banner: string | null; updated_at: string; since: string; verified: boolean; first: string; response_minutes: number | null; accept_percent: number | null;
  rating: { count: number; average: number | null; markup: boolean }; area: { id: string; name: string; lat: number; lng: number } | null; listings: Card[];
  email_checked: boolean; phone_checked: boolean; id_checked: boolean; rentals: number;
  reviews: Array<{ id: string; rating: number; body: string; reply: string | null; at: string; by: string }> }
type P = { params: Promise<{ handle: string }> };
const get = async (handle: string) => (/^[a-z0-9][a-z0-9-]{2,39}$/.test(handle) ? lastGood(`shop_get:${handle}`, () => api<Shop | null>('shop_get', { handle })) : null);
export const revalidate = 300;
export async function generateMetadata({ params }: P) {
  const s = await get((await params).handle);
  if (!s) return { title: 'Not found', robots: { index: false } };
  const desc = `Rent from ${s.name}${s.area ? ` in ${s.area.name}` : ''} on Ajar: ${s.listings.length} ${s.listings.length === 1 ? 'item' : 'items'} to rent by the day. ${s.bio}`.replace(/\s+/g, ' ').slice(0, 158);
  return pageMeta(SITE, { title: (`Rent from ${s.name}` + (s.name.length < 12 ? ' near you' : '')).slice(0, 52), description: desc.length >= 70 ? desc : `${desc} Request dates and pay safely on Ajar.`, path: `/shop/${s.handle}`, image: s.banner ? media(s.banner) : s.logo ? media(s.logo) : undefined });
}
export default async function ShopPage({ params }: P) {
  const [s, b] = await Promise.all([params.then((p) => get(p.handle)), boot()]);
  if (!s) notFound();
  const path = `/shop/${s.handle}`;
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [s.name]] as const;
  const cats = [...new Set(s.listings.map((l) => l.category))];
  const org = { '@type': 'Organization', '@id': `${SITE.origin}${path}#shop`, name: s.name, url: `${SITE.origin}${path}`, description: s.bio || undefined, logo: s.logo ? `${SITE.origin}${media(s.logo)}` : undefined,
    areaServed: s.area ? { '@type': 'City', name: s.area.name } : undefined,
    aggregateRating: s.rating.markup && s.rating.average ? { '@type': 'AggregateRating', ratingValue: Number(s.rating.average).toFixed(1), reviewCount: s.rating.count } : undefined };
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={path} nodes={[org]} />
      <Crumbs trail={trail} />
      {s.banner ? <img className="shop-banner" src={media(s.banner)} alt="" width={1200} height={300} /> : null}
      <div className="shop-head"><WhoCard heading="h1" w={{ ...s, business: s.name, listings: s.listings.length }}>
        <p className="row">{s.area ? <span>Rents from {s.area.name}</span> : null}{cats.length > 1 ? cats.map((c) => <span key={c} className="badge">{c}</span>) : null}</p></WhoCard></div>
      <h2>Items to rent from {s.name}</h2>
      <ul className="cards pair" data-testid="shop-listings">{s.listings.map((c, i) => <ListingCard key={c.id} c={c} eager={i < 4} />)}</ul>
      <h2>Reviews</h2>
      {s.reviews.length ? <ul className="thread">{s.reviews.map((r) => <li key={r.id}><small>{r.by} · {day(r.at)} · {r.rating} of 5</small><p>{r.body}</p>{r.reply ? <p className="small"><strong>{s.first} replied:</strong> {r.reply}</p> : null}</li>)}</ul>
        : <p className="muted">No reviews yet. Reviews come only from renters after a finished rental.</p>}
      {s.area ? <section className="lp-sec" aria-labelledby="area-h"><h2 id="area-h">Pickup area</h2><AreaMap lat={Number(s.area.lat)} lng={Number(s.area.lng)} tiles={setting(b, 'map_tiles_url', '')} label={`Map of ${s.area.name}`} /></section> : null}
      {s.area ? <p className="small muted">Pickup is in {s.area.name}. The exact place is shared once a rental is confirmed. <Link href={`/search?near=${s.area.id}`}>See more rentals near {s.area.name} on a map</Link>.</p> : null}
      <p className="small muted">Phone numbers and emails stay private. Messages go through Ajar.</p>
      <p className="small"><Link href={`/report?about=${encodeURIComponent(path)}`} rel="nofollow">Report this lister</Link></p>
      <BlockMember who="this lister" by={{ handle: s.handle }} />
      <CategoryBar />
    </div>
  );
}
