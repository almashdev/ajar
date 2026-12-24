# 0132_staff_desks: every staff role gets its own desks, in words (REQ-031)

- Each read of the staff door names the roles it is for (`app.door_role`). The website menu, the phone app menu and the database follow the same list; a test keeps them equal. A closed page says so in plain words on Today.
- The menu is grouped by job, folds, and has a box that finds a page by name (the / key).
- Today leads with what waits now, counted from the same rows the desks show. A to do links to its record, can be taken, finished or snoozed.
- The audit log reads as sentences, one line per act, with a filter by person. Marking What's new as read is not logged.
- Setup shows only open steps. Finished steps (repository, server, DNS, hub, SES) and dropped ones (Resend, Stripe) are closed, and the site closes a step by itself when its key is on the server.
- A deposit cannot be let go while a claim on that rental is open. Card disputes show on Money with their last day to answer.
- Live chat at the database is for Support and Admin, as the menu says.
- Reviews has a desk (the database could hide a review, no screen did).
- On a phone every staff table draws its rows as cards with labels; no page is wider than the phone.
- A sound and a desktop message for new alerts, each with its own switch.

Database: new table `app.door_role` (RLS, no public rights), new names `owner_steps_seen` (server only), marker 132. Tests: db/tests/99_staff_desks.sql, tests/browser/desks.spec.ts, src/features/staff/menu.test.ts, src/features/staff/today.test.ts, src/content/investor-news.test.ts.
