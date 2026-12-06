import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { seoCatalogue } from '@/server/seo';
import { Crumbs, JsonLd } from '@/features/site/parts';

export const generateMetadata = () => pageMeta(SITE, { title: 'Everything you can rent on Ajar', description: 'Browse the catalogue of things to rent from people nearby, by category: tools, cameras, camping gear, party supplies, books and more.', path: '/catalogue' });
export default async function Catalogue() {
  const b = await boot();
  const lists = await Promise.all(b.categories.map((c) => seoCatalogue({ category: c.id, limit: 8 })));
  const trail = [['Home', '/'], ['Catalogue']] as const;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/catalogue" />
      <Crumbs trail={trail} />
      <h1>Everything you can rent on Ajar</h1>
      <p className="muted">Pick a category, then an item to see an estimated rental price, how renting works and live listings nearby.</p>
      {b.categories.map((c, i) => (
        <section key={c.id} aria-labelledby={`c-${c.id}`}>
          <h2 id={`c-${c.id}`}><Link href={`/catalogue/${c.id}`}>{c.name}</Link></h2>
          <p className="muted">{c.blurb}</p>
          <ul className="chips">{lists[i]!.items.slice(0, 8).map((x) => <li key={x.slug}><Link href={`/rent-a/${x.slug}`}>{x.name} rental</Link></li>)}
            {lists[i]!.total > 8 ? <li><Link href={`/catalogue/${c.id}`}>All {lists[i]!.total} in {c.name.toLowerCase()}</Link></li> : null}</ul>
        </section>
      ))}
    </div>
  );
}
