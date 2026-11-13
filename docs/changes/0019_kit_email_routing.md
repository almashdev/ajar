# 0019_kit_email_routing: email routed by category

Migration `db/migrations/0019_kit_email_routing.sql` is the kit 0.1.2 upgrade template: transactional and staff mail goes through Amazon SES (Resend as its fallback), marketing through Resend only, and queued mail to an address that may not get it is suppressed. Unsubscribe now goes through the kit's `app.email_suppress`. The local jsonb workaround in `src/lib/db/repo.ts` is gone (fixed in the kit).

Tests: the outbox paths in `tests/e2e/run.mjs`, `emails/check.mjs`. Staff guide: no change.
