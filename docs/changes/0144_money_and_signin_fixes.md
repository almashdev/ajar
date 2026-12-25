# 0144: Money and sign-in faults found by a second review

- Request: REQ-031.
- What: a rental paid in a cart by e-Transfer counts as paid when it is cancelled, in the history and in the totals. An e-Transfer for an old pay link is refused when the credit it counted on was spent, or when the price changed since. When the owner of an inbox signs in to an account whose address was never confirmed, the password and the sessions set before end.
- Also in this release, no migration: a guest in the app signs in before sending a wanted request, a wanted request carries no web address, copies of a listing are rate limited, and `/internal/tls-allowed` answers 503 when the database does not answer.
- Test: `db/tests/99_z144_review_fixes.sql`.
- Undo: a new migration with the earlier function texts.
