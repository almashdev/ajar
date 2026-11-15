# 0033_fees_both_sides: the renter fee and the lister commission, per category and per lister

Migration `db/migrations/0033_fees_both_sides.sql`, DB test `db/tests/97_fees_platform.sql`. Extends YP-06 (new build).

| Part | What changed |
| --- | --- |
| Renter fee | `category.renter_fee_bps` and `account.renter_fee_bps` (a lister's items); `app.renter_fee_bps_for` picks lister, then category, then the `renter_fee_percent` setting; the quote uses it and keeps `renter_fee_bps` on the rental |
| Fees page | `/staff/fees` for every staff role to read; Admin and Finance set either side per category or per lister (by email), empty means the next level; audited (`fees.renter`, `fees.lister`) |
| Lister money | Payout rows carry the rental price and the commission; `/account/payouts/statement.csv`; the booked and finished emails show rental price, Ajar commission and what the lister keeps |
| Copy | Public pages say the default rates are the usual ones and the quote shows the exact amounts |
