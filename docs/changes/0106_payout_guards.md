# 0106 Payout guards from the kit (REQ-088)

Applies @almash/kit 0.16.4 sql/airwallex-payout-guards.sql.tmpl after 0104.

- Airwallex does not claim a payout while its hand To do is open, and closing the payout retires that To do.
- A new bank account clears approvals made on the old one.
- With no Airwallex key, app.payout_awx_no_key hands approved payouts back to the hand To do, so the tick never leaves a payout waiting.
