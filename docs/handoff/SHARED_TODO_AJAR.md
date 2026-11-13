# Items for the platform repo's SHARED_TODO (found while building Ajar R1)

The platform repo is read-only from here, so these are listed for the platform owner to copy across.

1. **Kit `db/postgres.ts` double-encodes jsonb arguments.** `callSql` sends an object as a JSON string cast `::jsonb`; the driver then encodes the string again, so the function receives a jsonb string, not an object. Worked around in `src/lib/db/repo.ts` (the parameter is cast `::text::jsonb`). Fix in the kit: cast through text, or pass the object with the driver's json helper.
2. **Kit outbox keeps marketing mail off Resend**, while the owner's hosting rule (2026-11-13) puts marketing on Resend and transactional on SES. `emailProviderOrder` needs a setting for it.
3. **Kit CI template** assumes the kit is installed under `node_modules/@almash/kit` and has a `--target final` the kit Dockerfile does not define. This repo's `ci.yml` runs `scripts/check-all.sh` with the vendored kit paths instead; browser end-to-end with axe and Lighthouse still need adding there.
4. (Closed: the careers feed contract was fixed on 2026-11-13 and is implemented in `src/integrations/hub/index.ts`.)
5. **Shared place set** (`@almash/kit/places`, 444 Ontario municipalities) is not in the kit yet; 55 places are seeded locally in migration 0007.
6. **Kit telephony template** names another brand in a comment; the copy here was reworded.
7. **Kit `seo/jsonld.ts` `service()`** points its provider at a LocalBusiness node; a marketplace without one needs an Organization provider option.
