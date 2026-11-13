#!/usr/bin/env -S node --experimental-strip-types --no-warnings
// npx almash-seo-audit <base-url>: the SEO check of a running build (CI step `seo`). Fails (exit 1) on a missing or badly
// sized title or description, a missing or wrong canonical, missing JSON-LD, a noindex leak on an indexable page, an
// indexable private page, a broken sitemap or robots.txt, duplicates, orphans and soft 404s.
//
//   SEO_BASE=http://localhost:3000 almash-seo-audit
//   almash-seo-audit https://shop.example.test --site-types=Organization,WebSite --noindex=/sign-in,/staff --limit=200
//   options: --extra=/,/about  --require=BreadcrumbList (on every page but the home page)  --must-disallow=/staff,/api/
import { runAudit } from '../src/seo/audit.ts';

const args = process.argv.slice(2);
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const list = (k) => (opt(k) ?? '').split(',').filter(Boolean);
const base = args.find((a) => !a.startsWith('--')) ?? process.env.SEO_BASE;
if (!base) { console.error('usage: almash-seo-audit <base-url> [--site-types=A,B] [--noindex=/a,/b] [--extra=/a] [--require=Type] [--must-disallow=/a] [--limit=N]'); process.exit(2); }
const require_ = list('require');
const res = await runAudit({
  base: base.replace(/\/$/, ''),
  extraPaths: list('extra'),
  noindexPaths: list('noindex'),
  siteTypes: list('site-types').length ? list('site-types') : ['Organization', 'WebSite'],
  mustDisallow: list('must-disallow').length ? list('must-disallow') : undefined,
  rulesFor: (p) => (p === '/' || !require_.length ? {} : { requireTypes: require_ }),
  limit: opt('limit') ? Number(opt('limit')) : undefined
});
for (const p of res.problems) console.log(`FAIL ${p.where}  ${p.message}`);
console.log(`\n${res.pages} pages checked, ${res.sitemapUrls} sitemap URLs, ${res.problems.length} problems`);
process.exit(res.problems.length ? 1 : 0);
