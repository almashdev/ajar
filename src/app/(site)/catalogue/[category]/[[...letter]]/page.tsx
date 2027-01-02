import { VizBoard } from '@almash/kit/seo-viz';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { seoCatalogue } from '@/server/seo';
import { letterOf } from '@/features/seo/grammar';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';

// A category's catalogue. The hub and each letter are offered to search; a later page (?page=) is only navigation (noindex).
const PER = 100;
type P = { params: Promise<{ category: string; letter?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function load(p: P) {
  const [{ category, letter }, sp, b] = await Promise.all([p.params, p.searchParams, boot()]);
  const c = b.categories.find((x) => x.id === category);
  if (!c || (letter && (letter.length !== 1 || !letterOf(letter[0]!)))) return null;
  const page = Math.min(Math.max(Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1, 1), 5000);
  const L = letter ? letterOf(letter[0]!)! : undefined;
  const d = await seoCatalogue({ category: c.id, letter: L, limit: PER, offset: (page - 1) * PER });
  return { c, L, page, d };
}
export async function generateMetadata(p: P) {
  const r = await load(p);
  if (!r) return {};
  if (r.L && !r.d.total) return {};
  const hub = r.page === 1;
  return pageMeta(SITE, { title: r.L ? fitTitle(`${r.c.name} to rent, letter ${r.L}`) : fitTitle(`${r.c.name} to rent: the catalogue`), description: fitDescription(r.L ? `${r.c.name} to rent that start with ${r.L}.` : r.c.blurb, [`Browse ${r.d.total.toLocaleString('en-CA')} kinds of things to rent, with estimated day prices.`]), path: `/catalogue/${r.c.id}${r.L ? `/${r.L.toLowerCase()}` : ''}`, noindex: !hub });
}
export default async function CategoryCatalogue(p: P) {
  const r = await load(p);
  if (!r || (r.L && !r.d.total)) notFound(); // a letter no item starts with
  const { c, L, page, d } = r;
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], ...(L ? [[c.name, `/catalogue/${c.id}`] as const, [L] as const] : [[c.name] as const])] as const;
  const base = `/catalogue/${c.id}${L ? `/${L.toLowerCase()}` : ''}`;
  const pages = Math.max(1, Math.ceil(d.total / PER));
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={base} />
      <Crumbs trail={trail} /><CategoryBar />
      <h1>{c.name} to rent{L ? `: ${L}` : ''}</h1>
      <p className="muted">{c.blurb} <Link href={`/rent/${c.id}`}>See live {c.name.toLowerCase()} listings</Link>.</p>
      {d.letters.length > 1 ? <nav aria-label="Items by first letter"><ul className="chips">{d.letters.map((x) => <li key={x.letter}><Link href={`/catalogue/${c.id}/${x.letter.toLowerCase()}`}>{x.letter} ({x.n})</Link></li>)}</ul></nav> : null}
      <VizBoard sections={[{ id: 'items', heading: L ? `Starting with ${L}` : `All ${c.name.toLowerCase()}`, icon: 'box', paras: [pages > 1 ? `Page ${page} of ${pages}.` : ''].filter(Boolean), stats: [{ value: d.total.toLocaleString('en-CA'), label: d.total === 1 ? 'kind of thing to rent' : 'kinds of things to rent', icon: 'box' }] }]} />
      <ul className="chips" data-testid="catalogue-items">{d.items.map((x) => <li key={x.slug}><Link href={`/rent-a/${x.slug}`}>{x.name}</Link></li>)}</ul>
      {pages > 1 ? <nav className="pager" aria-label="Pages">
        {page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={`${base}?page=${page - 1}`} rel="prev">Previous page</Link> : null}
        {page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={`${base}?page=${page + 1}`} rel="next">Next page</Link> : null}</nav> : null}
    </div>
  );
}
