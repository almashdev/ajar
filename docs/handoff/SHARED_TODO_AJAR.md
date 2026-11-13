# Items for the platform repo's SHARED_TODO (found while building Ajar R1)

The platform repo is read-only from here, so these are listed for the platform owner to copy across.

1. **Kit `db/postgres.ts` double-encodes jsonb arguments.** `callSql` sends an object as a JSON string cast `::jsonb`; the driver then encodes the string again, so the function receives a jsonb string, not an object. Worked around in `src/lib/db/repo.ts` (the parameter is cast `::text::jsonb`). Fix in the kit: cast through text, or pass the object with the driver's json helper.
2. **Kit outbox keeps marketing mail off Resend**, while the owner's hosting rule (2026-11-13) puts marketing on Resend and transactional on SES. `emailProviderOrder` needs a setting for it.
3. **Kit CI template** assumes the kit is installed under `node_modules/@almash/kit` and has a `--target final` the kit Dockerfile does not define. This repo's `ci.yml` runs `scripts/check-all.sh` with the vendored kit paths instead; browser end-to-end with axe and Lighthouse still need adding there.
4. (Closed: the careers feed contract was fixed on 2026-11-13 and is implemented in `src/integrations/hub/index.ts`.)
5. **Shared place set** (`@almash/kit/places`, 444 Ontario municipalities) is not in the kit yet; 55 places are seeded locally in migration 0007.
6. **Kit telephony template** names another brand in a comment; the copy here was reworded.
7. **Kit `seo/jsonld.ts` `service()`** points its provider at a LocalBusiness node; a marketplace without one needs an Organization provider option.

## Added 2026-11-13 (R1 follow-ups to R2)

- **Kit payments: a customer-started pay link.** `payreq_create` needs an active staff member. Ajar's renter starts the payment, so `app.api_pay_begin` inserts the `payment_request` row itself (created_by empty) and the server makes the intent with the adapter. A kit variant without staff would remove this.
- **Kit places: the index gate.** The kit asks for population and coordinates before a place page is indexed; it ships neither. Ajar indexes a place with coordinates from a named source (the first 55 seeded, then GeoNames by name) plus the inventory gate, and leaves population empty. 290 places still have no coordinates.
- **Infra: a job command for the deploy key.** The address load (`scripts/addresses/load.mjs`) needs the database owner's connection on the server; the deploy key runs only deploy, migrate and rollback. A fourth forced command (`almash job <slug> <script>`) would let a workflow run it.
- **Kit Search Console: begin and finish.** The kit names `server_gsc_sync_begin` and `server_gsc_sync_finish` but ships no SQL for them; Ajar's are `app.api_gsc_begin` and `app.api_gsc_finish` (migration 0015).
