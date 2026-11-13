# @almash/kit/payments
Stripe over fetch: hosted Checkout, refunds, webhook verification on the raw body. Integer cents only; idempotency keys come from the order reference.
Wire up: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`; `/api/webhooks/stripe` calls `readWebhook` and stores event ids in a table with a unique key so a retry applies once. Tests use `FakeStripe`.
