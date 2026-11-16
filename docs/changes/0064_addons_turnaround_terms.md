# 0064_addons_turnaround_terms: add-ons, monthly prices, turnaround days and the lister's own terms

Migration `db/migrations/0064_addons_turnaround_terms.sql`, DB test `db/tests/99_yp_addons.sql`. YORENT_PARITY rows 18, 20, 24 and 44 (covered by Add-ons, Pricing: rate cards, Turnaround and cleaning blocks, In-house e-signature everywhere, YP-08). Written here: Ajar had no add-ons table yet; the rules follow the reference add-ons catalogue.

| Part | What changed |
| --- | --- |
| Ladder | `listing.price_month_cents`; `app.period_cents` prices whole months (30 days), then weeks, then days, a remainder never above the next period up. `app.quote` uses it. |
| Add-ons | `app.listing_addon` (name, note, price per rental, hour, day, week, month, most per rental, included, shown). `app.addons_price` prices a choice; hour-only add-ons need an hourly rental. `api_listing_addons`, `api_listing_addon_save` (owner only, up to `addons_max`). |
| Rental | `rent_request.addons` and `addons_cents`; `rental_create` stores them and `rental_price_set` folds them into the rental price on every re-quote, so the renter fee, tax and commission apply. The payment posts to the ledger with the rental (no new kind). `api_quote` returns `rental_cents`, `addons` and `addons_cents`; `api_request_view` shows the lines to both sides; request emails list them. |
| Turnaround | `listing.turnaround_days` (0 by default, at most `turnaround_max_days`): `units_free` counts a day rental as taken through its return plus those days, and a new rental needs them free after it. Set in renting options. |
| Terms | `account.rental_terms`, set on My store (`api_lister_terms`), shown on every listing as `store_terms` and signed in the agreement before the listing's own terms (`rental_terms_fields`). |
| Settings | `addons_on` true, `addons_max` 12, `turnaround_max_days` 7. |
