# Ajar SEO pages (programmatic)

Peer-to-peer rental of anything (ajar.rent). Programmatic pages answer "rent a <item> in <place>", "<item> rental near <place> for a weekend" and, on the supply side, "how much can I earn renting out my <item> in <place>". The data is the live inventory: real listings, real prices, real distances.

Read first: `docs/handoff/SEO_STRATEGY.md` in the Almash repo (shared approach, the shared place set in `@almash/kit/places`, the shared generator `@almash/kit/seo-pages`, cross-site linking rules, the totals of every business).

| | |
|---|---|
| Addressable URLs | 5.66 billion |
| Launch sitemap | 20,260 URLs (addressable launch slice; only the pages with 3 or more live listings in range enter the sitemap) |
| Quality rule | Index only with at least 3 live listings matching within the place radius plus at least 8 page-specific facts (real prices, distances, availability); earn pages need 5 or more completed rentals of the item in the region; else noindex. |
| First family ships in | R1 (AJ2 category x place), R2 (AJ1 item x place) |

## 1. Page families

**Dimensions.**

| Dimension | Examples | Size | Source |
|---|---|---|---|
| Item type | ladder, pressure washer, projector, camera lens, tent, kayak, party tent, carpet cleaner, e-bike, DJ controller | 3,000 | Listing taxonomy; synonyms 301 |
| Category | tools, cameras, camping, party, sports, music, baby gear, moving | 40 | Taxonomy |
| Model | brand + model for electronics and tools (for example a camera body) | 20,000 | Listing data and a model catalogue; only models that have been listed |
| Modifier (own page) | daily, weekend, weekly, monthly, with delivery, lowest price | 6 (18,000 pairs) | Only when listings support it |
| Occasion | camping trip, wedding, moving, film shoot, birthday, home renovation | 100 (3,000 valid item pairs) | Valid-pairs table |
| Alternative | other rental platforms and store tool-rental counters | 15 | mig `0522` wording |
| Place | country > ... > neighbourhood, FSA | P | `@almash/kit/places` |

P = places: Canada + US about 120,000 (cities, towns, neighbourhoods, counties and regions, Canadian FSAs and US ZCTAs), Ontario about 5,000, GTA about 800. Planning estimates from SEO_STRATEGY.md section 3; the places build's `counts.json` replaces them.

**Families and counts.** "Addressable" means the URL grammar can answer it (a valid combination of real terms and real places). Combinations that make no sense (for example "rent a kayak for a film shoot with monthly delivery" where no listing allows it) are excluded by a valid-pairs table, not counted.

| ID | Family | URL pattern | Math (place = P) | Canada + US | Ontario | GTA |
|---|---|---|---|---|---|---|
| AJ1 | Item in place | `/rent/<item>/<place>` | 3,000 x P | 360,000,000 | 15,000,000 | 2,400,000 |
| AJ2 | Category in place | `/rent/<category>/<place>` | 40 x P | 4,800,000 | 200,000 | 32,000 |
| AJ3 | Item with modifier | `/rent/<item>/<modifier>/<place>` | 3,000 x 6 x P | 2,160,000,000 | 90,000,000 | 14,400,000 |
| AJ4 | Occasion pages | `/rent/for/<occasion>/<place>, /rent/for/<occasion>/<item>/<place>` | (100 + 3,000 pairs) x P | 372,000,000 | 15,500,000 | 2,480,000 |
| AJ5 | Model in place | `/rent/<item>/<model>/<place>` | 20,000 x P | 2,400,000,000 | 100,000,000 | 16,000,000 |
| AJ6 | Earn (supply side) | `/earn/<item>/<place>` | 3,000 x P | 360,000,000 | 15,000,000 | 2,400,000 |
| AJ7 | Rent vs buy (no place) | `/rent-vs-buy/<item>, /rent-vs-buy/<model>` | 3,000 + 20,000 | 23,000 | 23,000 | 23,000 |
| AJ8 | Alternatives | `/alternatives/<platform>/<place>` | 15 x P | 1,800,000 | 75,000 | 12,000 |
| | **Total addressable** | | | **5,658,623,000** | **235,798,000** | **37,747,000** |

**Honest read.** About 5.7 billion URLs are addressable. A marketplace page with no listings near the place is a soft 404 in Google's eyes, so the indexed set is bounded by inventory: with, say, 2,000 live listings in the GTA, only a few thousand item-x-place pages can pass the gate. The way to grow Ajar's indexed pages is more listings (AJ6 earn pages exist to bring them), not more URLs.

Languages multiply later families once a language reaches 90% string coverage (CarmaCars mig `2004` rule) (Arabic and English, R4); they are not counted above.

**Launch slice (stage 1 sitemap).**

| Slice | What | URLs |
|---|---|---|
| AJ2 x Ontario municipalities | 40 categories x 444 municipalities (only those passing the inventory gate enter the sitemap) | 17,760 |
| AJ1 x GTA municipalities | top 100 item types x 25 municipalities (gated) | 2,500 |
| | **Launch sitemap total** | **20,260** |

## 2. How the pages are served

Read SEO_STRATEGY.md section 4 for the shared machinery; this section is what Ajar sets.

**Generated on demand, never pre-built.** Every family is one dynamic route that reads one SQL function (`public.seo_page(family, term_slug, place_id)` returning one JSON row, the CarmaCars `public.place_hub` pattern of mig `0095`). `generateStaticParams` returns nothing; `next build` makes no database call for these routes (CarmaCars inventory row "Build without database timeouts"). A URL whose term, place or region is unknown or switched off answers 404 before the app renders (CarmaCars `l/edge/scraper-guard.ts` `offMarketPlace`, here in the Node entry middleware).

**Cache layers (the CarmaCars cost guards, translated from the Worker to our Node + Caddy + Cloudflare free stack).**

| Layer | Rule for Ajar | CarmaCars source |
|---|---|---|
| Cloudflare edge | One Cache Rule per programmatic prefix (`/rent/`, `/earn/`, `/rent-vs-buy/`, `/alternatives/`): cache eligible, respect origin. Origin sends `Cache-Control: public, max-age=600, s-maxage=86400, stale-while-revalidate=604800` (1 day at the edge, 7 days stale-while-revalidate). Only plain GET, no query string, no session cookie, 200 without Set-Cookie | `l/edge/page-cache.ts` `PROGRAMMATIC`, `PROGRAMMATIC_TTL_S`, `PROGRAMMATIC_CC` |
| Origin page store | Rendered HTML gzipped on disk (`/data/ajar/page-cache`), key = path + template epoch, 30 days, LRU-capped at 2 GB (about 100,000 pages at 20 KB); a miss renders once and stores in the background; concurrent misses for one path wait on one render | `l/edge/global-store.ts` (R2 store, `edge-pages/v1/`), mig `0670` |
| Stale on error | Any good public answer is kept 7 days under a stale key; a 5xx or a render slower than 4 s serves the stale copy with `x-edge-stale` | `page-cache.ts` `serveEdge`, `staleKeep`, `busyPage` |
| One DB read per page | Heavy facts precomputed: shared `geo.place_facts` (kit) and the business's own `seo_place_stats` (counts, medians, next dates) refreshed by pg_cron; `seo_links` and hub lists from a `public_read_cache` table up to an hour old | mig `0533_public_read_cache`, `0534` |
| Render cap | A semaphore of 2 concurrent programmatic renders per container; a crawler that finds it full gets 503 with `Retry-After: 120`; people wait their turn and are never refused | new (the Worker had per-request CPU limits instead) |
| Crawler pace | Hub spec 10.4: crawlers paced at 60 pages a minute per app in the Node entry (86,400 a day, about 2.6 million a month at most) | hub spec 10.4 |
| CPU guard | From 70% of the container's `cpus` quota averaged over 15 minutes, or 70% of the month's render budget (Program setting `seo_render_budget_month`, cache-miss renders counted), crawlers on programmatic paths get 503 `Retry-After: 86400` before render; the saved copy still serves people | mig `1860_r35g3_seo_loop` (usage degrade), `ch/11-03-crawl-scope.md` (70% guard) |
| Search scope | Program setting `search_scope` Full or Core, read without a deploy by robots.txt, the sitemaps, IndexNow and the Node entry (Core = the launch slice only; deeper paths disallowed and 403 to crawlers) | `l/edge/crawl-scope.ts`, `l/edge/bot-shield.ts`, `ch/11-03-crawl-scope.md` |

**Sitemaps.** `/sitemap.xml` is the index; the kit's `chunk()` caps a file at 50,000 URLs (CarmaCars place files use 25,000 by primary key range, priority files 10,000; keep those sizes). All files at the root (Google reads an index only for files at or below its directory, CarmaCars mig `0124`). Order in the index: `/sitemap-priority-1.xml` first (the launch slice and every page with Search Console clicks in the last 28 days), then fixed pages, then one file set per family and region: `/sitemap-aj-<family>-<region>-<n>.xml`. A sitemap lists only pages that pass the quality gate (section 3), are self-canonical and answer 200; `lastmod` is the page's own content date or the template epoch (`lastmod.ts`). Above 50,000 files, `/sitemap-index-<n>.xml` (CarmaCars mig `0110`). Sitemaps are cached an hour and precomputed into `sitemap_files` (mig `0107`, `0109`). Search Console gets up to 500 sitemaps (kit `gsc-plan.ts`); robots.txt names the index files.

**IndexNow.** One key file per domain from Program settings; changed pages first (`indexnow_queue`, batch 100), then the sweep of gated sitemap URLs (batch 1,000, daily ceiling a setting, default 10,000 for a new domain), back-off 429 by Retry-After else 1 hour doubling to a day, 5xx 10 minutes doubling to 6 hours (CarmaCars mig `0097`, `0124`, `0220`, `1101`, `1103`, `web/src/server/seo-job.ts`). Only gated, in-scope URLs are ever sent.

**Internal linking.**

- Hubs: `/rent` > `/rent/<category>` > `/rent/<category>/<place>` > `/rent/<item>/<place>`; place hubs `/rent/in/<place>` list the gated categories there.
- Every listing page links to its item-in-place and category-in-place pages (the listings feed the hubs and the hubs feed the listings).
- Nearby: 6 nearest gated places with that item; related items rented together (real bookings).
- Supply loop: every AJ1 page links to the AJ6 earn page of the same item and place.

Every page also gets breadcrumbs (BreadcrumbList), the kit `relatedLinks` block (at most 6, same hub first), and no page is deeper than 4 clicks from home (kit `clickDepth`, `tooDeep` in the audit). Links point only at pages that pass the gate (a noindexed page is never linked from an indexed page's body; it can be reached through on-site search).

**Canonical and duplicate rules.**

- A place with fewer listings than the gate: its AJ1 page shows listings from the nearest gated place and is `noindex`; it never canonicals to a different place (that would be a misleading canonical).
- A modifier page whose listings are the same set as AJ1 (for example every listing offers weekly) 301s to AJ1.
- Model pages require at least one listing of that model ever; otherwise 404.

- Synonyms ("Also searched as"): a synonym term's URL answers 301 to its group's URL in one hop, is in no sitemap, and the group page lists the synonyms in a visible line (CarmaCars `f/places/synonyms.ts` `alsoSearched`, mig `2402` section D). A synonym of a synonym is repointed by trigger.
- "near me", "best", "top", "top rated", "affordable", "local", "professional" never get their own URL: they are synonyms of the base page (Google already localises "near me"; separate pages would be duplicates).
- Query strings (sort, filter, page) never change the canonical; robots.txt disallows them on programmatic prefixes.
- Every page is self-canonical only when it passes the gate; a page below the gate carries `noindex, follow` and no canonical (kit `pageMeta`).

## 3. Quality gate

Google indexes pages that carry distinct, useful content. Mass-produced pages that only swap a place or keyword are what Google's scaled content abuse policy targets, and a manual action or a site-wide quality demotion hurts every page on the domain, including the money pages. So the addressable set (section 1) is a URL grammar, not a publishing plan: **a page enters the sitemap, IndexNow and the internal links only when it passes the gate below, and the indexed set grows only as fast as quality and Search Console evidence allow.**

Note on CarmaCars: it ran with its quality gate off (`place_quality_gate`, mig `0095`) and later made every page indexable (mig `1100`), because every one of its place pages had live cars, prices and distances. It still needed the Core search scope to keep crawl CPU in check (`ch/11-03-crawl-scope.md`). Ajar starts on a new domain with little authority, so here the gate is **on** by default and is the only way into the sitemap.

**What makes each page unique (real data, never invented).** Every sentence comes from the database or a value computed for that page; a missing fact drops its sentence, never a filler line (CarmaCars mig `1100` scaled-content rule, `features/seo/depth.ts`).

| Family | Page-specific data that must be on the page |
|---|---|
| AJ1 / AJ2 | Live listings within the radius (count, cheapest daily, median daily, weekly and monthly prices); distance to each listing; next free dates; delivery options and fees; lister response time; reviews of those listings; real photos |
| AJ3 | Listings that support the modifier with their prices (weekend price, monthly price, delivery fee) |
| AJ4 | The items renters booked for that occasion in the region (real bookings), with prices |
| AJ5 | Listings of that exact model, its retail price (for the rent-vs-buy line), specs from the model catalogue |
| AJ6 | Median earnings per month for the item in the region from completed rentals (5 or more), demand signal (searches with no listing nearby), Ajar fee |
| AJ7 | Retail price vs rental price for 1, 3, 7, 30 days with sources |
| AJ8 | Our own fees, protection rules and listing counts; not-affiliated sentence |

All families also carry: the writing kit text (250 to 600 words, banks written for Ajar, chosen per address by hash, CarmaCars `features/kit/engine.ts`), FAQs answered with this page's own numbers (FAQPage JSON-LD only when at least 3 answers carry page data), reviews from customers in this place or region when there are real ones (never invented, never AggregateRating without `seo_rating_min_reviews` own reviews), and photos only when real and licensed for that subject.

**Minimum uniqueness rule (`app.seo_page_score`, computed when the page's facts change, stored with the page row).**

1. Data facts: at least **8** facts specific to this page (a fact shared by every sibling page in the family does not count).
2. Inventory: at least 3 live listings matching the page within 10 km (city) or 25 km (rural), `seo_min_listings` and `seo_radius_km`; earn pages at least 5 completed rentals of the item in the region.
3. Text: kit text at least 250 words; near-duplicate check (MinHash over five-word shingles, 128 hashes) below 0.5 similarity to every sibling page in the same family and place ring; the CI test (`kit.test.ts` port) samples 10,000 addresses and fails above 1% near-duplicates (CarmaCars measured 0).
4. No dead end: at least 3 indexed links out to related pages and a working lead form or booking action.

| Score | Page answers | Sitemap / IndexNow | Linked from indexed pages |
|---|---|---|---|
| Passes 1 to 4 | 200, `index, follow`, self-canonical | Yes | Yes |
| Fails any of 1 to 4 but the place and term exist | 200 for people, `noindex, follow`, no canonical | No | No |
| Region or term switched off, unknown place | 404 before render | No | No |
| Synonym | 301 to the group page | No | No |

Program settings (Admin > Settings > Search, Admin only, audited): `place_quality_gate` (on), `seo_min_facts` (8), `seo_min_listings` (3), `seo_radius_km` (10 / 25), `seo_earn_min_rentals` (5), `search_scope` (Core at launch), one index switch per family, one enable switch per region.

**Rollout (Ontario first, matching CarmaCars' decision in mig `2402`: "Keep it to every neighborhood in Ontario"; other regions stay loaded but switched off).**

| Stage | What is in the sitemap | Go to the next stage when (Search Console, 28-day window) | When it does not hold |
|---|---|---|---|
| 1 | Launch slice: AJ2 Ontario municipalities and AJ1 top 100 x GTA municipalities, gated by inventory | Indexed share of the slice 60% or more (coverage sample), 'Crawled, currently not indexed' under 30%, impressions growing 4 weeks in a row, no manual action | Hold; rewrite striking-distance pages; deepen data; no new URLs |
| 2 | AJ1 every item that passes in Ontario; AJ3; AJ6 earn pages where rentals exist | Same three conditions on the new set | Hold or pull the lowest-scoring half back to noindex |
| 3 | Neighbourhood level, AJ4, AJ5, AJ7, AJ8; then other provinces as listings arrive | Same conditions per region and family; each new region only where the business really serves or ships | Region stays switched off |

**Growth loop (CarmaCars mig `1860`, `2350`, `2640`, kit `gsc-sync.ts`, `gsc-plan.ts`).** Search Console sync every 3 hours (per page, per page+query); "striking distance" = average position 5 to 30 with 100+ impressions, and "shown a lot, clicked little" = CTR under 1.0% with 100+ impressions. Those pages enter the rewrite queue (up to 5 a day, `seo-queue.mjs` / `seo-import.mjs` flow of `docs/seo-batches.md`): the copy is rewritten from the page's facts and the data block is deepened (more local data, a better FAQ), never padded. Pages not indexed after 30 days are re-sent on a growing schedule (50 URL inspections a day). Coverage is counted by bucket (indexed, crawled not indexed, discovered, unknown) for the priority set and the long tail apart (mig `1103`). A family is expanded only by the stage table above; a family whose indexed share stays under 20% for 8 weeks has its lowest-scoring half set to noindex while its data is improved.

## 4. CarmaCars files to copy (read-only repo; paths use the inventory short forms)

| Piece | CarmaCars files and migrations | What to change for Ajar |
|---|---|---|
| Place set (shared) | `web/scripts/places/{build,load}.mjs`, `web/src/features/places/gazetteer.ts`, `/place-data` page, `.github/workflows/places.yml`, mig `0095` (places, place_regions), `0108` | Do not copy per business: use `@almash/kit/places` (SEO_STRATEGY.md section 3). Load the shared release into `geo.*` with `almash-places load`. |
| Terms and synonyms | mig `0095` (`place_terms`), `0098` (term rows), `0115` (coverage, synonyms), `2402` section D (`canonical_slug`, group triggers), `f/places/synonyms.ts` | Rename `place_terms` to `seo_terms`; vertical values become this business's families; seed the term and synonym rows listed in section 1. |
| Page route | `web/src/app/car-rental/[slug]/[place]`, `web/src/app/car-rental/[slug]/page.tsx`, `f/places/{route,HubPage,ServicePage,PlaceLeadForm,data,copy}.tsx?` | One route per family prefix; `HubPage` sections become this business's blocks; lead form posts to this business's `submit_place_lead` kinds. |
| Page read | mig `0095` `public.place_hub`, `2402` (wrapped version with synonyms and market mask) | `public.seo_page(family, term, place)`: one JSON row with facts, score, links; refuses off-region places. |
| Writing kit | `f/kit/{engine,facts,pages,plans,KitText,index}.ts`, `f/kit/lib/*.ts`, `f/kit/kit.test.ts` | Engine as is. Rewrite every bank in `lib/` for this business (no car words); keep the 10,000-address test with the same thresholds. |
| Depth sections | `f/seo/{depth,depth-data,local-data,facts,business,business-data}.ts`, `Depth.tsx`, mig `1100` | Sections become this business's data blocks (section 3 table); `local-data.ts` holds only vetted facts per city. |
| SEO data loads | `web/scripts/{seo-data,seo-import}.mjs`, `wf/seo-data.yml`, mig `0149`, `2001` | Feeds become this business's sources; runs as a server job (hub spec D9: no scheduled GitHub workflows). |
| Copy checks | `f/seo/{copy,copy-lint}.ts`, `scripts/check-seo-copy.mjs`, `web/tests/lint/{seo-audit,linkcheck}.mjs` | Kit `copy-lint.ts` and `audit.ts` first; add this business's banned words and the honesty rules of section 1. |
| Sitemaps | `web/src/app/sitemap*.xml/route.ts`, `app/sitemap-files/{index,priority,places}/[file]/route.ts`, `f/seo/sitemap.ts`, mig `0107`, `0109`, `0110`, `0115`, `0119`, `0124`, `0128` | Use kit `seo/sitemap.ts` (`urlset`, `sitemapIndex`, `chunk`); file families renamed per section 2; gated URLs only. |
| IndexNow | `web/src/server/seo-job.ts`, `f/seo/sweep.test.ts`, mig `0097` (`indexnow_*`), `0124`, `0220`, `1101`, `1103` | As is; daily ceiling default 10,000 for a new domain; sweep reads gated sitemap rows only. |
| Search Console and growth loop | `f/seo/{gsc-sync,gsc-plan,coverage,actions-model}.ts`, `ActionsView.tsx`, `SeoAdmin.tsx`, `GscCard.tsx`, `web/scripts/{gsc,gsc-coverage,seo-queue}.mjs`, mig `0564`, `1103`, `1860`, `2350`, `2640` | Kit already has `gsc-google`, `gsc-sync`, `gsc-plan`, `coverage` (use them); port the SQL of `1860`/`2350`/`2640` and the Admin page. |
| Cache and cost guards | `l/edge/{page-cache,global-store,crawl-scope,bot-shield,scraper-guard}.ts`, `web/custom-worker.ts`, mig `0533`, `0534`, `1860` | Translate to the Node entry middleware + Caddy + one Cloudflare Cache Rule (section 2 table); keep the path regex, TTLs, stale rules and the 70% guard. |
| Reviews on pages | mig `2002_r36s_reviews_everywhere`, `web/src/components/Reviews.tsx`, `f/seo/{reviews-ld.ts,SiteReviews.tsx}` | Kit `reviews-ld.ts`; reviews filtered to this place or region when there are enough. |
| Alternatives and comparisons | mig `0522_seo_alternatives`, `1102_r35m_01_motors_terms`, `2003_r36s_page_families` | Same wording rule: the other company is named only as what was searched, with the not-affiliated sentence, and nothing is said about it; our own figures only. |
| Scope and market switches | mig `2350_r37_seo_market`, `2402_r40_seo_scope`, `2403` | Region switches (Ontario on, every other region off), per-family index switches, `search_scope`. |


Migrations are renumbered into this repo's `db/migrations/` and never edited after they are applied. Every CarmaCars noun (car, vehicle, fleet, delivery reach, and car-specific wording) is renamed; the copy check fails on CarmaCars words in Ajar source.

## 5. Releases and acceptance

| Release | SEO pages work |
|---|---|
| R1 | AJ2 category x place for Ontario (the plan's "pages per category and per city"), inventory gate, place set, sitemaps, IndexNow, cache, Search Console |
| R2 | AJ1 item x place (gated) |
| R4 | AJ3, AJ4, AJ6 earn pages, Arabic versions (the plan's "programmatic pages") |
| R5 | AJ5, AJ7, AJ8, neighbourhood level, other provinces by stage rule |

Acceptance for the first family (live site; each is a test or a command):

- [ ] `/rent/camping/<a GTA municipality>` with 3 or more live camping listings in range answers 200 with the listing count, cheapest and median daily price, distances and next free dates, at least 8 page-specific facts, Breadcrumb + ItemList + FAQPage JSON-LD.
- [ ] Unpublishing listings until 2 remain turns the page `noindex, follow` and removes it from the sitemap within one refresh; publishing a third puts it back (DB test).
- [ ] The second request for the same page shows `cf-cache-status: HIT` and the origin log shows no render; a burst of 300 distinct uncached pages a minute with a crawler user agent keeps the container under its `cpus` cap, gets 503 with Retry-After once the render queue is full, and a person's request in the same minute gets 200.
- [ ] A page below the gate answers 200 with `noindex, follow`, is absent from every sitemap file and the IndexNow queue, and no indexed page links to it (DB test plus linkcheck).
- [ ] A synonym URL answers 301 to its group page in one hop; the group page shows "Also searched as: ..."; a place (or chain, coin, country, role) in a switched-off set answers 404 with no database call in the log.
- [ ] Every sitemap file holds at most 50,000 URLs (place files 25,000); `/sitemap-priority-1.xml` is first in the index; 500 sampled sitemap URLs all answer 200, indexable and self-canonical (linkcheck).
- [ ] `kit.test.ts` over 10,000 sampled addresses: no unfilled slot, word counts in range, Flesch 50 or more, near-duplicates (similarity 0.5 or more) under 1%.
- [ ] A changed page is in the IndexNow queue within one tick; a mocked 429 pauses the queue until Retry-After.
- [ ] Search Console connected, sitemap index submitted, the 3-hourly sync fills the striking-distance list (shown empty with a plain reason until data exists).

Expansions are not new code: each later family is a term set, a route prefix and its data block, switched on by Program settings once its stage condition (section 3) holds.
