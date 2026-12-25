# 0151: cars and listings arrive by themselves (REQ-032)

- **Cars** `cars_feed` reads the CarmaCars.ca list every 5 minutes, never from a cache, into `app.feed_car` (first seen, last changed, gone). Pages read the saved list; a change drops the shared copy, so it shows at once. Before the first save (new server, tests) a page reads the list directly.
- **Never empty** A failed or empty read changes nothing. A read that cannot take every car adds and changes but removes nothing. A list under half its size waits until it was the same for `feed_hold_minutes` (30).
- **Boook.ca** is read every 5 minutes instead of 30. Only what is new or different is written; each row is written once a day so a town added here since is found.
- **Alerts** through the site health job, one per cause, closed when it ends: no good read (`feed_late_cars_minutes` 60, `feed_late_boook_minutes` 120), a list held, a list with items this site cannot read (any car, more than 1 in 100 of Boook.ca). Both lists have a line on Admin, Site health, on the website and in the app.
- **Once** A Boook.ca item with the kind, town and title of a published Ajar listing, or its business and title, is not shown; Ajar's own wins.
- **A member's car** With `CARS_PARTNER_KEY` set, the listing page (website and app) asks the member to agree, keeps the words and the time (`app.car_sent`), and `cars_send` posts the car with their name, email and phone to `/api/channel/v1/cars`, then asks for its state every 15 minutes. Without the key nothing is offered or sent; the link to CarmaCars.ca stays.

Tests: `db/tests/99_zzzzzz_feed_sync.sql`, `src/features/supply/supply.test.ts`, `tests/e2e/run.mjs`, `tests/browser/flow.spec.ts` (the two other sites are `tests/fake-sites.mjs`). Rollback: the old image reads the car list itself and ignores the new table; `boook_feed_on` to false stops the Boook.ca reads.
