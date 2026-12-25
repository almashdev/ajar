# 0173: a pickup or return card ends with the sign-in of its phone

- Request: REQ-120. A review of the same feature on another site found it.
- What: the phone keeps the hash of its sign-in. When that sign-in is over (signed out, run out, suspended or deleted), the next minute tick takes a running card off the Lock Screen and starts no new one.
- Also in the app: it opens for sure when it became active while it was starting, and the pages with item grids use the width of a tablet (kit 0.69.0).
- Test: `db/tests/99_zzzzzzzzzzzz_glance_sign_in.sql`.
- Undo: a new migration restores the two functions of 0168.
