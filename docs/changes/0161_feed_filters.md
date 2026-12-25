# 0161: filters on the marketplace feed (REQ-126, REQ-012)

- `app.title_facts(category, tag, title)`: what a name says for certain, as `key:value`: its kind (Drills, Pontoon boats), power, tent size, sleeps, bedrooms, guests, seats, length, captain. English and French. Stored in a new column `facts` on `source_item`, `feed_item` and `listing`. Nothing is guessed: a name that does not say it is in no filter.
- `app.car_facts`: class, make, seats, fuel and body from the car list. `app.main_kind`: the first kind, sent with every card.
- `api_feed` takes `attrs` for everything: `{"kind": "Drills,Saws"}` is either, `{"bedrooms": "2+"}` at least two, `has` is all of photo, price, delivery and instant, `who`, `cond`, `stars`; and `start` with `end`. With days, a member's listing that is not free is left out and the free ones come first. The counts of the other categories do not change with a filter of one category.
- `api_feed` with `facets`: the numbers the filters are made of. The site counts from them (`src/features/feed/filters.ts`).
- Order: a real photo counts as 10 km nearer. Listings, cars and Boook.ca items with a photo take turns by kind, two for every shop item among the first eight, then one for every two.
- The index `source_item_feed` carries the facts, and a shop's items are always read through the shop.

## The catalogue answers what people type (docs/seo/keywords.md)

- `app.seo_alias`: another word for an item (ladder, drill, camera, trailer, jet ski), or for a category (cottage, cabin, chauffeur). `api_seo_item` answers `moved`, and the site sends the visitor there once.
- Motor boats, sailboats, yachts and jet skis stand in Boats and watercraft. The item "Personal watercraft" is called "Jet ski" and keeps its other name.
- An item page with a number at the end and a plain twin of the same name is hidden and goes to the twin. No row is deleted; Admin can show it again.
- `api_seo_pages` counts Boook.ca items for the pages of a town, so a town with three stays or boats can be in search.
- `api_seo_sitemap` lists "rent or buy" and "earn" for the popular items.
- `app.no_accents`: "mais" finds "maïs", in the feed, the shop items and the map. The column `words` is written again with the facts.

The columns are written again once: about 40 seconds for 100,000 shop items on a small machine, about 17 for the 45,000 of today. Pages show their last good copy in that time.

Undo: a new migration that patches the function back and drops the three columns. No fact of a person is in them.
