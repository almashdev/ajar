# Change record: Airwallex cards (REQ-064, 2026-12-05)

No migration. Kit re-vendored to 0.4.10 (adds the Airwallex adapter and the CSP option `airwallex`).

- `src/integrations/payments/index.ts`: Airwallex adapter factory (descriptor AJAR, customer prefix AJ), `airwallexOnly()`. Production defaults `PAYMENTS_PROVIDER` to airwallex; cards are off until `AIRWALLEX_CLIENT_ID` and `AIRWALLEX_API_KEY` exist.
- Routes `POST /api/payments/airwallex/confirm` (re-reads the payment from Airwallex, rate limited) and `POST /api/webhooks/airwallex` (signature on the raw body, one run per event id, same settle code as the other processors).
- `src/features/pay/AirwallexCard.tsx` on the rental, cart and purchase pay pages; `proxy.ts` allows Airwallex only on `/pay/*` for the processor in use.
- Not done: refund and dispute webhook events are acknowledged only; refunds are issued here and a dispute is handled in the Airwallex dashboard. Live mode needs the owner's keys (docs/handoff/OWNER_STEPS.md).
