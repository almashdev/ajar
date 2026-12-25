# 0175: the marketplace feed answers faster for all of Canada (REQ-122)

- What: `app.api_feed` returns the same cards, order, counts and filters, and reads less to find them. The shops with their distance are read once and not for every question. A listing in the site's own currency is no longer converted. What stands farther than the circle it looks at is left out before the turns are counted. A far page tries circles of 150, 400 and 1,200 km before everything. The counts of the filters are read once.
- Measured on made-up data: 39,081 shop items of about 2,900 shops, 1,500 things of Boook.ca, 80 cars, 250 listings. Best of ten calls in milliseconds, before and after:

| Asked, all of Canada | Before | After |
|---|---|---|
| First page | 105 | 61 |
| Next page | 101 | 63 |
| Page 10 | 108 | 65 |
| With a photo | 112 | 48 |
| A price range | 118 | 36 |
| Newest first | 131 | 86 |
| Lowest price first | 79 | 59 |
| Counts of the filters | 127 | 55 |

- The same after every item was written twice with no vacuum, as a night's import does: first page 115 before, 62 after. No new index is needed.
- Proof that nothing changed: the old and the new function answered 3,000 varied requests (and 600 more with many chains) (place, point, distance, category, source, order, price, page, words, days, filters, a member who blocked others) with the same result.
- Test: `db/tests/99_zzzzzzzzzzzzz_feed_speed.sql`.
- Also: on the search map, pins that would lie on each other share one pin (`src/features/search/pins.ts`). A tap zooms in when that parts them, else it opens the list.
- Undo: a new migration that patches the function back.
