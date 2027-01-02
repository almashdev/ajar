import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { seoCatalogue } from '@/server/seo';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';

export const generateMetadata = () => pageMeta(SITE, { title: 'Catalogue: everything to rent, by category', description: 'Browse the catalogue of things to rent from people nearby, by category: tools, cameras, camping gear, party supplies, books and more.', path: '/catalogue' });
export default async function Catalogue() {
  const b = await boot();
  const lists = await Promise.all(b.categories.map((c) => seoCatalogue({ category: c.id, limit: 8 })));
  const trail = [['Home', '/'], ['Catalogue']] as const;
  const all = lists.reduce((n, l) => n + l.total, 0);
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path="/catalogue" />
      <Crumbs trail={trail} /><CategoryBar />
      <h1>Everything you can rent on Ajar</h1>
      <p className="lead" data-testid="answer">{all.toLocaleString('en-CA')} kinds of things in {lists.filter((l) => l.total > 0).length} categories. Pick one to see what a day costs, how renting it works and who lists it nearby.</p>
      <p className="muted">The catalogue says what can be rented. For what is listed right now, <Link href="/rent">browse rentals</Link>.</p>
      {b.categories.map((c, i) => (
        <section key={c.id} aria-labelledby={`c-${c.id}`}>
          <h2 id={`c-${c.id}`}><Link href={`/${lists[i]!.total ? 'catalogue' : 'rent'}/${c.id}`}>{c.name}</Link></h2>
          <p className="muted">{c.blurb}</p>
          {lists[i]!.total ? <ul className="chips">{lists[i]!.items.slice(0, 8).map((x) => <li key={x.slug}><Link href={`/rent-a/${x.slug}`}>{x.name}</Link></li>)}
            {lists[i]!.total > 8 ? <li><Link href={`/catalogue/${c.id}`}>All {lists[i]!.total.toLocaleString('en-CA')} in {c.name.toLowerCase()}</Link></li> : null}</ul> : null}
        </section>
      ))}
    </div>
  );
}
