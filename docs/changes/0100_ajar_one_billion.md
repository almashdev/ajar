# 0100: Ajar one billion pages (REQ-027)

Owner, Dec 6: "there's no point in having more than 1 billion pages per business" and "do it strategically".

- Places a page can name: Canada only, 13 provinces, 2,133 cities, 1,475 neighbourhoods with a census population (3,621). Foreign states and provinces (never served) and neighbourhoods with no population are dropped.
- `seo_vs_pool` 150: item vs item, and every item page in a place (rent-a, term, earn), exist only for the 150 best-ranked items of a category. The tail keeps its plain item page. `seo_lend_pool` 200.
- Ceiling by construction: 17 categories x 150 x 149 / 2 pairs x 3,622 places = 0.69B, plus about 0.15B for the item, term, earn and supply grids. Ajar stays above Boook (0.57B).
- No sitemap URL is lost without an answer: the 176 live URLs are plain item and category pages; a page outside the pool or the place list answers 404, and none was in a sitemap.

Rollback: set `seo_vs_pool` 1200 and `seo_lend_pool` 500, restore the old `app.seo_geo_places`, run `select app.seo_refresh_vs_rank()`.
