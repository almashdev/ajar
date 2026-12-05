# 0091: SEO catalogue (programmatic pages)

New work for REQ "Programmatic SEO pages" (asked Dec 5). No CarmaCars row covers a catalogue of things to rent, so the design follows `docs/handoff/SEO_PAGES.md` and the CarmaCars place-page pattern (inventory gate, sitemap scope setting).

- Tables: `app.geo_place` (country, region, city, neighbourhood from GeoNames; Canada and its 13 provinces and territories seeded), `app.seo_item` (a thing to rent: type, model or book, with facts, a purchase estimate and its source and licence), `app.seo_category_model` (the percent of a purchase price a day costs, and a floor), `app.seo_term` (rental length, occasion, audience, season). Six new categories (books and media, games and toys, kitchen, furniture and decor, fashion and costumes, fitness) so any thing can be listed. About 90 starter items in `data/seo/seed-items.tsv`, 60 with uses and a tip.
- Reads on the gateway: `seo_item`, `seo_catalogue`, `seo_geo`, `seo_terms`, `seo_sitemap` (count pinned at 289). All are public data only; the live listing counts and prices are real listings, never invented.
- Settings: `seo_scope` (core or full), `seo_item_min_facts` (5), `seo_geo_radius_km` (25), `seo_open_countries` (["CA"]; every other country is coming soon).
- Index gate: an item page needs `app.seo_fact_count` of at least the setting; a place or an item in a place needs at least `seo_min_listings` live listings in range. Coming soon places are never indexed or listed in a sitemap.
- The datasets load with `scripts/seo/import.mjs` (see docs/seo/ajar-seo-pages.md); the migration holds no scraped data.
