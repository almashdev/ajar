# @almash/kit/security
CSP with per-request nonce, HSTS and the other headers, cross-site write guard, safe `next` redirects, file sniffing and upload checks, webhook signature verification, rate limits (`rateCheck` over `app.rate_check`), Turnstile, the bot shield and crawl scope.
Wire up:
- `middleware.ts`: `securityHeaders`, `requestGuard`, `botShield` with the business's private and portal path lists.
- `app.rate_check` and `app.rate_limit_hits` (sql/platform.sql.tmpl); `TURNSTILE_SECRET` for public forms.
- Every webhook route reads the raw body and verifies before parsing (`webhook.ts`).
