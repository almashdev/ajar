# @almash/kit/email
SES v2 over fetch (SigV4), SNS bounce and complaint webhook verification, combining several emails into one, and the outbox runner.

Routing (decision 0002): every message has a category and the category picks the provider.
- Transactional mail (`transactional`, `booking`, `payment`, `account`, `staff`, `owner`, `order`) goes through Amazon SES.
- `marketing` goes through Resend (free plan), so a marketing complaint never puts the SES account at risk. Marketing never goes through SES, in any setting.
- Never Cloudflare Email. There are two providers and no third.
- A row with no category, or an unknown one, is failed and not sent. `defineTemplates({ key: { category, subject } })` refuses a template catalogue with a missing category when the module loads.
- Transactional mail waits when SES cannot send. Set `transactionalFallback: true` in the outbox state to let it use Resend meanwhile (off by default: it spends the marketing plan's 100 a day).
- Unsubscribed people never get marketing and still get transactional mail; a bounce or complaint stops everything. Pass `unsubscribed` and `suppressed` to `runOutbox`; the database also suppresses such rows as they are queued (`app.notification_outbox_guard`) and refuses a marketing row marked as sent by SES.
- Daily caps, quiet hours for marketing, List-Unsubscribe one click, retry backoff (1, 5, 30 minutes, then 6 hours, 6 attempts).

Wire up:
- `app.notification_outbox` and `app.email_suppression` (sql/platform.sql.tmpl; a database made before 0.1.2 takes sql/upgrade-email-routing.sql.tmpl as its next migration).
- The minute tick (`platform/tick.ts`) loads due rows, calls `runOutbox`, writes the outcomes back (`provider` is `ses` or `resend`).
- `/api/webhooks/ses` verifies with `verifySns` and calls `app.email_suppress(address, 'bounce' | 'complaint')`; the unsubscribe route calls `app.email_suppress(address)`.
- Env: `AWS_*` keys for the business's IAM user, `SES_CONFIGURATION_SET`, `RESEND_API_KEY` (marketing); per-business daily caps as settings.
