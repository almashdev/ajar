import 'server-only';
import type { SitemapUrl } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { api } from '@/lib/db/repo';
import { boot, collections, seoPages, media } from '@/server/site';
import { allTowns, countIn, placeOpen, shopIndexable } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { supplyItems } from '@/server/supply';
import { learn } from '@/features/learn/server';
import { publishedNotes } from '@/server/notes';
import { NOTES_PATH } from '@/features/notes/config';

// Static pages, every category, and the places and category-in-place pages that pass the inventory gate (at least the
// setting's number of live listings, Boook.ca items or rental shops), the shop pages with enough facts, and every live listing. lastmod is the newest change to the listings on the page.
const STATIC = ['/', '/rent', '/cars-for-rent', '/list-your-items', '/list-your-items/stays-and-boats', '/how-it-works', '/cancellation-policy', '/about', '/trust-and-safety', '/faq', '/guide', '/blog', '/search', '/buy', '/contact', '/careers', '/terms', '/privacy'];
export async function coreUrls(): Promise<{ urls: SitemapUrl[]; categories: string[] }> {
  const notes = await publishedNotes();
  const [b, s, cols, shops, content, guide, sr, stays] = await Promise.all([boot(), seoPages(), collections(), api<Array<{ handle: string; lastmod: string }>>('shop_pages').catch(() => []), api<Array<{ path: string; lastmod: string }>>('content_pages').catch(() => []), learn.publicGuide('member').catch(() => null), readShops(), supplyItems({ per: 8 })]);
  // a page of shops changed when its newest shop did
  const mods = new Map<string, string>();
  for (const x of sr.shops) for (const k of [x.place_id, ...x.items.map((i) => `${x.place_id}|${i.category_id}`)]) if (x.lastmod > (mods.get(k) ?? '')) mods.set(k, x.lastmod);
  const newest = (place: string, category?: string) => mods.get(category ? `${place}|${category}` : place) ?? null;
  const later = (a: string | null | undefined, c: string | null) => [a, c].filter((x): x is string => !!x).sort().at(-1) ?? null;
  const cat = new Map(s.categories.map((c) => [c.id, c.lastmod]));
  const urls: SitemapUrl[] = [
    ...STATIC.map((path) => ({ path, lastmod: path === '/' || path === '/rent' ? s.all.lastmod : null })),
    ...b.categories.map((c) => ({ path: `/rent/${c.id}`, lastmod: cat.get(c.id) ?? null })),
    ...allTowns(sr, b.places).flatMap((p) => {
      const l = s.places.find((x) => x.id === p.id);
      if (!l && !countIn(sr, p.id)) return [];
      return [...(placeOpen(sr, l?.count ?? 0, s.min, p.id) ? [{ path: `/in/${p.id}`, lastmod: later(l?.lastmod, newest(p.id)) }] : []),
        ...b.categories.flatMap((c) => { const x = s.pairs.find((y) => y.category === c.id && y.place === p.id); return placeOpen(sr, x?.count ?? 0, s.min, p.id, c.id) ? [{ path: `/rent/${c.id}/${p.id}`, lastmod: later(x?.lastmod, newest(p.id, c.id)) }] : []; })];
    }),
    ...(stays.total ? [{ path: '/stays-boats-chauffeurs', lastmod: null }] : []),
    ...(sr.shops.length >= sr.min_shops ? ['/shops', '/shops/towns'].map((path) => ({ path, lastmod: sr.shops.map((x) => x.lastmod).sort().at(-1) ?? null })) : []),
    ...sr.shops.filter((x) => shopIndexable(sr, x)).map((x) => ({ path: `/shops/${x.slug}`, lastmod: x.lastmod })),
    ...(cols.length ? [{ path: '/collections', lastmod: cols.map((c) => c.lastmod).sort().at(-1) ?? null }] : []),
    ...cols.map((c) => ({ path: `/collections/${c.slug}`, lastmod: c.lastmod })),
    ...shops.map((x) => ({ path: `/shop/${x.handle}`, lastmod: x.lastmod })),
    ...content.map((x) => ({ path: x.path, lastmod: x.lastmod })),
    ...(notes.length ? [{ path: NOTES_PATH, lastmod: notes[0]!.updatedAt }, ...notes.map((n) => ({ path: `${NOTES_PATH}/${n.slug}`, lastmod: n.updatedAt }))] : []),
    ...(guide?.sections ?? []).map((x) => ({ path: `/guide/${x.slug}`, lastmod: null })),
    ...s.listings.map((l) => ({ path: `/listing/${l.slug}`, lastmod: l.lastmod, images: l.photo ? [{ loc: `${SITE.origin}${media(l.photo)}`, title: l.title }] : undefined }))
  ];
  return { urls, categories: b.categories.map((c) => c.id) };
}
