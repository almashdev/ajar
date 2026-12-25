# 0151: Blocked members, forbidden listings, shop items on the map

- Request: REQ-031, REQ-030.
- Block: a member blocks another on the page of a rent request, a listing or a shop, on the site and in the app. No requests, offers, orders, longer rentals or messages go between them. The other one is not told: what they try is refused in the words of an item that is not free or a closed request. A no still goes through, without its note. Passing a request on, wanted requests and quotes leave blocked members out. Undo: My privacy. A rental already booked goes on.
- Forbidden: a title that names a weapon, ammunition, explosives, fireworks, drugs, tobacco, a false document or the like (English and French) is refused with the word, and the draft stays. In the description such a word sends the listing to a person. `app.listing_forbidden`; the list stands on Trust and safety and in the terms.
- Map: `map_search` also gives up to 60 rental shops in view that have a fitting item, the nearest first, with the item and how many more.
- Stays: "a night" on every page and email that said "a day"; the editor asks for a price per night.
- Speed: one shop item by its id is read by its key (197 ms before, 11 ms after, with 67,000 items).
- Faults of the import: a long shop name twice made a page address of 81 characters and stopped the batch; accents in a town became dashes; Hamilton Township stood on the coordinates of the city of Hamilton and took its shops. Unclaimed shops filed there wrongly move to Hamilton.
- Test: `db/tests/99_zzzzzz_blocks_map.sql`, `tests/browser/flow.spec.ts`, `tests/browser/shops.spec.ts`, the app steps in `tests/e2e/run.mjs`.
- Undo: a new migration with the earlier function texts; drop the `*_block` triggers to switch blocking off.
