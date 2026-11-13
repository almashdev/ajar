# 0017_apps_push: the iOS and Android apps

Migration `db/migrations/0017_apps_push.sql` (ported from the source platform's push notifications, native apps and customer push topics migrations).

- **Phone alerts.** `push_device` (a phone's Firebase token, for an account or a staff member), `push_pref` (a person's topics), `push_outbox` (the queue the minute tick sends through Firebase). Triggers queue an alert when a rent request arrives (lister), is answered or confirmed (renter, both), when a message is added, and for staff alerts. Words never carry a phone number or an email; the address an alert opens is always a path of this site.
- **Topics.** Customers: requests, offers, bookings, reminders, messages, payouts. Staff: requests, leads, alerts, visitors.
- **Account deletion from the app** (the stores require it): `account_deletion_request` with a to-do for Support; the person can take it back.
- **App shell** (`apps/ajar`, copied from the source platform's store app): Capacitor shell opening `ajar.rent/app`, bundle and package id `rent.ajar.app`, Ajar icon, splash and store text, the build workflow `.github/workflows/apps.yml`. Site side: `src/lib/native`, `src/features/app-shell`, `src/features/push`, `/app`, the universal links and app links files.

Adapted: browser push is left for a later release (phones only); one account is lister and renter; staff devices are keyed by the hub's staff id. New owner steps: Apple Developer, Google Play, Firebase (`docs/apps/publish.md`).

Tests: `db/tests/70_apps_push.sql`, `src/lib/native/*.test.ts`, `src/lib/push/fcm.test.ts`, `src/features/push/topics.test.ts`, `apps/ajar/scripts/check-app.mjs`, `tests/e2e/run.mjs`. Staff guide: Staff, Alerts shows "Alerts on this phone" inside the app (every staff role).
