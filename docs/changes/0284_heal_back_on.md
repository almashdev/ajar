# 0284 Repairs come back by themselves (almash REQ-158)

- A repair that switched itself off after failures in a row is on again after seven days, and its To do closes. One more failure switches it off again. What an Admin switched off stays off.
- A job's failures are counted for 24 hours (`app.heal_tick_fail`, one row for each job and hour).
- "Approve the social plan" for a month closes when that month is over.
- A To do about a build that was rolled back closes a day after another build runs.

The SQL is the kit's `sql/heal-back-on.sql.tmpl` (kit 0.124.0).

What's new: none, no screen changes
Guide: none, no screen changes

Test: `db/tests/99_self_heal_known_fix.sql`
