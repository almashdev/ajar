import { urlset, sitemapIndex } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { coreUrls } from '@/server/sitemap-core';
import { seoUrls, seoHubs, counts, FILE, type Kind } from '@/server/seo-sitemap';

// The sitemap: static pages, categories, gated places and listings (server/sitemap-core.ts) plus the catalogue, item,
// place and item-in-place pages that pass their gate (migration 0091). Past 50,000 addresses it becomes an index.
export const dynamic = 'force-dynamic';
const xml = { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' };
export const GET = () => guarded(async () => {
  const [core, n] = await Promise.all([coreUrls(), counts().catch(() => ({ scope: 'core', items: 0, places: 0, pairs: 0, grid: 0, vsplace: 0, lend: 0, addressable: 0 }))]);
  const urls = [...core.urls, ...(await seoHubs(core.categories))];
  if (urls.length + n.items + n.places + n.pairs + n.grid + n.vsplace + n.lend > 50_000) {
    const files = (['items', 'places', 'pairs', 'grid', 'vsplace', 'lend'] as Kind[]).flatMap((k) => Array.from({ length: Math.ceil(n[k] / FILE) }, (_, i) => ({ path: `/sitemap-files/${k}/${i + 1}.xml` })));
    return new Response(sitemapIndex(SITE.origin, [{ path: '/sitemap-files/core/1.xml' }, ...files]), { headers: xml });
  }
  const [items, places, pairs, grid, vs, lend] = await Promise.all((['items', 'places', 'pairs', 'grid', 'vsplace', 'lend'] as Kind[]).map((k) => seoUrls(k)));
  return new Response(urlset(SITE.origin, [...urls, ...items!, ...places!, ...pairs!, ...grid!, ...vs!, ...lend!]), { headers: xml });
}, '/sitemap.xml');
