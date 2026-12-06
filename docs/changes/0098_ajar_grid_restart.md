# 0098: Ajar grid restart (REQ-026)

Owner, Dec 6: Ajar needs more pages than any other brand, stays under a trillion.

- `app.seo_item.rank` and `vs_rank`, setting `seo_vs_pool` (default 2,200): item vs item pages exist only for the best-ranked items of a category, so the comparison grid has a ceiling (at most 2,200 x 2,199 / 2 pairs a category). `app.seo_refresh_vs_rank()` recomputes ranks; the importers call it after a load.
- Regions (states and provinces) join the places an item page can name. Outside Canada they stay coming soon and noindex; the live count is zero because a region has no coordinates.
- New page: `/rent-a/<item>/vs/<other>/in/<place>`. Sitemap kind `vsplace` lists only popular pairs of a gated (place, category) pair, in full scope.
- `app.seo_addressable()` counts every page the grammar can answer, by family; the count read returns it as `addressable` and `parts`.

- `/lend/<item>/<angle>[/in/<place>]` (REQ-082, owner approved Dec 6): earnings, how-to-list, rules and safety pages for people who post items, for the best-ranked items of a category (setting `seo_lend_pool`, default 500). Ajar shows both sides openly, so every page links to renting the same item. Sitemap kind `lend` (popular items, gated places only).
- `seo_vs_pool` default 1,200. Together the two pools put a ceiling on the grid: at most 17 categories x 1,200 x 1,199 / 2 pairs, and 17 x 500 items x 4 angles, each in 11,770 places.
- `seo_fact_count` ignores ids, counts and tree position (`wikidata_id`, `sitelinks`, `released`, `group`): they are not something a reader learns.

Rollback: drop the new columns and functions; the pages 404.
