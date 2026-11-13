# 0015_r1_follow_ups: R1 follow-ups

Migration `db/migrations/0015_r1_follow_ups.sql`.

- **Allow-lists as tables.** `app.api_allow` and `app.door_allow` replace the lists inside `app.api` and `app.door`. Adding a name is an insert in a migration; `db/tests/02_security.sql` pins both counts and checks every name has its function and the reverse. `app.posture(relations)` ends every later migration (row-level security, no grants on new tables, `pg_temp` last, functions closed to browser roles).
- **Twelve prize games.** The source platform's games (scratch card, blackjack, cups, disc drop, card pack, coin, dice, reels, capsule machine, mystery boxes and its 12 slice wheel) are ported beside Ajar's Pick a door, in the Ajar palette and wording. Prizes get a short word; the `game_kinds` setting holds a weight per game (Admin, Prize game). The draw is unchanged: the database draws, the game only plays the animation.
- **Address autofill** (ported from the source platform's Canadian address database): `app.ca_address`, the search key `app.addr_norm`, `address_search` and `address_pick`. The lister's private pickup address, postal code and point are filled from a suggestion; the public page still shows the area only. Loaded by `scripts/addresses/load.mjs` (docs/runbooks/addresses.md).
- **Search Console sync.** `gsc_begin` and `gsc_finish` for the kit's daily sync, `gsc_connect` for the OAuth callback, a page for Marketing and Admin. Outside production a fake adapter answers with sample figures.
- **Hot-visitor alert.** `app.intent_score` mirrors the kit's weights (settings `signal_weights`, `hot_visitor_score`); one alert to Admin, Support and Marketing when a visitor turns hot, again only after falling back to cold. Visitors show their interest.
- **Site health.** Every tick job reports its outcome (`job_run`); three failures in a row, email or IndexNow waiting too long, or failing email raise one `staff_site_health` email and an Admin alert, and one `staff_site_recovered` email when it clears. Admin, Site health.
- **Per-item search copy.** Each listing gets a title and description written from its own data by a trigger; Marketing and Admin may write their own from Staff, Listings.
- **Owner steps** reseeded for the hosting decision (no Workers, no Vercel); `owner_steps` feeds the deploy annotation (`scripts/owner-steps.mjs`).

New code (no source row): the allow-list tables, the posture helper, the fake Search Console adapter. Everything else is ported as named above.

Tests: `db/tests/60_r1_follow_ups.sql`, `db/tests/02_security.sql`, `src/features/games/rules.test.ts`, `src/features/addresses/oda.test.ts`, `scripts/scripts.test.mjs`, `tests/e2e/run.mjs`. Staff guide: Admin, Prize game (games table); Admin, Site health; Staff, Search Console (Admin and Marketing); Staff, Listings, Search copy (Admin and Marketing); Staff, Visitors (all roles) shows interest.
