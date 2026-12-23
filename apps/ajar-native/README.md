# Ajar native app (Expo, React Native)

The store app for iOS and Android, bundle and package id `rent.ajar.app`. Real native screens (not a web wrapper) that
talk to the site's mobile API, `/api/m/v1` (fixed routes: `src/features/mobile/contract.ts`; views of website pages:
`src/server/mobile-views/`, see `docs/apps/native-parity.md`). It replaces the older Capacitor
shell in `apps/ajar` for the stores; that shell stays only until the first Expo build is approved.

| Native part | Where |
|---|---|
| Every public page, sign-in and sign-up, drawn from view documents | `src/ViewScreen.tsx`, `src/screens/SiteView.tsx` |
| Listing page with price and rent request, compare, chat, staff sign-in | `Listing.tsx`, `Compare.tsx`, `Chat.tsx`, `StaffSignIn.tsx` |
| Rentals (received and sent), one rental, the terms notice and data checks with one-tap fixes | `Rentals.tsx`, `Request.tsx` |
| Updates, newest first | `Updates.tsx` |
| Notification choices per type and channel (locked types stay on), phone alerts, Face ID or fingerprint unlock, account deletion, sign out | `Settings.tsx`, `src/push.ts`, `src/session.ts` |
| Universal links and app links for `ajar.rent` (emails and texts open the right screen) | `App.tsx`, `app.json` |
| Token in the Keychain or Keystore only, this device only | `src/session.ts` |
| Design kit: Ajar tokens, press squash, busy and success states, skeletons, staggered rows, reduced motion respected, 44 pt targets, inputs at 16 | `src/theme.ts`, `src/ui.tsx` |

Staff use the same app and sign in through the hub in the system browser. The customer, investor, staff and Admin portals
are native views too. `parity.json` lists every page and CI fails when a site page has no screen.

Not in version 1: taking listing and handover photos in the app (the camera permission is left out until it is), paying in
the app (payments open on the site).

## Build

`npm install` here, then `npx expo prebuild` and `eas build --profile production` (EAS needs the Expo account and the
store keys: `docs/handoff/OWNER_STEPS.md`). `npm test` runs the API client tests without installing anything; the root
`npm test` runs them too.
