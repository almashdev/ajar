import { fileResponse, indexResponse, SITEMAP_HEADERS, sitemapLane } from '@almash/kit/src/seo/page-files.ts';
import { urlset } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { seoParts } from '@/server/seo-sitemap';
import { coreUrls } from '@/server/sitemap-core';

// One sitemap file: core.xml (pages and listings, read fresh), index-<n>.xml from the second index on, or <family>-<n>.xml, 50,000
// addresses worked out from the number. At most two are made at once, so people reading the site go first.
export const dynamic = 'force-dynamic';
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params, index = /^index-([2-9]|[1-9]\d{1,3})\.xml$/.exec(file);
  return guarded(() => sitemapLane(async () => {
    if (file === 'core.xml') return new Response(urlset(SITE.origin, await coreUrls()), { headers: { ...SITEMAP_HEADERS, 'cache-control': 'public, max-age=600' } });
    return index ? indexResponse(SITE.origin, await seoParts(), Number(index[1]), { first: ['/sitemaps/core.xml'] }) : fileResponse(SITE.origin, await seoParts(), file);
  }), `/sitemaps/${file}`);
}
