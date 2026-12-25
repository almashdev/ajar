# 0161: filters on the marketplace feed (REQ-126, REQ-012)

- `app.title_facts(category, tag, title)`: what a name says for certain, as `key:value`: its kind (Drills, Pontoon boats), power, tent size, sleeps, bedrooms, guests, seats, length, captain. English and French. Stored in a new column `facts` on `source_item`, `feed_item` and `listing`. Nothing is guessed: a name that does not say it is in no filter.
- `app.car_facts`: class, make, seats, fuel and body from the car list. `app.main_kind`: the first kind, sent with every card.
- `api_feed` takes `attrs` for everything: `{"kind": "Drills,Saws"}` is either, `{"bedrooms": "2+"}` at least two, `has` is all of photo, price, delivery and instant, `who`, `cond`, `stars`; and `start` with `end`. With days, a member's listing that is not free is left out and the free ones come first. The counts of the other categories do not change with a filter of one category.
- `api_feed` with `facets`: the numbers the filters are made of. The site counts from them (`src/features/feed/filters.ts`).
- Order: a real photo counts as 10 km nearer. Listings, cars and Boook.ca items with a photo take turns by kind, two for every shop item among the first eight, then one for every two.
- The index `source_item_feed` carries the facts, and a shop's items are always read through the shop.

The columns are written again once: about 40 seconds for 100,000 shop items on a small machine, about 17 for the 45,000 of today. Pages show their last good copy in that time.

Undo: a new migration that patches the function back and drops the three columns. No fact of a person is in them.
