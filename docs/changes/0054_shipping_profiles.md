# 0054_shipping_profiles: delivery by distance and shipping profiles

Migration `db/migrations/0054_shipping_profiles.sql`, DB test `db/tests/99_yp_shipping.sql`. New build YP-40 and the covered row "Delivery priced by distance".

| Part | What changed |
| --- | --- |
| Profiles | `app.ship_profile` per lister (up to 20): flat fee, a weight table, or a carrier's base plus per-kilo rate; days to arrive; provinces it ships to (empty: all of Canada, read from the postal code's first letter); whether the fee covers the return parcel. `ship_profiles`, `ship_profile_save` (save or delete). |
| Listings | `listing.ship_profile_id`, `weight_kg`, `delivery_km`, `delivery_base_cents`, `delivery_km_cents`; `listing_handoff` saves them (delivery needs the pickup point; radius up to `delivery_max_km`). `listing_get` returns `handoff` (the ways and prices), `listing_mine` the settings. |
| Rentals | `rent_request.handoff` (pickup, delivery, shipping), address, postal code, km, fee, its tax, lead days, tracking, shipped at. `rental_create` prices it (`app.handoff_fee`: straight-line km from the pickup point to the postal code's address points; shipping one parcel per unit, refused inside its lead time or outside its provinces). `rental_price_set` now adds the stored fee (taxed by the "both" tax rules) to the total and to the lister's earnings, so offers and re-quotes keep it. `request_view` returns `handoff`; `request_ship` marks it shipped or out for delivery and emails `renter_rental_shipped`. |
| Emails | The request facts (lister's new request, renter's copy) show the delivery or shipping address and fee; `renter_rental_shipped` (new). |
| Pages | `/account/shipping` (My shipping), the Delivery and shipping card on a listing, the choice and fee on the rent form, the Shipping or Delivery card on a rental with Mark as shipped. |
| Settings | `handoff_on` (true), `delivery_max_km` (100). |

Defaults to confirm: no commission on delivery and shipping fees; distances are straight-line; live carrier rate lookups are not connected (the carrier kind is base plus per kilo).
