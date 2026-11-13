# 0020_listing_rental_public: the listing page reads the rental options

Migration `db/migrations/0020_listing_rental_public.sql`. The public listing read carries units, hourly renting, instant book, the lister's terms, reviews and the rating (markup only from the setting's minimum of real reviews). Place pages are given to search engines only for places with coordinates from a named source; two places with one name are told apart in lists.

Tests: `db/tests/60_r1_follow_ups.sql`, `db/tests/80_rentals.sql`, `tests/e2e/run.mjs`. Staff guide: no change.
