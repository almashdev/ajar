import { urlset, type SitemapUrl } from '@almash/kit/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { boot, seoPages, media } from '@/server/site';

// Only indexable, canonical pages with real content: static pages, every category, and the places and
// category-in-place pages that pass the inventory gate (at least the setting's number of live listings), and every
// live listing. lastmod is the newest change to the listings on the page.
export const dynamic = 'force-dynamic';
const STATIC = ['/', '/rent', '/list-your-items', '/how-it-works', '/about', '/trust-and-safety', '/faq', '/contact', '/careers', '/terms', '/privacy'];
export const GET = () => guarded(async () => {
  const [b, s] = await Promise.all([boot(), seoPages()]);
  const cat = new Map(s.categories.map((c) => [c.id, c.lastmod]));
  const urls: SitemapUrl[] = [
    ...STATIC.map((path) => ({ path, lastmod: path === '/' || path === '/rent' ? s.all.lastmod : null })),
    ...b.categories.map((c) => ({ path: `/rent/${c.id}`, lastmod: cat.get(c.id) ?? null })),
    ...s.places.filter((p) => p.count >= s.min).map((p) => ({ path: `/in/${p.id}`, lastmod: p.lastmod })),
    ...s.pairs.filter((p) => p.count >= s.min).map((p) => ({ path: `/rent/${p.category}/${p.place}`, lastmod: p.lastmod })),
    ...s.listings.map((l) => ({ path: `/listing/${l.slug}`, lastmod: l.lastmod, images: l.photo ? [{ loc: `${SITE.origin}${media(l.photo)}`, title: l.title }] : undefined }))
  ];
  return new Response(urlset(SITE.origin, urls.slice(0, 50_000)), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
}, '/sitemap.xml');
