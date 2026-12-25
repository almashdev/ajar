# Every notice has a decided phone alert (almash REQ-120)

- Migration 0153: `app.push_code` names the alert topic of each notice to a member, or why it has none. Before, about ten events reached the phone; refunds, failed payments, deposits, claims, late returns, listing decisions and ID checks did not.
- The alert comes from the same place as the update on the account page, so a tap opens the same page. A notice whose event already raises its own alert is not sent twice.
- Four new topics a person can switch off: deposits, refunds and charges; my listings; my account; saved items and rewards. Reminders now follow the person's quiet hours.
- An instant booking no longer tells the lister to answer a request.

Five notices added by the pass-on release are in the map: three already raised their own alert, two did not reach the phone until now.

Test: `db/tests/99_zzzzz_alert_map.sql` (fails when an email is added without a line in the map), `db/tests/70_apps_push.sql`, `src/features/push/topics.test.ts`.
