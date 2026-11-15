import { api } from '@/lib/db/repo';
import { currentStore } from '@/server/store';

// A store's sitemap: its home, its live items, its terms and privacy, on its own address.
export const dynamic = 'force-dynamic';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export async function GET() {
  const s = await currentStore();
  if (!s) return new Response('Not found', { status: 404 });
  const shop = await api<{ listings: Array<{ slug: string; published_at: string }> } | null>('shop_get', { handle: s.handle }).catch(() => null);
  const urls = [[`${s.origin}`, s.updated_at], ...(shop?.listings ?? []).map((l) => [`${s.origin}/listing/${l.slug}`, l.published_at]), [`${s.origin}/terms`, null], [`${s.origin}/privacy`, null]] as Array<[string, string | null]>;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, m]) => `<url><loc>${esc(u)}</loc>${m ? `<lastmod>${m.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
