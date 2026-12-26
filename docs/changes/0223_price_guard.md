# A typed price is checked before the customer sees it (REQ-112)

Before: a lister could type 5 for 500 on an offer, and Support could do the same on a rental. It went out at once.

Now (0223):
- Staff: a price more than 30 percent below the agreed one needs an Admin. Prices are compared a day, with the highest since an Admin last set it, so several small cuts count as one.
- Staff: a rental booked by phone at a typed price more than 30 percent below the listing needs an Admin. The delivery fee is not part of the check.
- Listers set their own price. When it is that far below their listing for the same days they are asked once, with both prices; the same price sent again goes out. The same on a quote for an open request and on an answer about a shop's item.
- The percent is a setting: Settings, "Largest price cut without a question".

No screen or app build changes: the question stands under the form that was sent.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzz_price_guard.sql`.
