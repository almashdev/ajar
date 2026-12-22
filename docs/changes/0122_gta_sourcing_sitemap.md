# 0122: Toronto-area rental businesses, and a sitemap that answers (REQ-030, Almash REQ-105)

- Owner decision Dec 22: the OpenStreetMap import is on for the Greater Toronto Area only (`sourcing_on` true, new setting `sourcing_gta_only` true). One area an hour, each area again every 7 days. A business past the edge of the GTA is left out. Cars and boats in the GTA are still left to their own sites.
- No email to a business: `sourced_claim_email_on` stays off. An unclaimed account now always signs in with a placeholder address; the business's own address stays on `source_business` until it claims. The outbox suppresses any mail to a placeholder. A business can still sign up by itself with its own email.
- A request to a business that has not joined makes a To do for Support while the chase is off, and the ask page says an answer is not certain.
- Sitemap: `/sitemap.xml` counted the whole grammar twice on every request, which passed the 15 second limit on the full catalogue, so it answered 503. It now reads `kind: files` (44 s to 2.3 s on 288,000 test items) and turns into an index above 5,000 addresses.
- Backward compatible: patched functions keep their signatures; the previous image runs on this schema.
- Test: db/tests/99_zz_sourcing_chase.sql, db/tests/99_seo_catalogue.sql.

## For staff and listers
- Rental businesses in the Toronto area now show on the place pages. A request to one that has not joined Ajar yet comes to Support as a To do.
