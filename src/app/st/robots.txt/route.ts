import { currentStore } from '@/server/store';

// A store's robots.txt: its pages are open, its private pages closed, its own sitemap.
export const dynamic = 'force-dynamic';
export async function GET() {
  const s = await currentStore();
  const body = s ? `User-agent: *\nAllow: /\nDisallow: /account\nDisallow: /pay/\nDisallow: /sign-in\nDisallow: /api/\n\nSitemap: ${s.origin}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
