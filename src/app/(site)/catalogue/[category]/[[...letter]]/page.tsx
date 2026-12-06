import { VizBoard } from '@almash/kit/seo-viz';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { seoCatalogue } from '@/server/seo';
import { letterOf } from '@/features/seo/grammar';
import { Crumbs, JsonLd } from '@/features/site/parts';

// A category's catalogue. The first page is the hub (indexed); a letter or a later page is only navigation (noindex).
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
  const hub = !r.L && r.page === 1 && r.d.total > 0;
  return pageMeta(SITE, { title: `${r.c.name} to rent: the catalogue${r.L ? `, ${r.L}` : ''}`, description: `${r.c.blurb} Browse ${r.d.total} ${r.c.name.toLowerCase()} items with estimated rental prices on Ajar.`.slice(0, 158), path: `/catalogue/${r.c.id}${r.L ? `/${r.L.toLowerCase()}` : ''}`, noindex: !hub });
}
export default async function CategoryCatalogue(p: P) {
  const r = await load(p);
  if (!r) notFound();
  const { c, L, page, d } = r;
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], [c.name]] as const;
  const base = `/catalogue/${c.id}${L ? `/${L.toLowerCase()}` : ''}`;
  const pages = Math.max(1, Math.ceil(d.total / PER));
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={`/catalogue/${c.id}`} />
      <Crumbs trail={trail} />
      <h1>{c.name} to rent{L ? `: ${L}` : ''}</h1>
      <p className="muted">{c.blurb} <Link href={`/rent/${c.id}`}>See live {c.name.toLowerCase()} listings</Link>.</p>
      {d.letters.length > 1 ? <nav aria-label="Items by first letter"><ul className="chips">{d.letters.map((x) => <li key={x.letter}><Link href={`/catalogue/${c.id}/${x.letter.toLowerCase()}`}>{x.letter} ({x.n})</Link></li>)}</ul></nav> : null}
      <VizBoard sections={[{ id: 'items', heading: `${c.name} items`, icon: 'box', paras: [pages > 1 ? `Page ${page} of ${pages}.` : ''].filter(Boolean), stats: [{ value: String(d.total), label: d.total === 1 ? 'item' : 'items', icon: 'box' }, ...(d.letters.length > 1 ? [{ value: String(d.letters.length), label: 'first letters', icon: 'tag' }] : [])] }]} />
      <ul className="chips" data-testid="catalogue-items">{d.items.map((x) => <li key={x.slug}><Link href={`/rent-a/${x.slug}`}>{x.name}</Link></li>)}</ul>
      {pages > 1 ? <nav className="pager" aria-label="Pages">
        {page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={`${base}?page=${page - 1}`} rel="prev">Previous page</Link> : null}
        {page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={`${base}?page=${page + 1}`} rel="next">Next page</Link> : null}</nav> : null}
    </div>
  );
}
