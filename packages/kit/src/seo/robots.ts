import { ANSWER_CRAWLERS, BLOCKED_CRAWLERS, CRAWL_DELAY_S, PRIVATE_PATHS, SLOW_CRAWLERS } from './crawlers.ts';

// robots.txt for a site: search and AI crawlers read every public page; SEO tools and scrapers are named and refused;
// private paths (portals, sign-in, the API, internal routes) are kept out for everyone; every sitemap is listed.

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
  const slow = new Set<string>(SLOW_CRAWLERS);
  const lines: string[] = [];
  const group = (agents: readonly string[], body: readonly string[]) => { lines.push(...agents.map((a) => `User-agent: ${a}`), ...body, ''); };
  group(BLOCKED_CRAWLERS, ['Disallow: /']);
  group(ANSWER_CRAWLERS.filter((b) => !slow.has(b)), rules);
  if (slow.size) group([...slow], [`Crawl-delay: ${CRAWL_DELAY_S}`, ...rules]);
  group(['*'], rules);
  const maps = (o.sitemaps?.length ? o.sitemaps : ['/sitemap.xml']).map((s) => (/^https?:/.test(s) ? s : origin + s));
  lines.push(...maps.map((m) => `Sitemap: ${m}`), '');
  return lines.join('\n');
}
