import { SITE } from '@/lib/site-seo';
import { contentList } from '@/server/site';

// The blog as an RSS feed (row 85), newest first, for readers and for search engines that follow feeds.
export const revalidate = 300;
const x = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export async function GET() {
  const posts = await contentList('post').catch(() => []);
  const items = posts.slice(0, 50).map((p) => `<item><title>${x(p.title)}</title><link>${SITE.origin}${p.path}</link><guid>${SITE.origin}${p.path}</guid>${p.published_at ? `<pubDate>${new Date(p.published_at).toUTCString()}</pubDate>` : ''}<description>${x(p.summary ?? '')}</description></item>`).join('');
  const body = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>The Ajar blog</title><link>${SITE.origin}/blog</link><description>Tips for renting what you need and earning from what you own.</description><language>en-ca</language>${items}</channel></rss>`;
  return new Response(body, { headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
}
