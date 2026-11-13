# @almash/kit/seo

Search engine basics for every Almash site, including almash itself. Generalised so a business supplies facts and the kit does the rest.

## What is in it

| File | What it does |
|---|---|
| `config.ts` | `SiteSeo` (origin, name, locale, logo, profiles), length limits (title 20 to 60, description 70 to 160), `canonicalPath`, `abs` |
| `meta.ts` | `pageMeta` builds Next.js `Metadata` (canonical without query, hreflang with x-default, Open Graph, Twitter, noindex pages without canonical). `checkMeta` returns plain-word problems. `mustNotIndex` knows the private trees |
| `jsonld.ts` | Builders for Organization, LocalBusiness, WebSite, Product, Service, FAQ, Breadcrumb, Article, Review/AggregateRating; `graph` joins them by `@id`; `jsonLdScript` is safe to put in a script tag |
| `robots.ts` | `robotsTxt`: private trees closed, scraper bots shut out, search and AI crawlers named, sitemaps listed, a `closed` switch for staging |
| `sitemap.ts` | `urlset`, `sitemapIndex`, `chunk` (50,000 URL cap), alternates, images, lastmod, noindex pages left out |
| `og.ts` | `ogSvg`, `ogUrl`, `ogHandler`: a route handler that draws the share image from a title |
| `links.ts` | `relatedLinks`, `hubSpokeGaps`, `orphans`, `clickDepth`, `tooDeep`, `weakAnchor` |
| `quality.ts`, `audit.ts` | The page and site checks CI runs (`auditPage`, `auditRobots`, `auditSitemap`, `auditHreflang`, `auditDuplicates`, `runAudit`) |
| `llms.ts` | `llmsTxt`, `llmsFull` for AI assistants, from the same facts |
| `gsc-google.ts`, `gsc-sync.ts`, `gsc-plan.ts` | Search Console client (OAuth refresh, Search Analytics, URL Inspection, sitemap submit) and the daily sync and rewrite plan |
| `coverage.ts`, `lastmod.ts`, `crawlers.ts`, `copy-lint.ts`, `reviews-ld.ts` | Which pages are covered, honest lastmod dates, the crawler lists, positive copy rules for page text, review markup that only appears with real reviews |

## What a business must wire up

1. A `site-seo.ts` exporting a `SiteSeo` and use `pageMeta(SITE, {...})` in every `generateMetadata`.
2. `app/robots.ts` returning `robotsTxt({ origin, privatePaths, sitemaps })`, and `app/sitemap.xml/route.ts` built with `urlset` / `sitemapIndex` from the business's own page list (only indexable pages, real lastmod from `lastmod.ts`).
3. One `<script type="application/ld+json">` per page from `jsonLdScript(graph([...]))`: Organization and WebSite on every page, plus the page's own type, plus Breadcrumb.
4. An `app/og/route.ts` using `ogHandler`.
5. Private paths (sign-in, portals, `/api`, `/internal`) answer `noindex` and are disallowed in robots.txt.
6. For Search Console: apply `src/sql/gsc.sql.tmpl` as a migration, add a Google OAuth client, and call the daily sync from the business's minute tick (`gsc-sync.ts`). Only an admin connects it.
7. CI: copy `src/ci/seo-check.yml` (job `seo`). It runs `almash-seo-audit` against the production build.

## Per-site SEO checklist

Copy this into the business repo's release checklist.

- [ ] Every indexable page has a unique title of 20 to 60 characters and a description of 70 to 160 (`checkMeta` in a unit test over the page list).
- [ ] Every indexable page has a canonical on its own origin: no query string, no trailing slash, https.
- [ ] Hreflang pairs are reciprocal and include `x-default` (only if the site has more than one language).
- [ ] Exactly one `<h1>` per page, headings do not skip levels, every image has alt text.
- [ ] Organization and WebSite JSON-LD on every page; Breadcrumb on every inner page; Product, Service, FAQ or Article where the page is one. Ratings only when there are real reviews.
- [ ] Open Graph and Twitter tags on every page, with a share image that works (`/og`).
- [ ] `robots.txt` closes sign-in, portals, `/api`, `/internal`, and lists the sitemap. Staging is `closed`.
- [ ] Sitemap lists only indexable, canonical, 200 pages, no private paths, no other origins, under 50,000 URLs per file.
- [ ] Private pages carry `noindex` (meta or `X-Robots-Tag`) and no canonical. No indexable page carries noindex (leak).
- [ ] A missing URL answers 404, not 200 (soft 404). Redirected URLs are not in the sitemap.
- [ ] Every page is linked from at least one other page and is within three clicks of home. Hubs link to their pages and back.
- [ ] No two pages share a title or description. Link text says where the link goes ("Custom mugs", not "click here").
- [ ] Page copy passes `copy-lint` (no filler, no long dashes).
- [ ] Search Console connected, sitemap submitted, URL Inspection shows the key pages indexed.
- [ ] `llms.txt` is served and matches the site.
- [ ] The `seo` CI job is required for merging to main.

## CLI

```
npx almash-seo-audit http://localhost:3000 --site-types=Organization,WebSite --noindex=/sign-in,/staff --require=BreadcrumbList
```

Exit code 1 prints one `FAIL <path>  <reason>` line per problem.
