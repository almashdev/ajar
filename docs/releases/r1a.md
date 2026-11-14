# R1A: iOS and Android apps

Status: built on the build machine from the stopped builder's work and checked with the full local check of R2 part 1. Not published: store accounts and signing keys are owner steps (`docs/handoff/OWNER_STEPS.md`).

- The Ajar store app (Capacitor shell copied from the reference platform's store app, branded Ajar): one app for every role, opening the site's `/app`, so each web release reaches it without a store update.
- Push for time-sensitive notices (rent request received, offer ready, booking confirmed, reminders, messages, payout sent), native camera for photos, app links on ajar.rent, account deletion.
- Store listing drafts in Ajar's voice, checked by `apps/ajar/scripts/check-app.mjs`.

## Change records

- `docs/changes/0017_apps_push.md`: the iOS and Android apps
