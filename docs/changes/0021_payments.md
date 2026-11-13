# 0021_payments: card payments, deposit holds, payouts

Migration `db/migrations/0021_payments.sql`: the kit 0.1.2 payments template as it is, then Ajar's part.

- **Pay.** A renter pays an accepted rental on one page (`/pay/<link>`): the price in full, Ajar's terms and the lister's own, the card in the payment provider's frame. A paid link books the rental at once (a trigger, so the pay page and the webhook end in the same place). Staff can still confirm by hand when the money came another way; such a rental is marked manual and stays out of card payouts.
- **Deposit hold.** Placed on the card on file the morning of pickup (extended authorization when the bank allows, a normal hold otherwise), released after the return by Finance or by itself when the rental closes. A refused hold tells the renter and gives Trust and Safety a to-do. It is never captured to a payout.
- **Lister balance and withdrawals (YP-07).** Pending (paid, not finished), available (closed), withdrawn. Settings: automatic payout, smallest withdrawal, days between withdrawals. One payout per rental through Stripe Connect Express, paid from that rental's own charge, sent once and only when the payout account can be paid.
- **Refunds.** Finance refunds up to a limit; above it an Admin. Never more than was taken.
- **Webhook.** `/api/webhooks/stripe`: signature on the raw body, each event once.

New for Ajar (no source row): the customer-started pay link (the kit's are staff-started; listed in `SHARED_TODO_AJAR.md`), the balance and withdrawal rules. Outside production the kit's fake provider is used; production refuses anything but Stripe with a live key.

Tests: `db/tests/90_payments.sql`, `tests/e2e/run.mjs`. Staff guide: Staff, Money (Finance and Admin act; Support and Trust and Safety read).
