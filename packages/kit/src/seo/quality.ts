import { DESCRIPTION, TITLE } from './config.ts';
import { mustNotIndex } from './meta.ts';
import { locsOf } from './sitemap.ts';
import { weakAnchor } from './links.ts';

// Page-quality checks: what the SEO CI job runs against the built app (bin/seo-audit.mjs) and what unit tests can run on
// a string of HTML. Every function takes text and returns a list of problems in plain words; nothing here fetches.

export interface Problem { where: string; message: string }

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(tag)?.[1]?.replace(/&amp;/g, '&');
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
export function metaContent(html: string, key: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) { const t = m[0]; if (attr(t, 'name') === key || attr(t, 'property') === key) return decode(attr(t, 'content') ?? ''); }
  return null;
}
export const titleOf = (html: string): string | null => { const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html); return m ? decode(m[1]!.trim()) : null; };
export function canonicalOf(html: string): string | null {
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) if (attr(m[0], 'rel') === 'canonical') return attr(m[0], 'href') ?? null;
  return null;
}
export function robotsMeta(html: string): string {
  return [metaContent(html, 'robots'), metaContent(html, 'googlebot')].filter(Boolean).join(',').toLowerCase();
}
/** The JSON-LD nodes of a page; unparseable blocks come back as `null` in place. */
export function jsonLdNodes(html: string): Array<Record<string, unknown> | null> {
  const out: Array<Record<string, unknown> | null> = [];
  for (const m of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]!) as Record<string, unknown>;
      const g = j['@graph'];
      if (Array.isArray(g)) out.push(...(g as Array<Record<string, unknown>>)); else out.push(j);
    } catch { out.push(null); }
  }
  return out;
}
const typesOf = (n: Record<string, unknown> | null): string[] => (n ? ([] as unknown[]).concat(n['@type'] ?? []).map(String) : []);

export interface PageRules {
  /** Origin the canonical must be on: https://example.test */
  origin: string;
  /** This page must be indexable (true) or must be noindex (false). Default: decided by mustNotIndex(path). */
  indexable?: boolean;
  /** JSON-LD @type values this page must carry (e.g. ['BreadcrumbList']). Organization/WebSite come from `siteTypes`. */
  requireTypes?: readonly string[];
  /** Types every indexable page carries (from the layout). Default: none. */
  siteTypes?: readonly string[];
  extraNoindex?: readonly RegExp[];
  /** Skip the length checks (rare: a generated utility page). */
  skipLengths?: boolean;
}

/** The audit of one rendered page. `path` is the page's path (with the query string it was fetched with). */
export function auditPage(html: string, path: string, rules: PageRules): Problem[] {
  const out: Problem[] = [];
  const bad = (message: string) => out.push({ where: path, message });
  const p = path.split(/[?#]/)[0] || '/';
  const wantIndex = rules.indexable ?? !mustNotIndex(p, rules.extraNoindex);
  const robots = robotsMeta(html);
  const noindex = /\bnoindex\b/.test(robots);

  if (!wantIndex) {
    if (!noindex) bad('this page must be noindex and is not (a leak: it can be indexed)');
    return out;
  }
  if (noindex) bad(`indexable page says ${robots} (a noindex leak: it would drop out of search)`);

  const title = titleOf(html);
  if (!title) bad('no <title>');
  else if (!rules.skipLengths) {
    if (title.length < TITLE.min) bad(`title is ${title.length} characters (min ${TITLE.min}): "${title}"`);
    if (title.length > TITLE.max) bad(`title is ${title.length} characters (max ${TITLE.max}): "${title}"`);
  }
  const desc = metaContent(html, 'description');
  if (!desc) bad('no meta description');
  else if (!rules.skipLengths) {
    if (desc.length < DESCRIPTION.min) bad(`description is ${desc.length} characters (min ${DESCRIPTION.min})`);
    if (desc.length > DESCRIPTION.max) bad(`description is ${desc.length} characters (max ${DESCRIPTION.max})`);
  }
  const canon = canonicalOf(html);
  const origin = rules.origin.replace(/\/$/, '');
  if (!canon) bad('no canonical link');
  else {
    if (!canon.startsWith(origin + '/') && canon !== origin) bad(`canonical is not on the site's own origin: ${canon}`);
    if (/[?#]/.test(canon)) bad(`canonical has a query string or fragment: ${canon}`);
    const cp = canon.replace(origin, '') || '/';
    if (cp !== '/' && cp.endsWith('/')) bad(`canonical has a trailing slash: ${canon}`);
  }
  for (const k of ['og:title', 'og:description', 'og:image', 'og:url']) if (!metaContent(html, k)) bad(`no ${k}`);
  if (!metaContent(html, 'twitter:card')) bad('no twitter:card');
  if (!/<html\b[^>]*\blang="[^"]+"/i.test(html)) bad('the <html> element has no lang');
  if (!/<meta\b[^>]*name="viewport"/i.test(html)) bad('no viewport meta');

  const nodes = jsonLdNodes(html);
  if (!nodes.length) bad('no JSON-LD');
  if (nodes.includes(null)) bad('a JSON-LD block is not valid JSON');
  const types = new Set(nodes.flatMap(typesOf));
  for (const t of [...(rules.siteTypes ?? []), ...(rules.requireTypes ?? [])]) if (!types.has(t)) bad(`JSON-LD has no ${t}`);
  for (const n of nodes) {
    if (!n) continue;
    if (typesOf(n).includes('Product') && !n.offers && !n.review && !n.aggregateRating) bad('a Product node has no offers, review or rating');
    if (typesOf(n).includes('FAQPage') && !(Array.isArray(n.mainEntity) && n.mainEntity.length)) bad('a FAQPage node has no questions');
    if (typesOf(n).includes('Article') && !(n.datePublished && n.author && n.headline)) bad('an Article node lacks headline, author or datePublished');
    if (n.aggregateRating && !(n.aggregateRating as { reviewCount?: number }).reviewCount) bad('an aggregateRating has no reviewCount');
  }

  // headings: one h1, no skipped levels
  const hs = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
  const h1 = hs.filter((n) => n === 1).length;
  if (h1 !== 1) bad(`${h1} <h1> elements (want exactly 1)`);
  for (let i = 1; i < hs.length; i++) if (hs[i]! > hs[i - 1]! + 1) { bad(`heading level skips from h${hs[i - 1]} to h${hs[i]}`); break; }
  // images: alt on every image
  const noAlt = [...html.matchAll(/<img\b[^>]*>/gi)].filter((m) => attr(m[0], 'alt') === undefined).length;
  if (noAlt) bad(`${noAlt} image(s) without alt text`);
  // links: weak anchors
  const weak = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].filter((m) => weakAnchor(m[1]!.replace(/<[^>]+>/g, ''))).length;
  if (weak > 2) bad(`${weak} links with no useful anchor text ("click here", "read more")`);
  return out;
}

/** The internal links of a page: path only, query dropped, own origin only. */
export function internalLinks(html: string, origin: string, from = '/'): string[] {
  const o = new URL(origin);
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)) {
    const h = decode(m[1]!);
    if (/^(mailto:|tel:|javascript:|#)/i.test(h)) continue;
    try { const u = new URL(h, new URL(from, origin)); if (u.origin === o.origin) out.add(u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '/'); } catch { /* skip */ }
  }
  return [...out];
}

/** robots.txt must keep the private trees out, name the sitemap and not block the whole site on production. */
export function auditRobots(txt: string, o: { origin: string; closed?: boolean; mustDisallow?: readonly string[] }): Problem[] {
  const out: Problem[] = []; const bad = (message: string) => out.push({ where: '/robots.txt', message });
  const star = /User-agent:\s*\*\s*\n((?:(?!User-agent).*\n?)*)/i.exec(txt)?.[1] ?? '';
  if (o.closed) { if (!/^Disallow:\s*\/\s*$/m.test(star)) bad('a closed site must disallow everything'); return out; }
  if (/^Disallow:\s*\/\s*$/m.test(star)) bad('production robots.txt disallows the whole site');
  // 0.1.7 (the owner: no crawler is restricted): no group of a named crawler may refuse the site or pace it
  for (const g of txt.split(/\n\s*\n/)) if (/User-agent:\s*(?!\*)\S/i.test(g) && /^(Disallow:\s*\/\s*$|Crawl-delay:)/im.test(g)) bad(`robots.txt restricts a crawler (${/User-agent:\s*(\S+)/i.exec(g)?.[1]})`);
  for (const p of o.mustDisallow ?? ['/admin', '/staff', '/api/', '/internal/']) if (!new RegExp(`^Disallow:\\s*${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'm').test(star)) bad(`robots.txt does not disallow ${p}`);
  if (!new RegExp(`^Sitemap:\\s*${o.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/\\S+`, 'm').test(txt)) bad('robots.txt names no Sitemap on the site\'s origin');
  return out;
}

/** A sitemap lists only canonical, indexable pages on the origin, once each. */
export function auditSitemap(xml: string, o: { origin: string; noindexPaths?: readonly RegExp[] }): Problem[] {
  const out: Problem[] = []; const bad = (message: string) => out.push({ where: '/sitemap.xml', message });
  const locs = locsOf(xml);
  if (!locs.length) bad('the sitemap lists no addresses');
  const origin = o.origin.replace(/\/$/, '');
  const seen = new Set<string>();
  for (const l of locs) {
    if (seen.has(l)) bad(`listed twice: ${l}`);
    seen.add(l);
    if (!l.startsWith(origin)) { bad(`not on the site's origin: ${l}`); continue; }
    const p = l.slice(origin.length) || '/';
    if (/[?#]/.test(p)) bad(`has a query string: ${l}`);
    if (mustNotIndex(p.split(/[?#]/)[0]!, o.noindexPaths)) bad(`lists a page that must not be indexed: ${l}`);
  }
  return out;
}

/** hreflang alternates must point back (reciprocal) and use the same origin. */
export function auditHreflang(pages: ReadonlyMap<string, Record<string, string>>): Problem[] {
  const out: Problem[] = [];
  for (const [url, alts] of pages) for (const [lang, href] of Object.entries(alts)) {
    if (href === url) continue;
    const back = pages.get(href);
    if (!back) { out.push({ where: url, message: `hreflang ${lang} points to ${href}, which was not found` }); continue; }
    if (!Object.values(back).includes(url)) out.push({ where: url, message: `hreflang ${lang} to ${href} is not returned (not reciprocal)` });
  }
  return out;
}

/** Duplicate titles or descriptions across pages: each page needs its own. */
export function auditDuplicates(pages: ReadonlyMap<string, { title: string | null; description: string | null }>): Problem[] {
  const out: Problem[] = [];
  for (const key of ['title', 'description'] as const) {
    const by = new Map<string, string[]>();
    for (const [path, m] of pages) { const v = m[key]?.trim().toLowerCase(); if (v) by.set(v, [...(by.get(v) ?? []), path]); }
    for (const [v, paths] of by) if (paths.length > 1) out.push({ where: paths.slice(0, 3).join(', '), message: `${paths.length} pages share the same ${key}: "${v.slice(0, 60)}"` });
  }
  return out;
}
