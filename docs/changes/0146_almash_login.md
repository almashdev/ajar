# 0146: One Almash login for customers

- Request: REQ-114 (Almash).
- What: "Continue with your Almash account" on Ajar's sign-in page. The hub proves the email address; Ajar opens its own session for the account of that address. No account: the page says so and offers to make one. Suspended: closed. An account whose address was never confirmed loses the password, sessions and open links set on it before.
- Where: `src/server/almash-login.ts`, `/account/almash/start` and `/account/almash/callback`, the sign-in page, `src/proxy.ts`. Ajar's own host only; a store host answers 404.
- Switch: the hub, under Businesses, after this is live.
- Test: `db/tests/99_z146_almash_login.sql`, and the Almash login steps in `tests/e2e/run.mjs`.
- Undo: switch it off in the hub.
