import { indexResponse } from '@almash/kit/src/seo/page-files.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { coreFiles } from '@/server/sitemap-core';
import { seoParts } from '@/server/seo-sitemap';

// The first sitemap index: the site's own pages and listings (core), then the grid, the strongest files first. One index names at most
// 50,000 files; the next ones are /sitemaps/index-2.xml and on, each named in robots.txt.
export const dynamic = 'force-dynamic';
export const GET = () => guarded(async () => indexResponse(SITE.origin, await seoParts(), 1, { first: await coreFiles() }), '/sitemap.xml');
