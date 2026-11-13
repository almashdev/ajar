# @almash/kit/email
SES v2 over fetch (SigV4), SNS bounce and complaint webhook verification, combining several emails into one, and the outbox runner: SES first, Resend as the free fallback for transactional mail only, daily caps, suppression, quiet hours for marketing, List-Unsubscribe one click, retry backoff (1, 5, 30 minutes, then 6 hours, 6 attempts).
Wire up:
- `app.notification_outbox` and `app.email_suppression` (sql/platform.sql.tmpl).
- The minute tick (`platform/tick.ts`) loads due rows, calls `runOutbox`, writes the outcomes back.
- `/api/webhooks/ses` verifies with `verifySns` and inserts into `email_suppression`.
- Env: `AWS_*` keys for the business's IAM user, `SES_CONFIGURATION_SET`, `RESEND_API_KEY`; per-business daily caps as settings.
