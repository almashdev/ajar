# Ajar SEO pages: families, multipliers, sections, counts

What stands on the site, checked against the code and the live sitemaps on 2027-01-02 (platform REQ-012, REQ-043, REQ-070). The first plan (December 5) held pages back behind a quality gate. That ended with migration 0214: every page that answers is offered to search (platform REQ-134, REQ-155). How the pages are made, loaded and served: `docs/seo/ajar-seo-pages.md`. Searches and gaps: `docs/seo/keywords.md`.

## Multipliers

| Multiplier | Live count | Source |
|---|---|---|
| Items | 27,522 | `app.seo_item`, the rows a visitor may open (taxonomy, Wikidata types, editorial items) |
| Items with all their pages in every place (the pool) | 3,714 | the best 280 of each category (`seo_vs_pool`), which keeps the total under the owner's cap of 5 billion |
| Places | 7,470 | the kit's world places: Canadian cities and neighbourhoods with a census population, and the states and provinces of other countries (coming soon) |
| Countries | 252 | the same |
| Uses: occasions, audiences, seasons | 68,754 item and use pairs that fit | `app.seo_term`, `termApplies` |
| Item against item | 454,044 pairs | two items of one category, both in the pool |
| Lister questions | 4 an item | earnings, how to list, rules, safety |
| Towns of the feed, by category | every town by every category | `allTowns`, `boot().categories` |

Rental length is a table on the page, and brand and model are facts of an item. Neither is a page (owner, December 5).

## Families and counts

Counted from the live sitemap files on 2027-01-02. `scripts/seo/page-counts.mjs` prints them on the server.

| Family | Address | Pages |
|---|---|---|
| Item | `/rent-a/<item>` | 27,522 |
| Item in a place | `/rent-a/<item>/in/<place>` | 27,743,580 |
| Item for a use | `/rent-a/<item>/for/<use>` | 68,754 |
| Item for a use in a place | `.../for/<use>/in/<place>` | 95,235,030 |
| Two items compared | `/rent-a/<item>/vs/<other>` | 454,044 |
| Two items compared in a place | `.../vs/<other>/in/<place>` | 3,391,708,680 |
| Rent or buy | `/rent-vs-buy/<item>` | 19,320 |
| What it earns | `/earn/<item>` | 27,522 |
| What it earns in a place | `/earn/<item>/<place>` | 27,743,580 |
| For the lister | `/lend/<item>/<question>` | 15,656 |
| For the lister in a place | `.../in/<place>` | 110,974,320 |
| Places | `/where/<place>` | 7,722 |
| Catalogue by letter | `/catalogue/<category>/<letter>` | 414 |
| Hubs, towns, shops, listings, answers, guide, blog | `/rent/<category>/<town>`, `/in/<town>`, `/shops/<shop>`, `/answers/<question>` and the rest | 19,169 |
| **Total** | | **3,654,045,313** |

## Sections of each family, against the CarmaCars template

The template is the CarmaCars vehicle page: facts, figures, cost, place, what is in stock, questions, links.

| Template section | Ajar | Where |
|---|---|---|
| The answer first | one sentence with the price of a day and a week, the new price, the break-even and what is listed | `copy.ts` `itemAnswer` |
| Every figure, with its source | price of a day, weekend, week and month; new price; break-even days | `viz.ts` `priceSection` |
| Facts of the thing | uses, options, tip, other names, season | `/rent-a`, `viz.ts` `itemSection` |
| Sibling comparison | side by side with another item of the category | `/rent-a/.../vs/...` |
| Cost to use | rent or buy, and the earnings calculator | `/rent-vs-buy`, `/earn` |
| Place facts | see the next table | `place-cards.ts`, `place-sections.ts` |
| Our stock, never an empty block | live listings, rental shops near, their items, a request form | `StockSection`, `ShopSection`, `WantedForm` |
| Policy questions | questions with this page's own numbers | `itemFaq` |
| The whole offer | every category, cars, shops, buying, listing | `CategoryBar`, `Feed.tsx` |
| Links up, down and across | other uses, comparisons, the lister pages and related items, in the same place | "More from this page" |
| Structured data | breadcrumbs, Organization and WebSite on all; FAQPage, ItemList, LocalBusiness or Product where the page is one | `JsonLd` |

### Place facts

All from the kit's place data, which is a file and not a database read. Each card names its source. A place with no figure shows no card, and a neighbourhood uses the figure of its city and says so.

| Card | Source | Shown on |
|---|---|---|
| Next long weekends | Ontario Employment Standards Act | Ontario, its towns, and items for a trip or a party |
| Noise rules | the city's own by-law page (a link; no hours are stated) | places, and loud items |
| The season: warm months, cold months, snow | Environment and Climate Change Canada | places, and outdoor items |
| Daylight in June and December | worked out from the coordinates (NOAA method) | cameras, camping, sports, boats |
| Heritage months ahead | Canadian Heritage | party gear, costumes, music gear |
| Homes that are apartments | Statistics Canada, 2021 | lister pages of bulky items |
| Who could rent it: people, density, share under 15 | Statistics Canada, 2021 | the other lister pages |
| Population, age, homes, income, languages, weather, daylight by month, observances | the same sources | `/where/<place>` |

A sunset time is shown only where the clock is Ontario's (most of Ontario and Quebec). Elsewhere the page gives the length of the day.

## Rules every page keeps

- Title 20 to 60 characters, with the item, the use and the place in it (`titles.ts`). Description 70 to 160: it says the use, the other item or the letter, so sister pages differ.
- One h1, its own canonical, in one sitemap file, and linked from a page above it.
- A missing fact leaves its sentence out. No invented price, review or rating.
- No figure is read from the database for each visitor: `src/lib/held-read.ts`, `sharedRead`.
- Another company is named only as what was searched, with the not affiliated sentence, and nothing is said about it.

Tests: `src/features/seo/seo.test.ts`, `src/features/seo/words.test.ts`, `src/features/answers/list.test.ts`, `tests/lint/offer-list.test.mjs`, and the SEO audit in `tests/e2e/run.mjs`.

## What waits

- Review pages: real reviews first.
- French: the owner decides.
- Search volumes and positions: Search Console must be connected by the owner.
