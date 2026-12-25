# 0167: Sign in with an Almash account is on (REQ-114)

- The sign-in page shows "Continue with your Almash account". The Almash side has been on for Ajar since Dec 25.
- Off again at once: Admin settings, "Sign-in page: show Continue with your Almash account".
- Test: `db/tests/99_z146_almash_login.sql`, `db/tests/99_z154_trust_invites.sql` and the Almash sign-in steps in `tests/e2e/run.mjs`.
