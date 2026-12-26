import { urlset } from '@almash/kit/src/seo/sitemap.ts';
import { SITE } from '@/lib/site-seo';
import { guarded } from '@/lib/sitemap-guard';
import { seoUrls, seoHubs, FILE, KINDS, type Kind } from '@/server/seo-sitemap';
import { foundUrls } from '@/server/found';
import { coreUrls } from '@/server/sitemap-core';

// /sitemap-files/<core, found, or one of KINDS>/<n>.xml: one file of the programmatic pages, at most 25,000 addresses.
export const dynamic = 'force-dynamic';
export const GET = (_: Request, { params }: { params: Promise<{ kind: string; file: string }> }) => guarded(async () => {
  const { kind, file } = await params;
  const n = /^([1-9][0-9]{0,3})\.xml$/.exec(file)?.[1];
  if (n === '1' && kind === 'core') { const c = await coreUrls(); return new Response(urlset(SITE.origin, [...c.urls, ...(await seoHubs(c.categories))]), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' } }); }
  if (n === '1' && kind === 'found') return new Response(urlset(SITE.origin, (await foundUrls()).map((path) => ({ path }))), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
  if (!n || !KINDS.includes(kind as Kind)) return new Response('Not found', { status: 404 });
  const urls = await seoUrls(kind as Kind, (Number(n) - 1) * FILE, FILE);
  if (!urls.length && n !== '1') return new Response('Not found', { status: 404 });
  return new Response(urlset(SITE.origin, urls), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
}, '/sitemap-files');
