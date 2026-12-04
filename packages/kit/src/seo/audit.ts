import { auditDuplicates, auditPage, auditRobots, auditSitemap, canonicalOf, internalLinks, metaContent, titleOf, type PageRules, type Problem } from './quality.ts';
import { locsOf } from './sitemap.ts';
import { clickDepth, orphans, tooDeep } from './links.ts';
import { privateName } from './private-names.ts';

// The SEO audit of a running build (what the CI `seo` step runs: bin/seo-audit.mjs). It reads robots.txt and the
// sitemaps, fetches every sitemap page plus the paths you list, runs auditPage on each, and checks the sitemap, robots,
// duplicates, orphans and click depth. Fetching is injected so unit tests run without a server.

export interface AuditOptions {
  base: string;
  fetcher?: (path: string) => Promise<{ status: number; body: string; headers: Headers | Record<string, string> }>;
  /** Extra paths to fetch beyond the sitemap (the home page, a 404 probe...). */
  extraPaths?: readonly string[];
  /** Paths that must answer with noindex (sign-in, portals). Fetched and checked. */
  noindexPaths?: readonly string[];
  /** Per-path rules: JSON-LD types a page must carry. */
  rulesFor?: (path: string) => Partial<PageRules>;
  siteTypes?: readonly string[];
  mustDisallow?: readonly string[];
  /** Fetch at most this many sitemap pages (a sample for sites with thousands). Default 400. */
  limit?: number;
  maxClickDepth?: number;
  /** The private-name hashes to check pages against (tests pass their own). Default: the owners' names. */
  privateNames?: ReadonlySet<string>;
}
export interface AuditResult { problems: Problem[]; pages: number; sitemapUrls: number }

const header = (h: Headers | Record<string, string>, k: string) => (h instanceof Headers ? h.get(k) : h[k]) ?? null;

export async function runAudit(o: AuditOptions): Promise<AuditResult> {
  const base = o.base.replace(/\/$/, '');
  const get = o.fetcher ?? (async (p: string) => { const r = await fetch(base + p, { redirect: 'manual', signal: AbortSignal.timeout(30_000) }); return { status: r.status, body: await r.text(), headers: r.headers }; });
  const problems: Problem[] = [];
  const robots = await get('/robots.txt');
  if (robots.status !== 200) problems.push({ where: '/robots.txt', message: `answers ${robots.status}` });
  else problems.push(...auditRobots(robots.body, { origin: base, mustDisallow: o.mustDisallow }));

  // sitemaps: the root, then every file it lists
  const paths = new Set<string>(['/', ...(o.extraPaths ?? [])]);
  let sitemapUrls = 0;
  const root = await get('/sitemap.xml');
  if (root.status !== 200) problems.push({ where: '/sitemap.xml', message: `answers ${root.status}` });
  else {
    const files = /<sitemapindex/.test(root.body) ? locsOf(root.body).map((l) => l.replace(base, '')) : ['/sitemap.xml'];
    for (const f of files) {
      const r = f === '/sitemap.xml' ? root : await get(f);
      if (r.status !== 200) { problems.push({ where: f, message: `sitemap file answers ${r.status}` }); continue; }
      problems.push(...auditSitemap(r.body, { origin: base }).map((p) => ({ ...p, where: f })));
      const pn = privateName(r.body, o.privateNames); if (pn) problems.push({ where: f, message: `names an owner: "${pn}"` });
      for (const l of locsOf(r.body)) { sitemapUrls++; if (l.startsWith(base)) paths.add(l.slice(base.length) || '/'); }
    }
  }

  const list = [...paths].slice(0, o.limit ?? 400);
  const meta = new Map<string, { title: string | null; description: string | null }>();
  const links = new Map<string, Set<string>>();
  let fetched = 0;
  for (const p of list) {
    const r = await get(p);
    if (r.status >= 300 && r.status < 400) { problems.push({ where: p, message: `listed page redirects (${r.status}) to ${header(r.headers, 'location')}: list the final address` }); continue; }
    if (r.status !== 200) { problems.push({ where: p, message: `answers ${r.status}` }); continue; }
    fetched++;
    const pn = privateName(r.body, o.privateNames); if (pn) problems.push({ where: p, message: `names an owner: "${pn}"` });
    problems.push(...auditPage(r.body, p, { origin: base, indexable: true, siteTypes: o.siteTypes, ...o.rulesFor?.(p) }));
    meta.set(p, { title: titleOf(r.body), description: metaContent(r.body, 'description') });
    const canon = canonicalOf(r.body);
    if (canon && canon.replace(base, '') !== p && p !== '/') problems.push({ where: p, message: `canonical points elsewhere (${canon}) but the page is in the sitemap` });
    links.set(p, new Set(internalLinks(r.body, base, p)));
  }
  problems.push(...auditDuplicates(meta));

  for (const p of o.noindexPaths ?? []) {
    const r = await get(p);
    if (r.status >= 300 && r.status < 400) continue;   // a redirect to sign-in is fine
    if (r.status === 200) problems.push(...auditPage(r.body, p, { origin: base, indexable: false }));
    const xr = header(r.headers, 'x-robots-tag');
    if (r.status === 200 && !xr?.includes('noindex') && !/noindex/i.test(r.body)) problems.push({ where: p, message: 'private page without noindex' });
  }
  const nf = await get('/this-page-does-not-exist-seo-probe');
  if (nf.status !== 404) problems.push({ where: '/this-page-does-not-exist-seo-probe', message: `a missing page answers ${nf.status}, not 404 (soft 404)` });

  // structure, only when the whole site was fetched
  if (list.length === paths.size) {
    const nodes = [...meta.keys()].map((path) => ({ path, title: meta.get(path)?.title ?? '' }));
    for (const p of orphans(nodes, links)) problems.push({ where: p, message: 'orphan: no other page links to it' });
    for (const p of tooDeep(clickDepth(links), o.maxClickDepth ?? 3)) problems.push({ where: p, message: `more than ${o.maxClickDepth ?? 3} clicks from the home page` });
  }
  return { problems, pages: fetched, sitemapUrls };
}
