# 0018_rentals: rentals without a card

Migration `db/migrations/0018_rentals.sql`. The quote (`app.quote`: rental, service fee, tax, total, deposit, commission, what the lister keeps), units per listing and blocked days with a low-units alert (YP-10), closed days for a listing, a lister or the marketplace (YP-09), hourly rentals with opening hours and time slots (YP-08), the lister's counter-offer with an expiry (one open offer per request, it holds the days), instant book for verified repeat renters, the life of a rental after it is confirmed (picked up, returned, closed after the return window), messages from both sides with contact details hidden, commission per category with a per-lister override and a minimum (YP-06), tax rules, reviews of closed rentals with one lister reply (YP-14), pickup and return reminders. Each side's view carries only its own money: the lister never the renter's fee, the renter never the commission.

Ported in shape from the source platform's pricing, split, status flow, offers, placeholders, conflicting dates and instant book migrations; the YP items are new builds.

Default to confirm: tax is HST 13 percent on Ajar's service fee only (`app.tax_rule`); the rental itself is the lister's sale.

Tests: `db/tests/80_rentals.sql`. Staff guide: Staff, Rent requests shows what the renter pays and the lister keeps, and Mark picked up and Mark returned (Admin, Support, Trust and Safety). Commission is set by Finance and Admin; marketplace closed days by Admin; a review is hidden by Trust and Safety and Admin.
