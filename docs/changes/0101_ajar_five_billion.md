# 0101: Ajar five billion pages (REQ-027)

Owner, Dec 6 08:14: "I think 1 billion pages is too little. Let's keep it at 5 billion pages." and "Just merge data ... mega thorough, mega long pages."

- Places: 13 provinces, 2,133 cities, 1,475 neighbourhoods with a census population, and every other country's states and provinces (coming soon, never indexed): 7,473.
- `seo_vs_pool` and `seo_lend_pool` 300 an item category.
- Ceiling by construction: 17 x 300 x 299 / 2 x 7,473 = 4.8B plus about 0.2B. Measured locally with only the Shopify catalogue loaded: 2.5B; measure on the server with `scripts/seo/page-counts.mjs`.
- Lever if the server count is above 5B: lower the two pools; below Boook: raise them.

Rollback: set both pools to 150, restore the 0100 `app.seo_geo_places`, `select app.seo_refresh_vs_rank()`.
