# 0170 Only rentals from a shop's website

- REQ: REQ-129, REQ-124, REQ-118
- Why: a check of the live Toronto lists found products that shops only sell (bike hubs, thermal clothing, skate blades) shown as rentals.
- What: website reader 4. "Ready in 24 hours" is not a price a day. In a store that also rents, its own product list decides. A shop named for rentals with a store on its website keeps the store's products out. The setting `sourcing_reader` goes to 4, so every website is read once more and wrong items leave Ajar.
- Test: `scripts/sourcing/items.test.ts`, `db/tests/99_zzzzzzzz_site_photos.sql`.
