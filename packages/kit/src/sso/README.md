# @almash/kit/sso
Verifies the hub's single sign-on assertion (spec 6.4 and 6.5) and manages the business session.
Contents: `jwt.ts` (EdDSA via WebCrypto), `verify.ts` (alg/typ, kid from the hub's JWKS fetched only from `HUB_INTERNAL_URL`, signature, iss/aud, exp/iat with 30s skew and 5 minute max age, nonce, jti replay, aal2, known role), `session.ts` (cookie `__Host-<biz>_staff`, HMAC, 12h, 5 minute hub check, 30 minute grace, 15 minute money step-up), `flow.ts` (start and callback), `fake-hub.ts` (tests only, import by path).
Wire up:
- Env: `HUB_INTERNAL_URL`, `HUB_ISSUER`, `SSO_AUDIENCE` (the business slug), `SESSION_SECRET`.
- `app.sso_jti`, `app.staff`, `app.revoked_sessions` (sql/platform.sql.tmpl) and a `JtiStore` over `app.sso_jti_remember`.
- Routes `/sso/start`, `/sso/callback`, `/sso/logout`; a role map from hub roles to the business's own.
- Money actions call the step-up check; refuse them while the hub is unreachable.
