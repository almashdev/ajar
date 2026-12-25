import 'server-only';
import type { SitemapUrl } from '@almash/kit/src/seo/sitemap.ts';
import { seoSitemap, seoGeo, seoCatalogue } from '@/server/seo';
import { itemPath, vsPath, lendPath, isLendAngle, rentVsBuyPath, earnPath } from '@/features/seo/grammar';

// The programmatic pages' share of the sitemap. Every row the database returns already passed the gate (facts for an
// item, live listings in range for a place and an item in a place); nothing coming soon is ever listed.
export const FILE = 25_000;
export type Kind = 'items' | 'places' | 'pairs' | 'grid' | 'vsplace' | 'lend' | 'buy' | 'earn';
export const KINDS: Kind[] = ['items', 'places', 'pairs', 'grid', 'vsplace', 'lend', 'buy', 'earn'];
export async function seoUrls(kind: Kind, offset = 0, limit = FILE): Promise<SitemapUrl[]> {
  if (kind === 'items') return (await seoSitemap<Array<{ slug: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: itemPath(x.slug), lastmod: x.lastmod }));
  if (kind === 'buy' || kind === 'earn') return (await seoSitemap<Array<{ slug: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: kind === 'buy' ? rentVsBuyPath(x.slug) : earnPath(x.slug), lastmod: x.lastmod }));
  if (kind === 'places') return (await seoSitemap<Array<{ slug: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: `/where/${x.slug}`, lastmod: x.lastmod }));
  if (kind === 'vsplace') return (await seoSitemap<Array<{ item: string; other: string; place: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: vsPath(x.item, x.other, x.place), lastmod: x.lastmod }));
  if (kind === 'lend') return (await seoSitemap<Array<{ item: string; angle: string; place: string | null; lastmod: string }>>({ kind, offset, limit })).filter((x) => isLendAngle(x.angle)).map((x) => ({ path: lendPath(x.item, x.angle as never, x.place ?? undefined), lastmod: x.lastmod }));
  if (kind === 'grid') return (await seoSitemap<Array<{ item: string; term: string; place: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: itemPath(x.item, { kind: 'termplace', term: x.term, place: x.place }), lastmod: x.lastmod }));
  return (await seoSitemap<Array<{ item: string; place: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: itemPath(x.item, { kind: 'place', place: x.place }), lastmod: x.lastmod }));
}
/** Hubs that are always indexable: the catalogue, a hub per category that has items, the places index and each open region with places. */
export async function seoHubs(categories: string[]): Promise<SitemapUrl[]> {
  const [ca, filled] = await Promise.all([seoGeo({ slug: 'canada' }).catch(() => null), Promise.all(categories.map(async (c) => (await seoCatalogue({ category: c, limit: 1 })).total > 0))]);
  const regions = ca?.kind === 'country' && ca.open ? ca.regions.filter((r) => r.places > 0).map((r) => ({ path: `/where/${r.slug}`, lastmod: null })) : [];
  return [{ path: '/catalogue', lastmod: null }, ...categories.filter((_, i) => filled[i]).map((c) => ({ path: `/catalogue/${c}`, lastmod: null })), { path: '/where', lastmod: null }, ...(ca?.kind === 'country' && ca.open ? [{ path: '/where/canada', lastmod: null }] : []), ...regions];
}
export interface Counts { scope: string; items: number; places: number; pairs: number; grid: number; vsplace: number; lend: number; buy: number; earn: number; addressable: number; parts?: { places: number; items: number; families: Record<string, number>; total: number } }
/** How many addresses each kind lists. 'files' leaves out the size of the whole grammar, which is too slow to count on a request. */
export const counts = () => seoSitemap<Counts>({ kind: 'files' });
