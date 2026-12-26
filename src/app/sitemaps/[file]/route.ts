import { fileResponse, indexResponse, SITEMAP_HEADERS, sitemapLane } from '@almash/kit/src/seo/page-files.ts';
import { urlset } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { seoParts } from '@/server/seo-sitemap';
import { coreFile, coreFiles } from '@/server/sitemap-core';

// One sitemap file: core.xml, core-2.xml (pages and listings), index-<n>.xml from the second index on, or <family>-<n>.xml, 50,000
// addresses worked out from the number. At most two are made at once, so people reading the site go first.
export const dynamic = 'force-dynamic';
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params, index = /^index-([2-9]|[1-9]\d{1,3})\.xml$/.exec(file);
  return guarded(() => sitemapLane(async () => {
    const core = /^core(-\d+)?\.xml$/.test(file) ? await coreFile(file) : null;
    if (core) return new Response(urlset(SITE.origin, core), { headers: { ...SITEMAP_HEADERS, 'cache-control': 'public, max-age=600' } });
    return index ? indexResponse(SITE.origin, await seoParts(), Number(index[1]), { first: await coreFiles() }) : fileResponse(SITE.origin, await seoParts(), file);
  }), `/sitemaps/${file}`);
}
