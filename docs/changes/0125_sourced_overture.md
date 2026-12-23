# 0125: rental businesses from Overture Maps (REQ-030, Almash REQ-105)

- OpenStreetMap gave 24 real rental shops for the Greater Toronto Area. Overture Maps (free open data: CDLA Permissive 2.0, Apache 2.0, CC0) lists far more. The tick job `sourcing_overture` reads each new monthly release from its public bucket: about 60 MB, 15 seconds, no account and no key.
- `src/integrations/overture/pick.ts` decides: cars, boats, property, offices and share docks stay out; a place that says what it rents is listed; a doubtful one is stored hidden (`listed = false`).
- One shop is listed once (`app.source_twin`): same name, phone or own website, in one town or within a kilometre. The first entry stays and gains the missing phone or website. A shop that asked to be removed stays removed whatever the source.
- `app.source_home`: a business is filed under the town its address names (a Toronto borough is Toronto), else the nearest town.
- No email: accounts sit on placeholder addresses and claim emails stay held (`sourced_claim_email_on` is off).
- New table `app.source_feed` (last release, next look). Failed reads try again in six hours; a new release is looked for each week.
- New package: `hyparquet` 1.35.3 (MIT, no dependencies, 318 KB, server only, loaded on demand) to read the Parquet files.
- New code: no CarmaCars row covers this.
- Test: db/tests/99_zz_sourcing_chase.sql, src/integrations/overture/pick.test.ts.

## For staff and listers
- The Rental businesses page shows how many entries are hidden and the last Overture Maps read. Town pages credit both open data sources.
