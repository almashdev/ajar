# 0124: only real rental businesses are listed (REQ-030, Almash REQ-105)

- The first import that reached the map (Dec 22 23:20Z) brought in 129 entries, most of them Bike Share docks named after street corners: the docks carry no `network` tag, which was the only thing the import checked.
- New `app.source_is_business(tags)`: a shop, a boat, car or ski rental, or another rental with a phone, website or email. Never a bike or scooter share.
- New column `source_business.listed`. Every entry imported before this rule is hidden (not deleted); each place runs again and the ones that pass are listed. A hidden entry is on no page, gets no request and no email.
- More real shops: a bike shop that also rents, and a rental shop whose map entry does not say what it rents ("General rental").
- Backward compatible: a new column with a default; patched functions keep their signatures.
- Test: db/tests/99_zz_sourcing_chase.sql.

## For staff and listers
- The Rental businesses page and the town pages now show real rental shops only.
