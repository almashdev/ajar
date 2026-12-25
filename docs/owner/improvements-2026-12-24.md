# Ajar: what the full test found and what was made better (REQ-031, 2026-12-24)

How it was tested: every page as a visitor, renter, lister and each staff role at 375 and 1440 pixels (404 page views), the pictures looked at by eye; 1,946 database checks, 557 end-to-end checks, browser specs, a load test with 20,000 listings, a database outage test, and three security and money reviews. State: **built** (in the release of Dec 24), **next**, or the step it waits for.

## Faults found and fixed

| Fault | Check that keeps it fixed |
|---|---|
| Two actions let a visitor use Ajar to email any address | `tests/lint` server-action list, `db/tests/02_security.sql` |
| An unconfirmed account kept a password set by somebody else | `db/tests/99_z144_review_fixes.sql`, `99_z146_almash_login.sql` |
| A cart paid by e-Transfer counted as unpaid on a cancellation; wallet credit could be spent twice; an old link booked at an old price | `db/tests/99_z144_review_fixes.sql` |
| Tips on replaced payments were lost | `db/tests/99_z133_tips_etransfer.sql` |
| CarmaCars.ca cars were on one page only | `src/features/cars/pick.test.ts`, the e2e car steps |
| Pages hung while the database was down | e2e outage steps |
| Lists and the map were slow with 20,000 listings | `db/tests` timing checks (0137) |
| The listing editor was wider than a phone; cards touched in five staff pages; the bug button stood on the words of What's new; the filter bar ran off a phone | the overflow check in the browser specs, looked at by eye |
| The trust page said ID checks, photos and claims were still being built | looked at by eye |
| A database check failed every evening after 19:00 Toronto | `db/tests/99_z134_lister_tools.sql` uses the Toronto date |

## Improvements

| Improvement | State |
|---|---|
| Requests nobody answers go to the next nearest match until someone says yes | built (0142) |
| Rental shops of all Canada, and what each one rents from its own website | built (0140), import runs after the deploy |
| Stays, boats, jet skis and chauffeurs from Boook.ca, and Ajar's own posts to it | built (0143) |
| One Almash login for customers | built (0146), switched on in the hub |
| Gift cards | built (0135), sales wait for the owner's switch |
| Bring a friend | built (0136), waits for the owner's switch |
| Copy a listing, add many items, price suggestion, earnings by month, answer badges, extra days in one tap | built (0134) |
| Payouts held on signs of fraud | built (0136) |
| Free account invitations to the imported shops | built, off: waits for the anti-spam check, a mailing address and a sending subdomain |
| Photo order by drag, a calendar on the listing page, members blocking each other, shop items on the map | next |
