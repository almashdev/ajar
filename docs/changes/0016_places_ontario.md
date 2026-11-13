# 0016_places_ontario: all 444 Ontario municipalities

Migration `db/migrations/0016_places_ontario.sql`. The place set is the kit's (`@almash/kit/places`, kit 0.1.3: the Ontario Ministry of Municipal Affairs and Housing list): 173 single-tier, 241 lower-tier and 30 upper-tier, with the official name, the designation and the upper tier of each lower-tier place. Ajar's `app.place` keeps its own shape (keyed by `id`, referenced by listings and accounts) and takes the kit's columns; the 55 places seeded first keep their ids and coordinates.

Coordinates: the kit ships none and nothing is invented. 99 more places take the GeoNames point of the populated place with the same name (CC BY 4.0, `coord_source = 'geonames'`); 290 have none yet. A place without coordinates is left out of the sitemap and its pages are noindex (migration 0020), and it never appears in distance sorting. Population is empty for every place: Ajar's index gate is coordinates plus the inventory gate (noted in `SHARED_TODO_AJAR.md` against the kit's rule, which also asks for population).

Tests: `db/tests/60_r1_follow_ups.sql`. Staff guide: no change.
