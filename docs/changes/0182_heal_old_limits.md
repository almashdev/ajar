# 0182: self-healing clears old limits again

- Request: REQ-116 (kit 0.70.3).
- What: the self-healing step `purge_expired` named a column that does not exist and failed each time. It now removes a count when its own window is over.
- To dos about bug reports, crashes, self-healing and AI spend were listed to every staff member. Only Admins and the person one is given to see them now (kit 0.70.4).
- Also: dates and counts in the staff screens of the app read "Dec 11, 2026" and "1 open claim"; the Simulator's test listings show a picture of their own kind.
- Test: `db/tests/99_zzzzzzzzzzzzzzzz_heal_old_limits.sql`.
- Undo: a new migration with the old text; the step then fails again.
