# Ajar programmatic SEO pages

Owner request (Dec 5): a page for every category, every thing to rent, every Canadian neighbourhood, and every state or province elsewhere marked coming soon, with estimates, how renting works, a "list yours" calculator, and multipliers. Recorded in docs/owner/requirements.md. Migration 0091.

## The grid

| Page | Path | Indexed when |
|---|---|---|
| Catalogue and category hubs | `/catalogue`, `/catalogue/<category>` | always (hub), letter and later pages noindex |
| Item | `/rent-a/<item>` | the item has at least `seo_item_min_facts` facts |
| Item in a place | `/rent-a/<item>/in/<place>` | place is open and at least `seo_min_listings` live listings of the category are within `seo_geo_radius_km` |
| Item for an occasion, audience or season | `/rent-a/<item>/for/<term>` | popular item, term fits the category (and the season fits the item), category has live listings |
| Item x term x place (the full grid) | `/rent-a/<item>/for/<term>/in/<place>` | both of the above, near the place |
| Item against item | `/rent-a/<item>/vs/<other>` | both popular, same category, both enough facts (canonical order is alphabetical) |
| Rent or buy | `/rent-vs-buy/<item>` | enough facts and a purchase estimate |
| Earn (owner calculator) | `/earn/<item>[/<place>]` | same as item, in a place same as item in place |
| Places | `/where`, `/where/<country>`, `/where/<country>/<region>`, `/where/<place>` | open and at least `seo_min_listings` live listings in range (hubs: open) |
| Rental shops | `/shops`, `/shops/<slug>` | the list: always while there is a shop, filtered views noindex; a shop: at least `seo_shop_min_facts` facts (items, area, phone, website, position) |
| Browse pages | `/in/<place>`, `/rent/<category>/<place>` | enough live listings, or at least `seo_min_shops` rental shops there (REQ-031): the page then has real content |

Rental length is a price table on the item and rent-or-buy pages, not a page. Brand and model are item names and facts, not a page grid (owner, Dec 5). Audiences exist only where they fit the category (students for books, contractors for tools, and so on, see `app.seo_term`).

A page below its gate still answers 200 for people with `noindex, follow` and no canonical, and is in no sitemap. Cities and neighbourhoods exist only in Canada (migration 0092: a table check and the importer both enforce it); every other country has its country page and its states or provinces only. A place outside the `seo_open_countries` setting (Canada only) is always "coming soon", noindex, never in a sitemap.

## Only things a person can rent (0130)

Every row carries `hidden_reason`; null is shown. `app.seo_hide_reason()` decides and a trigger applies it to each insert, so an import needs no extra step. Shopify types, seed items and books show unless they name a weapon or something that is used up. A Wikidata row shows only when it is a type whose own noun, or its parent's, is on the list of rentable things; anything else is hidden as weapon, single, named, historical, not_rentable or unsure. Hidden rows leave the pages, counts, pools and sitemap, and their addresses redirect once to the category. Staff change one item in Item catalogue (`/staff/item-pages`); a weapon never shows. An item page's place cards come from the kit's place data (`src/features/seo/place-cards.ts`): long weekends (Ontario), the city's by-law page (a link, the kit holds no hours), the climate months and the share of apartments.

## Addressable against indexed

Addressable = items x fitting terms x every city and neighbourhood, plus items x places. The count read (`api seo_sitemap kind count`, field `addressable`) reports it from the live tables. With the full Canadian city and neighbourhood set and the starter catalogue it is already in the millions; with books (Open Library, millions of works) it reaches billions. Indexed pages are bounded by real listings in range, the same way CarmaCars gates its long tail. `seo_scope` is `core` (popular items, gated places and pairs) or `full` (every item with enough facts and the gated grid); change it in Admin settings without a deploy.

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

No scraping: only published dumps, a documented API (Wikidata SPARQL) or files you hold a licence for. Loaded models and books start without uses or tips, so they have too few facts to be indexed until enriched: that is the gate working, not a bug.

Network note: the build sandbox cannot reach these hosts, so the importers are tested on fixtures (`scripts/seo/parse.test.mjs`) and a local database run; the real loads run on the Almash server.

## Coordination

`docs/seo-plan.md` for Ajar is owned by the thread "Build full SEO pages for every Almash brand". This work follows `docs/handoff/SEO_PAGES.md` (gate, scope, sitemap sizes) and does not change it.

## Grid restart (REQ-026, REQ-082, migrations 0098 and 0099)

| Page | Path | Indexed when |
|---|---|---|
| Item against item in a place | `/rent-a/<item>/vs/<other>/in/<place>` | both items popular with facts and in the comparison pool, the place open and indexable with enough live listings in range |
| Supply pages for people who post items | `/lend/<item>/<earnings, how-to-list, rules or safety>[/in/<place>]` | the item is popular with facts and in the supply pool; in a place, same gate as an item in a place |
| Any page in a state or province | `/rent-a/<item>/in/<region>` and the same for the pages above | never (regions are noindex; outside Canada they are coming soon) |

Ceilings: `seo_vs_pool` (300 items a category, ranked by popular, Wikidata sitelinks, facts) bounds the comparison grid and `seo_lend_pool` (300) the supply grid. Together with 7,473 places (Canada to its neighbourhoods with a census population, other countries' states and provinces only) the grid cannot pass about 5 billion (REQ-027, owner cap 5 billion). `scripts/seo/page-counts.mjs` prints the measured count by family with the kit page counter; the same figures are in the count read of the sitemap (`parts`).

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
`page-counts.mjs`. Indexing is still gated by facts and live listings, so a lower floor adds addressable pages only.
