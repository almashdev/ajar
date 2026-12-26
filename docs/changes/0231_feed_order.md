# The feed keeps one order with Boook.ca (0231, platform REQ-129, 2026-12-26)

Ajar and Boook.ca each sorted their list in a way of their own. Both now call one rule from the kit (`sql/feed-order.sql.tmpl`, kit 0.106.0).

- Nearest first. Each further item of one seller counts as 4 km farther, no price as 10 km farther, a real photo as 10 km nearer. An example photo does not count.
- New on Ajar: inside a step of 25 km the kinds take turns, six of a kind in a step. The many stays of a city no longer stand before every boat and driver around it.
- Ajar has shop items too, which Boook has not: they stand in the same order by distance, price, photo and seller, and the kinds are mixed in between them, those with a real photo first. That part is as it was.
- Days chosen, words asked for and the three other choices (two by price, newest first) work as before.

Guide: none, the list explains itself. What's new: none, staff screens are the same.

Speed: the same as before with 133,000 shop items and 16,000 places in a local database (about 85 ms for the first page).

Test: `db/tests/99_zzzzzzzzzzzzzz_feed_order.sql`, `src/features/feed/feed.test.ts`.
