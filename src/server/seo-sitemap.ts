import 'server-only';
import type { SitemapUrl } from '@almash/kit/seo/sitemap.ts';
import { seoSitemap, seoGeo, type CountryData } from '@/server/seo';
import { itemPath } from '@/features/seo/grammar';

// The programmatic pages' share of the sitemap. Every row the database returns already passed the gate (facts for an
// item, live listings in range for a place and an item in a place); nothing coming soon is ever listed.
export const FILE = 25_000;
export type Kind = 'items' | 'places' | 'pairs' | 'grid';
export async function seoUrls(kind: Kind, offset = 0, limit = FILE): Promise<SitemapUrl[]> {
  if (kind === 'items') return (await seoSitemap<Array<{ slug: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: itemPath(x.slug), lastmod: x.lastmod }));
  if (kind === 'places') return (await seoSitemap<Array<{ slug: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: `/where/${x.slug}`, lastmod: x.lastmod }));
  if (kind === 'grid') return (await seoSitemap<Array<{ item: string; term: string; place: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: itemPath(x.item, { kind: 'termplace', term: x.term, place: x.place }), lastmod: x.lastmod }));
  return (await seoSitemap<Array<{ item: string; place: string; lastmod: string }>>({ kind, offset, limit })).map((x) => ({ path: itemPath(x.item, { kind: 'place', place: x.place }), lastmod: x.lastmod }));
}
/** Hubs that are always indexable: the catalogue, a hub per category, the places index and each open region with places. */
export async function seoHubs(categories: string[]): Promise<SitemapUrl[]> {
  const ca = await seoGeo<CountryData>({ country: 'ca' }).catch(() => null);
  return [{ path: '/catalogue', lastmod: null }, ...categories.map((c) => ({ path: `/catalogue/${c}`, lastmod: null })), { path: '/where', lastmod: null },
    ...(ca?.open ? [{ path: '/where/ca', lastmod: null }, ...ca.regions.filter((r) => r.places > 0).map((r) => ({ path: `/where/ca/${r.admin1.toLowerCase()}`, lastmod: null }))] : [])];
}
export const counts = () => seoSitemap<{ scope: string; items: number; places: number; pairs: number; grid: number; addressable: number }>({ kind: 'count' });
