# 0067_ical_map_listers: calendar sync by iCal, listers on the map, the map counter and guide pages

Migration `db/migrations/0067_ical_map_listers.sql`, DB test `db/tests/99_yp_ical.sql`, unit test `src/lib/ical.test.ts`. YORENT_PARITY rows 66, 68, 78 and 85 (covered by Calendar sync (iCal), Google Maps daily caps, Guides on the public site).

| Part | What changed |
| --- | --- |
| Feed | `app.listing_ical` (hash of a secret token per listing). `/cal/<token>.ics` (`src/app/cal/[token]/route.ts`, rate limited, noindex, closed in robots) serves rentals with their turnaround days and the lister's own blocks; no names or contact details. A new link ends the old one. |
| Import | `app.ical_import` (https only, no IP literals or local names, up to `ical_imports_max`), `listing_block.import_id`/`uid`. Tick job `ical` (every 5 minutes, 21 jobs) reads due feeds (10 s, 1 MB), `src/lib/ical.ts` parses them, `api_ical_result` replaces that feed's blocks (today to two years out). Third failure in a row emails `lister_ical_failed`. Imported blocks are never exported. |
| Map | `api_map_search` returns `listers` (shop, item count, area); the map shows item or lister pins and a list of listers. `site_health` returns today's map loads and the cap for Admin's Site health page. |
| Guides | `/guide/[slug]`: each member guide topic on its own indexable page with breadcrumbs and next/previous, linked from `/guide` and in the sitemap; `/blog/rss.xml`. |
| Settings | `ical_on` true, `ical_import_minutes` 60, `ical_imports_max` 5, `ical_fail_notice` 3. |
