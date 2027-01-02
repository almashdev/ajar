# Ajar programmatic SEO pages

Owner request (Dec 5): a page for every category, every thing to rent, every Canadian neighbourhood, and every state or province elsewhere marked coming soon, with estimates, how renting works, a "list yours" calculator, and multipliers. Recorded in docs/owner/requirements.md. Migration 0091.

## The grid

Every page that answers at its own address asks to be listed and is in one sitemap file (0214, almash REQ-134; the owner, Dec 26: offer every single page). Nothing is held back for having few facts, no listing nearby or being outside Canada: the page says what is not there yet, and a place outside `seo_open_countries` says it is coming soon.

| Page | Path | Which exist |
|---|---|---|
| Catalogue, category hubs and letters | `/catalogue`, `/catalogue/<category>[/<letter>]` | every category, every letter an item starts with; later pages (`?page=`) are navigation, noindex |
| Item | `/rent-a/<item>` | every item a visitor can open |
| Item for an occasion, audience or season | `/rent-a/<item>/for/<term>` | the term fits the category, and a season the item (`termApplies`); any other goes to the item for good |
| Item against item | `/rent-a/<item>/vs/<other>` | both in the comparison pool of the same category, in alphabetical order; the other order redirects |
| Rent or buy | `/rent-vs-buy/<item>` | the item has a purchase estimate |
| Earn, and the four pages for people who post items | `/earn/<item>`, `/lend/<item>/<earnings, how-to-list, rules or safety>` | the category has an estimate model; `/lend` for the supply pool |
| All of these in a place | `.../in/<place>`, `/earn/<item>/<place>` | the items of the comparison pool, in every place |
| Places | `/where`, `/where/<country>`, `/where/<place>` | every country, every state and province, Canadian cities and neighbourhoods with a census population |
| Rental shops | `/shops`, `/shops/towns`, `/shops/<slug>` | every shop; filtered views noindex |
| Browse pages | `/in/<town>`, `/rent/<category>/<town>` | every town and every category in it |

Rental length is a price table on the item and rent-or-buy pages, not a page. Brand and model are item names and facts, not a page grid (owner, Dec 5). Audiences exist only where they fit the category (students for books, contractors for tools, and so on, see `app.seo_term`).

Out of the sitemaps, each with one permanent redirect: another word for an item, an item listed twice (`app.seo_join_twins`, after every import), a town listed twice, a place that is not served. Also out: sign-in and portal pages, search results and filtered views.

**How the files work.** `/sitemap.xml` names every file; more than 50,000 files make `/sitemaps/index-2.xml` and so on, and robots.txt names each. A file is worked out from its number: `src/features/seo/every-page.ts` says how many pages a family has and what its n-th address is, from one short read (`app.api_seo_lists`) kept in memory. The strongest families, items and places come first. Two files are made at a time; a third waits its turn or answers 503 with Retry-After. The kit's `sitemap-check.mjs` draws addresses at random from every kind of file and checks each answers 200, asks to be listed and names itself: `node node_modules/@almash/kit/bin/sitemap-check.mjs https://ajar.rent`.

**Titles.** `src/features/seo/titles.ts`: 20 to 60 characters with the item and the place in each; long names are said shorter until they fit.

## Only things a person can rent (0130)

Every row carries `hidden_reason`; null is shown. `app.seo_hide_reason()` decides and a trigger applies it to each insert, so an import needs no extra step. Shopify types, seed items and books show unless they name a weapon or something that is used up. A Wikidata row shows only when it is a type whose own noun, or its parent's, is on the list of rentable things; anything else is hidden as weapon, single, named, historical, not_rentable or unsure. Hidden rows leave the pages, counts, pools and sitemap, and their addresses redirect once to the category. Staff change one item in Item catalogue (`/staff/item-pages`); a weapon never shows. An item page's place cards come from the kit's place data (`src/features/seo/place-cards.ts`): long weekends (Ontario), the city's by-law page (a link, the kit holds no hours), the climate months and the share of apartments, the daylight in June and December, the heritage months ahead (party, costume and music gear) and, for a lister, who lives there. Which family shows which card: docs/handoff/SEO_PAGES.md.

## How many pages

`scripts/seo/page-counts.mjs` prints the count by family; all of them are offered. The owner's cap is 5 billion (REQ-027), held by `seo_vs_pool` (280 items a category). With the everyday items alone (3,423) it is 2.3 billion.

## Estimates

Rent per day = category percent of the item's typical new price, with a floor and a rounding (`src/features/seo/estimate.ts`, parameters in `app.seo_category_model`). The new price is an editorial estimate in `app.seo_item.buy_cents` for the starter items (labelled on the page with its basis) or from a licensed source when imported. Every estimate says it is an estimate. Real prices (live listings in range) are always shown beside it and never mixed in.

## Loading the datasets (on the server, never in CI)

All commands: `DATABASE_URL=<server database> node --experimental-strip-types --no-warnings scripts/seo/import.mjs <command>`. They are safe to run again.

| Data | Source and licence | Command |
|---|---|---|
| Places: countries, every state or province, and Canadian cities and neighbourhoods | The shared kit world-places data (`packages/kit/data/world-places`, kit 0.4.6 or later; GeoNames CC BY 4.0, Canadian neighbourhoods also OpenStreetMap contributors, ODbL). Credit GeoNames on pages that show places. | `world --dir packages/kit/data/world-places` (24 seconds for the whole world; cities and neighbourhoods load for Canada only) |
| Books | Open Library data dumps (works, authors, ratings) from https://openlibrary.org/developers/dumps; check the licence line on that page before the first run (the importer records "CC0, Open Library data dumps") | `openlibrary --works ... --authors ... --ratings ... --min-ratings 5 --limit 200000` |
| Models | Wikidata (CC0): give a class id, for example the class of cameras, and a category | `wikidata --class Q<id> --category <category> --limit 2000` |
| Everyday things (about 3,500 rentable types) | Shopify Product Taxonomy, MIT licence (github.com/Shopify/product-taxonomy). The filtered file is in the repo; rebuild it with `scripts/seo/build-shopify.mjs --in taxonomy.json` after a taxonomy update. Credit and licence show on each item page. | `shopify` (about 5 seconds) |
| Anything licensed | A TSV in the layout of `data/seo/seed-items.tsv` (a maker's catalogue you have rights to) | `csv --file items.tsv --source "<who>" --license "<licence>"` |

No scraping: only published dumps, a documented API (Wikidata SPARQL) or files you hold a licence for. Loaded models and books start without uses or tips: their pages show what is known.

Network note: the build sandbox cannot reach these hosts, so the importers are tested on fixtures (`scripts/seo/parse.test.mjs`) and a local database run; the real loads run on the Almash server.

## Coordination

`docs/seo-plan.md` for Ajar is owned by the thread "Build full SEO pages for every Almash brand". The gate and the scope in `docs/handoff/SEO_PAGES.md` ended with 0214.

## Grid restart (REQ-026, REQ-082, migrations 0098 and 0099)

Ceilings: `seo_vs_pool` (280 items a category, ranked by popular, Wikidata sitelinks, facts) bounds the comparison grid and `seo_lend_pool` (300) the supply grid. Together with 7,473 places (Canada to its neighbourhoods with a census population, other countries' states and provinces only) the grid cannot pass about 5 billion (REQ-027, owner cap 5 billion). `scripts/seo/page-counts.mjs` prints the measured count by family with the kit page counter.

Loads on the server: `shopify` (3,542 everyday types, MIT), `wikidata-types --roots data/seo/wikidata-roots.tsv` (notable subclasses of about 110 root classes, with their other English names as facts), then `rank` (recomputes the pools; the loaders also do it).

## Place data cards (REQ-026, Dec 6)
Place pages (/where/<place>) show cited cards from the kit place-data layer (kit-v0.12.3): daylight and nearby are computed
from the place's coordinates; people, age, dwellings, tenure, built, income, languages, commute and climate appear only when
their dataset file exists (data/place-data/<id>.json, ingested on the server) and hide until then. Ajar's own card
"What is listed near X" comes from live listings. Every card carries its source, listed under the board. Code:
src/features/seo/place-sections.ts, one test in src/features/seo/seo.test.ts.

## Reaching the page target (Dec 6)
First server count was 226B addressable (items 135k, 17.6M comparison pairs, 12,234 places). The comparison pool of a category
fills only when the category has about 2,200 ranked types, so the levers are more Wikidata root classes
(data/seo/wikidata-roots.tsv, now 169 lines, baby-kids widened) and a lower sitelink floor. Rerun on the server:
`import.mjs wikidata-types --roots data/seo/wikidata-roots.tsv --min-sitelinks 1`, then `import.mjs rank` and
`page-counts.mjs`.
