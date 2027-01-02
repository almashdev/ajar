# Ajar native app (Expo, React Native)

The store app for iOS and Android, bundle and package id `rent.ajar.app`. Real native screens (not a web wrapper) that
talk to the site's mobile API, `/api/m/v1` (fixed routes: `src/features/mobile/contract.ts`; views of website pages:
`src/server/mobile-views/`, see `docs/apps/native-parity.md`). It replaces the older Capacitor
shell in `apps/ajar` for the stores; that shell stays only until the first Expo build is approved.

| Native part | Where |
|---|---|
| The frame: tabs with icons (a side rail on a tablet or a phone on its side), the portal switch, tabs that keep their place | `src/Shell.tsx`, `src/portals.ts`, `src/icons.tsx` |
| Every website page, drawn from view documents, with the parts a phone does better | `src/ViewScreen.tsx`, `src/adapt.ts`, `src/blocks/` (search, category tiles, listing cards, photo galleries, a list with search for long choices, a calendar for dates, wide tables as cards) |
| The home screen: what waits for the person, search, categories, items nearby | server `src/server/mobile-views/public/home.ts` |
| Own screens: listing, compare, chat, photos, team sign-in, settings on this device | `src/screens/` |
| Alerts: the choice, the test, opening the right screen on a tap, the number on the icon | `src/push.ts`, `src/alerts.ts` |
| Lock with Face ID or a fingerprint, offline start, a failed screen that never closes the app | `App.tsx`, `src/Boundary.tsx` |
| Links from emails and texts open the right screen; website-only pages open in the browser | `src/nav.ts`, `app.json`, server `src/lib/native/` |
| Token in the Keychain or Keystore only, this device only | `src/session.ts` |
| Design kit: Ajar tokens, 44 pt targets, light and dark, larger text, reduced motion | `src/theme.ts`, `src/ui.tsx` |

Staff use the same app and sign in through the hub in the system browser. The customer, investor, staff and Admin portals
are native views too. `parity.json` lists every page and CI fails when a site page has no screen.

Money stays on the website: paying, refunds, payouts and anything that charges a card. The app shows the facts and a
button that opens that page in the browser.

## See and test every screen without a phone

A browser build of the app (React Native Web, installed in a throwaway folder, never here) runs against the test stack
(`tests/browser/stack.mjs`). From the repo root, with `DATABASE_URL` set to the stack's own database:

```
node apps/ajar-native/scripts/walk/build.mjs <port>          # after each app change
node apps/ajar-native/scripts/walk/walk.mjs . <out> --size phone   # every route as every role: fails on a script error, cut text, an empty screen or a small target
node apps/ajar-native/scripts/walk/flows.mjs . <out>          # the main jobs by tapping
node apps/ajar-native/scripts/walk/shots.mjs . /tmp/captures   # the captures for the stores (fresh stack)
node node_modules/@almash/kit/bin/native-store-frame.mjs /tmp/captures   # captioned, into store/screenshots
```

Sizes: phone, small, landscape, split, fold, ipad, iphone-6.9, ipad-13, android-phone. Add `--dark`, or `--only <regex>`.
This does not replace a real phone: the camera, alerts, Face ID, pull down and the keyboard need one.

## Build

`npm install` here, then `npx expo prebuild` and `eas build --profile production` (EAS needs the Expo account and the
store keys: `docs/handoff/OWNER_STEPS.md`). `npm test` runs the API client tests without installing anything; the root
`npm test` runs them too.
