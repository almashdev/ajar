# 0114 Rental businesses, the leads dashboard and the lead chase (REQ-030 here, REQ-105 in almash)

New (no source platform row covers it). Owner decision Dec 18: build all, send nothing yet.

- Region rules: `app.region_route` (boats-watercraft in the GTA to Boook.ca) and `app.region_routed()`. Shown by `src/features/regions/RegionNotice.tsx` on /rent, the category pages, GTA category and place pages and GTA listing pages; the About page names property and boats (Boook.ca) and cars (CarmaCars.ca). Ajar has no property category, so property is copy only. The import and the chase skip routed categories in the GTA, and car rental businesses in the GTA (`app.source_tag.gta_skip`).
- Sourced businesses: `app.source_import(p)` reads an Overpass answer (OpenStreetMap shops that rent, `*_rental` amenities, tool hire; bike-share docks and unnamed places skipped) into `app.source_business` and `app.source_item`, one free unclaimed account each (`lister_type` business, no password; the business email, or a placeholder at sourced.ajar.rent that never gets mail). No photos, no prices (OSM has neither). `app.source_region` is the import queue; the tick job `sourcing` (hourly) imports one due place only while `sourcing_on` is on.
- Claim emails: one `app.source_claim_mail` row per business with an email, status `held`. `app.source_claim_release()` returns nothing while `sourced_claim_email_on` is off; when on, it mints a 30-day claim link and hands `business_claim_invite` (marketing, with a remove link) to the outbox. `/claim/[token]` claims (email confirmed, then a password) or removes the business (items hidden, address suppressed).
- Lead chase: `app.item_ask` holds every ask in a chain. A renter asks a business at `/ask/[item]`; a normal rent request with no answer joins by itself (not store or business-account requests). `app.item_ask_chase()` (tick job `lead_chase`, every minute) passes a chain whose newest ask waited `chase_wait_minutes` (60) to the closest similar item nobody in the chain was asked: priced listings by a real rent request (`app.rental_create`), businesses by an ask. Up to `chase_max_hops` (10) within `chase_radius_km` (50); when nothing is left, one To do for Support.
- Notices: the business always gets a leads page update; email `lister_lead_new` only once claimed. Renter emails `renter_request_passed` and `renter_lead_answered`.
- Dashboard: `/account/leads` (requests for my items with Yes and Not available, and what I asked for, step by step). Staff: `/staff/sourcing` (door entry `sourcing`, area listings, every staff role).

Settings (group sourcing, Admin settings): sourcing_on false, sourced_claim_email_on false, sourcing_radius_km 25, sourcing_every_days 7, chase_wait_minutes 60, chase_max_hops 10, chase_radius_km 50.

Test: `db/tests/99_zz_sourcing_chase.sql` (runs last: the chase reads every new request), `src/integrations/osm/query.test.ts`. Pinned counts: gateway 307, door 179, marker 114.

Not built yet: the Yelp and open data sources (need a key and a licence check), US places (the place table is Ontario only), prices and photos for sourced items (the business adds them after claiming).
