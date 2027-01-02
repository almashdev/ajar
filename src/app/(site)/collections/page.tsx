import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { collections, media } from '@/server/site';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';

// Collections (YP-28): hand-picked lists of rentals by our team.
export const generateMetadata = () => pageMeta(SITE, { title: 'Rental collections and ideas', description: 'Hand-picked rentals for projects, trips and parties, chosen by the Ajar team from listings by people near you in the Greater Toronto Area.', path: '/collections' });
export default async function Collections() {
  const rows = await collections();
  const trail = [['Home', '/'], ['Collections']] as const;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/collections" />
      <Crumbs trail={trail} /><CategoryBar />
      <h1>Collections</h1>
      <p className="lead">Ideas to get started: rentals that go well together, picked by our team from listings near you.</p>
      {rows.length ? <ul className="cards">{rows.map((c) => <li key={c.slug} className="lcard"><Link href={`/collections/${c.slug}`}>
        <div className="ph">{c.photo ? <img src={media(c.photo.key)} alt={c.photo.alt || c.title} width={400} height={300} loading="lazy" decoding="async" /> : null}</div>
        <div className="body"><h2 style={{ fontSize: '1.1rem', margin: 0 }}>{c.title}</h2><span className="muted small">{c.count} {c.count === 1 ? 'rental' : 'rentals'}</span></div></Link></li>)}</ul>
        : <p>New collections are on the way. Until then, <Link href="/rent">browse every rental</Link>.</p>}
    </div>
  );
}
