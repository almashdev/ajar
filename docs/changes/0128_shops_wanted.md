# 0128: Rental shops on every page, a page per shop, and "Tell us what you need"

The site had about 355 imported rental shops and no member listings, yet every page except the place page said "0 listings". A visitor concluded that nothing is here.

- **Shops wherever a renter looks:** home, browse, category, place, item pages and search show shops as cards, from one read (`app.api_shops`, cached for a minute) and one gate (`app.shop_open_item`): hidden, removed, boat and car shops never show. Counts say "N listings and M rental shops".
- **A page per shop** (`/shops/<slug>`) and the list `/shops`. The slug stays when a shop is imported again. No email address is ever shown.
- **"Is this your business?"** makes a note and a To do for Support (`app.shop_note`). Staff check who asks, then make a claim link, take the shop off or close the note. Nothing is sent to the shop by itself.
- **Wanted requests** are quote requests of another kind (`quote_request.kind = 'wanted'`), so members, staff and the phone app keep one list. Guests may ask with an email. A minute job matches listings that went live and emails the person, ten minutes after the listing goes live, at most `wanted_alerts_max` times, with a one-click stop. Listers see "Wanted near you" without names or contact details.
- **Settings:** `seo_min_shops`, `seo_shop_min_facts`, `wanted_radius_km`, `wanted_open_max`, `wanted_alerts_max`.

Tests: `db/tests/99_zzz_shops_wanted.sql`, `src/features/shops/match.test.ts`, `tests/browser/shops.spec.ts`. Rollback: set `seo_min_shops` very high to stop counting shops as supply; the tables may stay.
