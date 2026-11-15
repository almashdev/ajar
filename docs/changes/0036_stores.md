# 0036_stores: listers' own stores on a subdomain or their own domain, and monthly plans

Migration `db/migrations/0036_stores.sql`, DB test `db/tests/99_stores.sql`. New build; follows the white-label patterns of the platform's other businesses (partner sites, print shop stores).

| Part | What changed |
| --- | --- |
| Store | `app.shop` gains `store_on`, colour, tagline and an own domain with its DNS state; `app.store_for_host`: `<handle>.ajar.rent` for an open store, the own domain only when verified and its plan is live; `/internal/tls-allowed` answers Caddy's on-demand TLS |
| Pages | The proxy serves a store host from `/st` (home, listing, terms, privacy, my rentals, robots, sitemap) plus sign in, create account, the rental page and sign and pay, all in the store's frame; everything else on a store host is 404; nothing names Ajar |
| Rentals on a store | `rent_request.store_id`; rental terms version 3 takes the platform's name as values (Ajar, or "this store's booking site"); the renter's emails and account emails sent on a store go out in the store's name and colour, sent under its name (`notification_outbox.from_name`) |
| Plans | `app.subscription` (one live plan per family), `app.plan_live` with grace days; the first month is a purchase by card, renewals from the card on file by the tick (`plans_due`, `plan_renewed`), a failed renewal is past due for the grace days, cancel ends at the paid month's end; Admin gives a plan by hand |
| Domains | the tick checks `_ajar-verify.<domain>` TXT records every 5 minutes |
| Staff | `/staff/stores` (close a store: Admin, Trust and Safety) |
| Notices | `lister_plan_receipt`, `lister_plan_renewed`, `lister_plan_payment_failed`, `lister_plan_ended`, `lister_store_domain_ready` |
