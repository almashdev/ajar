import { withEpoch } from './lastmod.ts';
import { canonicalPath } from './config.ts';

// Sitemaps as pure XML builders. A file holds at most 50,000 addresses (and well under 50 MB); the index lists the files.
// `lastmod` only where the date is the page's own content date (Google ignores it otherwise); no priority or changefreq.
// Noindex pages never appear. Alternates carry hreflang (xhtml:link) for language versions; images carry the photo.

export const MAX_URLS = 50_000;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export interface SitemapUrl {
  path: string;
  /** The page's own content date (ISO). */
  lastmod?: string | null;
  images?: Array<{ loc: string; title?: string | null }>;
  alternates?: Record<string, string>;
  noindex?: boolean;
}

export function urlset(origin: string, urls: readonly SitemapUrl[], o: { epochMs?: number } = {}): string {
  const base = origin.replace(/\/$/, '');
  const abs = (p: string) => (/^https?:/.test(p) ? p : base + (p === '/' ? '/' : canonicalPath(p)));
  const seen = new Set<string>();
  const items: string[] = [];
  for (const u of urls) {
    if (u.noindex) continue;
    const loc = abs(u.path);
    if (seen.has(loc)) continue;
    seen.add(loc);
    if (items.length >= MAX_URLS) throw new Error(`a sitemap file holds at most ${MAX_URLS} addresses; split it with chunk()`);
    const last = o.epochMs !== undefined ? withEpoch(u.lastmod ?? null, o.epochMs) : u.lastmod ? new Date(u.lastmod).toISOString() : null;
    items.push(`<url><loc>${esc(loc)}</loc>${last ? `<lastmod>${last}</lastmod>` : ''}`
      + Object.entries(u.alternates ?? {}).map(([l, p]) => `<xhtml:link rel="alternate" hreflang="${esc(l)}" href="${esc(abs(p))}"/>`).join('')
      + (u.images ?? []).slice(0, 1000).map((i) => `<image:image><image:loc>${esc(abs(i.loc))}</image:loc>${i.title ? `<image:title>${esc(i.title)}</image:title>` : ''}</image:image>`).join('')
      + '</url>');
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${items.join('')}</urlset>\n`;
}

export function sitemapIndex(origin: string, files: ReadonlyArray<{ path: string; lastmod?: string | null }>): string {
  const base = origin.replace(/\/$/, '');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${files.map((f) => `<sitemap><loc>${esc(/^https?:/.test(f.path) ? f.path : base + f.path)}</loc>${f.lastmod ? `<lastmod>${new Date(f.lastmod).toISOString()}</lastmod>` : ''}</sitemap>`).join('')}</sitemapindex>\n`;
}

/** Split a long list into files of at most `size` addresses: /sitemap-pages/1.xml, 2.xml... */
export function chunk<T>(list: readonly T[], size = MAX_URLS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** The <loc> values of a sitemap or sitemap index. */
export const locsOf = (xml: string): string[] => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
