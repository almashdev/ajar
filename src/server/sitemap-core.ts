import 'server-only';
import type { SitemapUrl } from '@almash/kit/src/seo/sitemap.ts';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { MAX_URLS } from '@almash/kit/src/seo/sitemap.ts';
import { answerPaths } from '@almash/kit/src/answers/index.ts';
import { answers } from '@/server/answers';
import { SITE } from '@/lib/site-seo';
import { api } from '@/lib/db/repo';
import { boot, collections, seoPages, media } from '@/server/site';
import { allTowns, NO_SHOPS } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { supplyItems } from '@/server/supply';
import { learn } from '@/features/learn/server';
import { publishedNotes } from '@/server/notes';
import { NOTES_PATH } from '@/features/notes/config';

// Static pages, every category and its catalogue, every town and every category in it, every rental shop and every live listing (almash
// REQ-134: nothing is held back for having little on it). lastmod is the newest change to the listings on the page.
const STATIC = ['/', '/rent', '/cars-for-rent', '/list-your-items', '/list-your-items/stays-and-boats', '/how-it-works', '/cancellation-policy', '/about', '/trust-and-safety', '/faq', '/guide', '/blog', '/search', '/buy', '/contact', '/careers', '/terms', '/privacy'];
/** The list, kept: when the database cannot answer, the last good one stands, never one with pages missing. */
export const coreUrls = (): Promise<SitemapUrl[]> => sharedRead('sitemap_core', readUrls);
/** Its files, 50,000 addresses each: core.xml, then core-2.xml and on. */
export const coreFiles = async (): Promise<string[]> => Array.from({ length: Math.max(1, Math.ceil((await coreUrls()).length / MAX_URLS)) }, (_, i) => `/sitemaps/core${i ? `-${i + 1}` : ''}.xml`);
export async function coreFile(name: string): Promise<SitemapUrl[] | null> {
  const i = (await coreFiles()).indexOf(`/sitemaps/${name}`);
  return i < 0 ? null : (await coreUrls()).slice(i * MAX_URLS, (i + 1) * MAX_URLS);
}
async function readUrls(): Promise<SitemapUrl[]> {
  const notes = await publishedNotes();
  const [b, s, cols, shops, content, guide, sr, stays] = await Promise.all([boot(), seoPages(), collections(), api<Array<{ handle: string; lastmod: string }>>('shop_pages'), api<Array<{ path: string; lastmod: string }>>('content_pages'), learn.publicGuide('member').catch(() => null), readShops(), supplyItems({ per: 8 })]);
  if (sr === NO_SHOPS) throw new Error('the rental shops could not be read');
  // a page of shops changed when its newest shop did
  const mods = new Map<string, string>();
  for (const x of sr.shops) for (const k of [x.place_id, ...x.items.map((i) => `${x.place_id}|${i.category_id}`)]) if (x.lastmod > (mods.get(k) ?? '')) mods.set(k, x.lastmod);
  const newest = (place: string, category?: string) => mods.get(category ? `${place}|${category}` : place) ?? null;
  const later = (a: string | null | undefined, c: string | null) => [a, c].filter((x): x is string => !!x).sort().at(-1) ?? null;
  const cat = new Map(s.categories.map((c) => [c.id, c.lastmod]));
  const urls: SitemapUrl[] = [
    ...STATIC.map((path) => ({ path, lastmod: path === '/' || path === '/rent' ? s.all.lastmod : null })),
    ...['/catalogue', '/where', ...answerPaths(await answers())].map((path) => ({ path, lastmod: null })),
    ...b.categories.flatMap((c) => [{ path: `/rent/${c.id}`, lastmod: cat.get(c.id) ?? null }, { path: `/catalogue/${c.id}`, lastmod: null }]),
    ...allTowns(sr, b.places).flatMap((p) => {
      const l = s.places.find((x) => x.id === p.id);
      return [{ path: `/in/${p.id}`, lastmod: later(l?.lastmod, newest(p.id)) },
        ...b.categories.map((c) => { const x = s.pairs.find((y) => y.category === c.id && y.place === p.id); return { path: `/rent/${c.id}/${p.id}`, lastmod: later(x?.lastmod, newest(p.id, c.id)) }; })];
    }),
    { path: '/pick', lastmod: null },
    ...(stays.total ? [{ path: '/stays-boats-chauffeurs', lastmod: null }] : []),
    ...['/shops', '/shops/towns'].map((path) => ({ path, lastmod: sr.shops.map((x) => x.lastmod).sort().at(-1) ?? null })),
    ...sr.shops.map((x) => ({ path: `/shops/${x.slug}`, lastmod: x.lastmod })),
    ...(cols.length ? [{ path: '/collections', lastmod: cols.map((c) => c.lastmod).sort().at(-1) ?? null }] : []),
    ...cols.map((c) => ({ path: `/collections/${c.slug}`, lastmod: c.lastmod })),
    ...shops.map((x) => ({ path: `/shop/${x.handle}`, lastmod: x.lastmod })),
    ...content.map((x) => ({ path: x.path, lastmod: x.lastmod })),
    ...(notes.length ? [{ path: NOTES_PATH, lastmod: notes[0]!.updatedAt }, ...notes.map((n) => ({ path: `${NOTES_PATH}/${n.slug}`, lastmod: n.updatedAt }))] : []),
    ...(guide?.sections ?? []).map((x) => ({ path: `/guide/${x.slug}`, lastmod: null })),
    ...s.listings.map((l) => ({ path: `/listing/${l.slug}`, lastmod: l.lastmod, images: l.photo ? [{ loc: `${SITE.origin}${media(l.photo)}`, title: l.title }] : undefined }))
  ];
  return urls;
}
