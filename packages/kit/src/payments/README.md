# @almash/kit/payments
Stripe over fetch, no SDK. Integer cents only; every write carries an idempotency key built from the business's own ids.

- `stripe.ts`: hosted Checkout, refunds, webhook verification on the raw body (`readWebhook`).
- `adapter.ts`: `PaymentsAdapter` and `stripeAdapter`: card on file (SetupIntent), charges and deposit holds (manual capture) with an extended authorization "if available" and the fall back to a standard hold, off-session charges and holds, capture in part, release, refunds, and Connect Express (accounts, onboarding and dashboard links, transfers, reversals).
- `fake.ts`: `fakePayments()`, a provider in memory with Stripe's test cards, for tests and local work. Nothing leaves the process.
- `provider.ts`: `paymentsFromEnv(process.env)` picks the provider once and fails closed: production (`ALMASH_ENV=production`) takes only `PAYMENTS_PROVIDER=stripe` with a live key and `STRIPE_WEBHOOK_SECRET`; the fake provider and test keys are refused there, and a live key is refused everywhere else. Call it at start-up so a wrong setting stops the deploy, not a customer's payment.
- `paylink.ts`: link tokens (the database keeps only the SHA-256).
- `steps.ts`: the decisions, pure: which cards a link takes, hold steps and expiry, the split of one charge across parts, manual payment limits, and `paymentEventCalls` (a Stripe event to the database calls it makes).
- `flows.ts`: the flows over sql/payments.sql.tmpl: `createPayLink`, `settlePayLink`, `chargeCardOnFile`, `holdCardOnFile`, `captureHold`, `releaseHold`, `connectOnboarding`, `connectRefresh`, `payoutSplit`, `runPayouts`.

Wire up:
- Copy sql/payments.sql.tmpl as a migration (after platform.sql.tmpl). The server role reads the tables and writes only through the functions.
- Env: `PAYMENTS_PROVIDER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `ALMASH_ENV`.
- `/api/webhooks/stripe`: `readWebhook`, then `app.payment_event_once(id, type)` (skip when false), then each of `paymentEventCalls(event)` through `repo.rpc(call.fn, call.args)`. Subscribe to `STRIPE_EVENTS`.
- The pay page `/pay/[token]`: `payLinkFacts`, Stripe's Payment Element with the intent's client secret, then `settlePayLink`.
- Staff record cash and e-transfers with `app.manual_payment_record`; set each role's limit with `app.manual_payment_limit_set` (no limit set: the role cannot record payments).
- The Admin list of processor payments the site does not know: `app.payment_unlinked_list`, `app.payment_unlinked_resolve`.
- Payouts: queue with `app.payout_queue` when the money is earned (a hold window, 3 days by default), and call `runPayouts` from the tick. A payout is sent once, only when the account can be paid, and never for a payment refunded in full or disputed. Onboarding: `connectOnboarding`, and `connectRefresh` on the return page.

Tests: `npm test` (fake provider and a mocked fetch), and `npm run test:sql`, which also runs the flows on the fake provider against the database it builds.
