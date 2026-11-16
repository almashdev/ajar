# 0069_promos_rewards_categories: promo codes with rules, reward points, the installable site and new categories

Migration `db/migrations/0069_promos_rewards_categories.sql`, DB test `db/tests/99_yp_promos_tips.sql`. YORENT_PARITY rows 100, 121 and 125 (covered by Promo codes + expiry, My discounts, Rewards (loyalty), Promo codes (rules), PWA manifest + install).

| Part | What changed |
| --- | --- |
| Codes | `app.promo_code` gains kinds `percent` and `flat` beside `fee_percent` (the game prizes, now usable: first rental only), label, on or off, start, `min_days` (duration), `min_units` (bulk), `min_subtotal_cents`, category, `max_uses`, `uses`, `first_rental`, made by. `app.promo_discount` checks every rule with a plain reason. |
| Rental | `rent_request.promo_code`, `discount_cents`: set by `rental_create` (field `promo`), taken off the total in `rental_price_set`; fees, commission and the lister's share are unchanged. `api_promo_check` on the rent form. |
| Ledger | `ledger_rental_parts` adds a negative 5020 part (Ajar pays the discount); `ledger_alloc` now honours signed parts (positive-only parts book as before). |
| Staff | `d_promos`, `d_promo_save` (Admin, Marketing; stop with `action: stop`), `/staff/promos`. |
| Rewards | `app.reward_redeem`, `app.reward_points` (points per dollar of closed rentals), `api_my_discounts` (codes for me, savings, points, redeem into a wallet gift that the ledger books 5020 to 2300). `/account/discounts`. |
| PWA | `src/app/manifest.ts`, `public/sw.js` (network first for pages, an offline page when there is no network, nothing else cached), `/offline`, `InstallApp` in the footer (registers the worker, shows Install the Ajar app). |
| Categories | Equipment hire, Vehicles and trailers, Boats and watercraft (both need Admin approval), Adventure and sports, with filter attributes; Party and events gains guests. |
| Settings | `promo_on` true, `rewards_on` true, `rewards_points_per_dollar` 1, `rewards_redeem_points` 500, `rewards_redeem_cents` 500. |
