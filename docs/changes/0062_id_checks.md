# 0062_id_checks: ID checks at checkout and the 90-day removal

Migration `db/migrations/0062_id_checks.sql`, DB test `db/tests/99_yp_ids.sql`. YORENT_PARITY rows 16 and 38 (covered by ID upload and read, licence and selfie requirements, unverified requests and the data retention purge). Written here: Ajar had no ID upload yet, so there was nothing to port beyond the rules.

| Part | What changed |
| --- | --- |
| Checks | `app.id_check` (kind, expiry, ID photo and selfie keys under `id/`, draft, pending, approved or rejected, reviewer, valid until, purge after, purged at). One open check per member. |
| Upload | `/api/upload?kind=id&side=front|selfie`: bytes checked, key built by the server under the member's own folder; `/media` never serves `id/`. A replaced image is deleted at once. `/account/id` with `IdPhoto`. |
| Gate | `api_pay_begin` and `api_cart_begin` refuse a renter without an approved, unexpired ID (a pending one is told it waits); `api_rental_money` returns the state to the renter only, and the pay choice links to My ID. |
| Review | `/staff/id-checks` (Admin, Trust and Safety act; Support reads): approve or turn down with a reason (emails `id_check_approved`, `id_check_rejected`). Approved IDs are good for 730 days or until the ID expires. |
| View | `d_id_view` makes a link valid one minute (`app.id_view`, hash only) and logs `id.view` in the audit log; `/staff/id/[token]` streams the image, no-store, for the same staff member. Reviewed IDs open only during a booked or live rental or an open claim (Ajar's privacy rule). |
| Purge | The trust tick job deletes images 90 days after review (and uploads never sent or reviewed in 90 days), then `api_id_purged` clears the keys and keeps the decision with "Removed on". The privacy export lists checks, never images. |
| Settings | `id_check_on` true, `id_selfie_required` true, `id_valid_days` 730, `id_retention_days` 90. |
