# 0143: stays, boats, jet skis and chauffeurs, in both directions (REQ-031)

- **Categories** Small stays and Chauffeurs, both checked by staff before they go live, like boats.
- **Our feed** `GET /api/public/supply?v=1&cursor=`: published listings of members of the four kinds, up to 500 a page, the town and its position to two decimals, no private data. Limited to 120 reads in 10 minutes a visitor, kept for 5 minutes by the cache.
- **Boook.ca's feed** is read every 30 minutes (`boook_feed`) into `app.feed_item`. Only a complete read hides what it misses; an answer such as 404 changes nothing. Nothing from Boook.ca goes out in our feed again. `boook_feed_on` stops the reading.
- **Shown** on the home page, `/rent`, `/search`, the category pages and `/stays-boats-chauffeurs` (kind, town, price, words), each opening its own page on Boook.ca.
- **Cars** (`app.is_car`): a car, van or pickup a member posts stays a draft and the lister is sent to the owner page of CarmaCars.ca. Staff cannot publish it by mistake either. Motorcycles, campers and trailers stay as they were.

Tests: `db/tests/99_zzzzz_supply.sql`, `src/features/supply/supply.test.ts`, `tests/browser/flow.spec.ts`. Rollback: `boook_feed_on` to false; set the two categories inactive.
