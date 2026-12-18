import 'server-only';
import type { SitemapUrl } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { api } from '@/lib/db/repo';
import { boot, collections, seoPages, media } from '@/server/site';
import { learn } from '@/features/learn/server';
import { publishedNotes } from '@/server/notes';
import { NOTES_PATH } from '@/features/notes/config';

// Static pages, every category, and the places and category-in-place pages that pass the inventory gate (at least the
// setting's number of live listings), and every live listing. lastmod is the newest change to the listings on the page.
const STATIC = ['/', '/rent', '/cars-for-rent', '/list-your-items', '/how-it-works', '/cancellation-policy', '/about', '/trust-and-safety', '/faq', '/guide', '/blog', '/search', '/buy', '/contact', '/careers', '/terms', '/privacy'];
export async function coreUrls(): Promise<{ urls: SitemapUrl[]; categories: string[] }> {
  const notes = await publishedNotes();
  const [b, s, cols, shops, content, guide] = await Promise.all([boot(), seoPages(), collections(), api<Array<{ handle: string; lastmod: string }>>('shop_pages').catch(() => []), api<Array<{ path: string; lastmod: string }>>('content_pages').catch(() => []), learn.publicGuide('member').catch(() => null)]);
  const cat = new Map(s.categories.map((c) => [c.id, c.lastmod]));
  const urls: SitemapUrl[] = [
    ...STATIC.map((path) => ({ path, lastmod: path === '/' || path === '/rent' ? s.all.lastmod : null })),
    ...b.categories.map((c) => ({ path: `/rent/${c.id}`, lastmod: cat.get(c.id) ?? null })),
    ...s.places.filter((p) => p.count >= s.min).map((p) => ({ path: `/in/${p.id}`, lastmod: p.lastmod })),
    ...s.pairs.filter((p) => p.count >= s.min).map((p) => ({ path: `/rent/${p.category}/${p.place}`, lastmod: p.lastmod })),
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
