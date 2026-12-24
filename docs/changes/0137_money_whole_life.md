# 0137: money over the whole life of a rental

Found by playing every way a rental is paid, changed and cancelled against the real server actions (REQ-031, docs/qa/2026-12-24.md).

- One open card link per rental. A cart closes the single links of its rentals, a single link closes the carts, and a change of status or total closes both (`app.pay_links_close`, trigger `rent_request_links`). Before, a rental could be paid twice, or booked for less than its new total. A payment that crosses a cancellation is given back.
- Wallet credit held by one open link is not offered on another, so the wallet never goes below zero.
- A cancellation counts every payment of the rental: the card, the monthly payments, the extensions, its own share of a cart (not the whole cart) and wallet credit (`app.rental_charges`, `app.cancel_money`). The quote and the cancellation use the same rule. Late, the set percent of the price comes back plus any tip and delivery price.
- Cash at pickup: the lister owes the fees less the promo (`app.cash_fee_cents`); a cash rental is not extended on the card.
- Fees owed come out of rentals and sales first, then tips, so no payout leaves before them.
- A deposit collection, a refund or a text that stopped half way is picked up again and takes nothing twice.
- Company invoices leave out extensions the card paid; the delivery tax counts once on invoices and in the ledger; a cancelled rental leaves the lister's account at what the lister earns.
- The last use of a promo code goes to one rental. A rental whose days have passed cannot be paid.
- Each day is a Toronto day in every function (the database runs in UTC, where 7 p.m. is already tomorrow).
- Contact details in messages, listings and profiles are hidden in every form people write them: spelled out numbers, spaced or bracketed emails, bare links (`app.mask_contact`). Tracking numbers keep their own field (`app.tracking_text`).
- `rental_cancel` also says how much goes to the card and how much to the wallet, for the email.
- Speed with 20,000 listings, 25,000 accounts, 300,000 catalogue items and 50,000 requests: search on the home and rent pages 3.4 s to 0.1 s; the minute sweep of lister steps 5 minutes to under 2 seconds; the staff risk queue 144 s to 2 s (new index `listing_same_text`); the data checks 128 s to 1 s (the 50 newest accounts).
- The map shows the nearest or newest 100 listings for rent. It took any 200 and sorted those, so the nearest could be missing.
- A company's credit limit also counts the rentals its people are booking at that moment; before, three links opened together passed a limit meant for one.
- One tick at a time sweeps the ledger and the lister steps; two at once left a false "could not post" to-do for Finance.
- The risk queue leaves out imported businesses nobody has claimed.

Code: charges and holds on the card on file name the currency of the rental (`cardIn`), their keys follow the try the database counted, quiet hours follow summer time, and calendar links are read only from public addresses (`src/server/public-fetch.ts`).

Tests: `db/tests/99_zz_money_life.sql`, `db/tests/99_zz_volume.sql`. Rollback: none needed; the new columns stay unused by older code.
