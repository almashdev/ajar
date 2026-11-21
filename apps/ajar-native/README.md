# Ajar native app (Expo, React Native)

The store app for iOS and Android, bundle and package id `rent.ajar.app`. Real native screens (not a web wrapper) that
talk to the site's mobile API, `/api/m/v1` (contract: `src/features/mobile/contract.ts`). It replaces the older Capacitor
shell in `apps/ajar` for the stores; that shell stays only until the first Expo build is approved.

| Native part | Where |
|---|---|
| Explore with search, listing pages, share sheet | `src/screens/Explore.tsx`, `Listing.tsx` |
| Rentals (received and sent), one rental, the terms notice and data checks with one-tap fixes | `Rentals.tsx`, `Request.tsx` |
| Updates, newest first | `Updates.tsx` |
| Notification choices per type and channel (locked types stay on), phone alerts, Face ID or fingerprint unlock, account deletion, sign out | `Settings.tsx`, `src/push.ts`, `src/session.ts` |
| Universal links and app links for `ajar.rent` (emails and texts open the right screen) | `App.tsx`, `app.json` |
| Token in the Keychain or Keystore only, this device only | `src/session.ts` |
| Design kit: Ajar tokens, press squash, busy and success states, skeletons, staggered rows, reduced motion respected, 44 pt targets, inputs at 16 | `src/theme.ts`, `src/ui.tsx` |

Staff use the same app: Settings opens the staff portal through the hub sign-in in the system browser.

Not in version 1: taking listing and handover photos in the app (the camera permission is left out until it is), paying in
the app (payments open on the site).

## Build

`npm install` here, then `npx expo prebuild` and `eas build --profile production` (EAS needs the Expo account and the
store keys: `docs/handoff/OWNER_STEPS.md`). `npm test` runs the API client tests without installing anything; the root
`npm test` runs them too.
