# 0125: rental businesses from Overture Maps (REQ-030, Almash REQ-105)

- OpenStreetMap gave 24 real rental shops for the Greater Toronto Area. Overture Maps (free open data: CDLA Permissive 2.0, Apache 2.0, CC0) lists far more. `scripts/sourcing/overture.mjs` reads the newest monthly release from its public bucket (about 60 MB, 15 seconds, no account and no key). It runs as a server job in its own container (almash `server-job`, slug `ajar`, job `sourcing-overture`), not in the tick: the reading takes about 250 MB and the web container has 512 MB.
- `scripts/sourcing/pick.ts` decides: cars, boats, property, offices and share docks stay out; a place that says what it rents is listed; a doubtful one is stored hidden (`listed = false`).
- One shop is listed once (`app.source_twin`): same name, phone or own website, in one town or within a kilometre. The first entry stays and gains the missing phone or website. A shop that asked to be removed stays removed whatever the source.
- `app.source_home`: a business is filed under the town its address names (a Toronto borough is Toronto), else the nearest town.
- A claimed business is never changed by an import, and an unclaimed shop a new release no longer has is hidden.
- No email: accounts sit on placeholder addresses and claim emails stay held (`sourced_claim_email_on` is off).
- New package: `hyparquet` 1.35.3 (MIT, no dependencies, 318 KB, a dev dependency: the site does not carry it) to read the Parquet files.
- New code: no CarmaCars row covers this.
- Test: db/tests/99_zz_sourcing_chase.sql, scripts/sourcing/pick.test.ts.

## For staff and listers
- The Rental businesses page shows how many entries are hidden. Town pages credit both open data sources.
