import { PRIVATE_PATHS } from './crawlers.ts';

// robots.txt for a site (kit 0.1.7, the owner: no crawler is restricted): one group for every crawler, no crawler named,
// refused or paced; only the private paths (portals, sign-in, the API, internal routes) are kept out; every sitemap is listed.

export interface RobotsInput {
  origin: string;
  /** Sitemap addresses (paths or absolute), at least /sitemap.xml. */
  sitemaps?: string[];
  /** Extra private path prefixes of this business. */
  privatePaths?: readonly string[];
  /** Allow lines for exact pages inside a disallowed tree (crawl-scope allowLines). */
  allow?: readonly string[];
  /** A staging or preview site: disallow everything. */
  closed?: boolean;
}

export function robotsTxt(o: RobotsInput): string {
  const origin = o.origin.replace(/\/$/, '');
  if (o.closed) return 'User-agent: *\nDisallow: /\n';
  const priv = [...new Set([...PRIVATE_PATHS, ...(o.privatePaths ?? [])])];
  const rules = [...(o.allow ?? []).map((p) => `Allow: ${p}`), ...priv.map((p) => `Disallow: ${p}`)];
  const lines: string[] = ['User-agent: *', ...rules, ''];
  const maps = (o.sitemaps?.length ? o.sitemaps : ['/sitemap.xml']).map((s) => (/^https?:/.test(s) ? s : origin + s));
  lines.push(...maps.map((m) => `Sitemap: ${m}`), '');
  return lines.join('\n');
}
