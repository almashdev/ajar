# Pages people found stay in search (REQ-112, kit 0.87.1)

- A page with one click, or five showings at average place 20 or better in a Search Console sync, is remembered in `app.seo_earned` (a trigger on `app.gsc_page_totals`). It stays indexable and in the sitemap when its live listings later drop below the gate. A place that is coming soon still stays out.
- `src/server/found.ts` holds the list and checks that a page still stands at its own address before the sitemap names it.
- The earnings page and the rent or buy page of an item now say what the item is used for, its season, a tip and the items beside it. Sentences that were the same on every page are gone.
- Undo: drop the trigger `seo_earned_keep`, `app.api_seo_earned_paths` with its line in `app.api_allow`, and the table, in a new migration.
- Tests: `db/tests/60_r1_follow_ups.sql`.

Guide: none, the public search pages say more; no step of a lister, renter or staff member changed.
