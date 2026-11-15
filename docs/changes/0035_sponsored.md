# 0035_sponsored: featured listings and promoted listings paid per click, both marked Sponsored

Migration `db/migrations/0035_sponsored.sql`, DB test `db/tests/98_sponsored.sql`. New builds (YP-29, YP-34); no source row.

| Part | What changed |
| --- | --- |
| Purchases | `app.purchase`: anything a lister pays Ajar for (`AJP-` numbers), paid by a kit pay link on the same pay page and webhook as rentals (`app.purchase_paid` on `payment_request`), or from the ad balance; `app.purchase_settle` applies it once |
| Ad balance | `app.ad_ledger` (top-ups, featured, clicks, credit); never below zero (trigger); never changed after the fact |
| Featured (YP-29) | `app.feature_package` (defaults to confirm: category 7 days $9.99, 30 days $29.99; home and category 7 days $19.99, 30 days $59.99); `app.listing_feature`; featured listings come first in the default order of category and search pages until their end, with no job; home page rail; Admin and Marketing feature for free (audited) |
| Promoted (YP-34) | `app.promo_campaign` (bid per click, daily cap, optional budget), `app.promo_day` (impressions, charged and free clicks, bot hits, spend), `app.promo_click` (90 days); slots above results on search, category and area pages; a click is charged once per visitor within the window, never for a bot or the lister's own click, cut to the cap, the budget and the balance; out of money stops it and tells the lister once; a top-up starts it again |
| Settings | `sponsored_on`, `promo_min_cpc_cents` (25), `promo_max_cpc_cents` (500), `promo_min_daily_cents` (200), `promo_slots` (2), `promo_click_window_minutes` (30), `ad_topup_min_cents` (1000), `featured_max_per_category` |
| Staff | `/staff/sponsored`: featured now, promoted listings with bot hits, revenue, balances; stop (Admin, Trust and Safety), credit (Admin, Finance), packages (Admin) |
| Notices | `lister_ad_topup_receipt`, `lister_featured_receipt`, `lister_feature_ended`, `lister_promo_stopped` (email and Updates; none urgent) |
