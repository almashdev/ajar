import { urlset, sitemapIndex } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { coreUrls } from '@/server/sitemap-core';
import { foundUrls } from '@/server/found';
import { seoUrls, seoHubs, counts, FILE, KINDS } from '@/server/seo-sitemap';

// The sitemap: static pages, categories, gated places and listings (server/sitemap-core.ts) plus the catalogue, item,
// place and item-in-place pages that pass their gate (migration 0091). Past ONE_FILE addresses it becomes an index, so
// this address never has to load every list at once. When the counts cannot be read it answers 503 (guarded).
export const dynamic = 'force-dynamic';
const ONE_FILE = 5_000;
const xml = { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' };
export const GET = () => guarded(async () => {
  const [core, n] = await Promise.all([coreUrls(), counts()]);
  const urls = [...core.urls, ...(await seoHubs(core.categories))];
  if (urls.length + KINDS.reduce((sum, k) => sum + n[k], 0) > ONE_FILE) {
    const files = KINDS.flatMap((k) => Array.from({ length: Math.ceil(n[k] / FILE) }, (_, i) => ({ path: `/sitemap-files/${k}/${i + 1}.xml` })));
    return new Response(sitemapIndex(SITE.origin, [{ path: '/sitemap-files/core/1.xml' }, { path: '/sitemap-files/found/1.xml' }, ...files]), { headers: xml });
  }
  const more = await Promise.all(KINDS.map((k) => seoUrls(k)));
  // a weak page people found in search stays in it (REQ-112): listed once
  const all = [...urls, ...more.flat()], have = new Set(all.map((u) => u.path)), kept = (await foundUrls().catch(() => [])).filter((p) => !have.has(p));
  return new Response(urlset(SITE.origin, [...all, ...kept.map((path) => ({ path }))]), { headers: xml });
}, '/sitemap.xml');
