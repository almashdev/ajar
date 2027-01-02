import { notFound } from 'next/navigation';
import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { lastGood } from '@/lib/last-good';
import { api } from '@/lib/db/repo';
import { media, type Card } from '@/server/site';
import { Crumbs, JsonLd, ListingCard } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';

// One collection (YP-28): its live listings, in the order the team set. Search title and description fall back to
// wording built from the title, within the lengths the SEO audit asks for.
interface Col { slug: string; title: string; blurb: string; seo_title: string | null; seo_description: string | null; updated_at: string; listings: Card[] }
type P = { params: Promise<{ slug: string }> };
const get = async (slug: string) => (/^[a-z0-9-]{3,80}$/.test(slug) ? lastGood(`collection_get:${slug}`, () => api<Col | null>('collection_get', { slug })) : null);
const title = (c: Col) => c.seo_title ?? (c.title.length >= 14 ? c.title.slice(0, 52) : `${c.title}: rentals near you`);
const desc = (c: Col) => {
  if (c.seo_description) return c.seo_description;
  const b = c.blurb.trim();
  const t = b.length >= 70 ? b : `${b ? `${b} ` : ''}${c.title}: hand-picked rentals from people near you in the Greater Toronto Area, on Ajar.`;
  return t.length > 160 ? `${t.slice(0, 157).replace(/\s+\S*$/, '')}...` : t;
};
export async function generateMetadata({ params }: P) {
  const c = await get((await params).slug);
  if (!c || !c.listings.length) return {};
  const ph = c.listings.find((l) => l.photo)?.photo;
  return pageMeta(SITE, { title: title(c), description: desc(c), path: `/collections/${c.slug}`, image: ph ? media(ph.key) : undefined, imageAlt: ph?.alt });
}
export default async function Collection({ params }: P) {
  const c = await get((await params).slug);
  if (!c || !c.listings.length) notFound();
  const trail = [['Home', '/'], ['Collections', '/collections'], [c.title]] as const;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/collections/${c.slug}`} nodes={[{ '@type': 'ItemList', name: c.title, url: `${SITE.origin}/collections/${c.slug}`, itemListElement: c.listings.map((l, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE.origin}/listing/${l.slug}`, name: l.title })) }]} />
      <Crumbs trail={trail} /><CategoryBar />
      <h1>{c.title}</h1>
      {c.blurb ? <p className="lead">{c.blurb}</p> : null}
      <h2>{c.listings.length} {c.listings.length === 1 ? 'rental' : 'rentals'} in this collection</h2>
      <ul className="cards">{c.listings.map((l, i) => <ListingCard key={l.id} c={l} eager={i < 4} />)}</ul>
      <p style={{ marginTop: 16 }}><Link href="/collections">More collections</Link> · <Link href="/rent">Browse every rental</Link></p>
    </div>
  );
}
