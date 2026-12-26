# Find, filter and sort every staff list, and one search over the desks (REQ-112)

- Every table of the portal with 8 rows or more has a box to find a row, filters for columns such as Status, and the order. The order is kept per person (`app.list_sort`), the filters on the device. Shared part: kit 0.92.0 `list`. Accounting and reports keep their rows as they are.
- `/staff/search` and `app.d_desk_search`: rentals, accounts, leads, claims and listings by number, name, email or the end of a phone number. A desk that a role or a person may not open is not searched. The box in the menu opens a page by its name and searches for anything else.
- Calm pages: 12 long texts are shorter and `almash-density-rules` in the lint keeps it so. What's new waits where an offer, a payment or a pickup check is open. The Guide me card folds to one line on another page.
- The jobs of every N minutes no longer all start in the same minute, and a crash says which part of the site failed.
- Tests: `db/tests/99_zzzzzzzzzzzzzzzzzzzz_desk_search.sql`, `tests/browser/lists.spec.ts`. Undo: drop the three functions and the table; the pages then show the usual order.
