# Ajar app: publish steps

The app is `apps/ajar-native` (Expo, React Native), bundle and package id `rent.ajar.app`. It signs people in to the site's mobile API (`/api/m/v1`) and receives phone alerts. CI type-checks it and runs its API client tests on every run (`native` job).
It replaces the older Capacitor shell in `apps/ajar` and its workflow `apps.yml`: do not build those for the stores. Delete them after the first Expo build is approved (owner's yes), but keep `apps/ajar/assets`: the app's icons are read from there.

## What Claude has built

- The app, its API client tests, the mobile API and phone alert registration.
- Phone alerts for: a new request, an answer (accepted or declined), a confirmed or cancelled rental, a message, the day before a pickup and a return, and every staff alert. They go to each phone that turned alerts on, unless the person turned that topic off. Turning alerts on sends a test alert. Alerts leave the server from the minute tick through Firebase (`FCM_SERVICE_ACCOUNT`); without it the queue waits.
- Widget, Lock Screen card, Dynamic Island and quick actions (version 1.1.0). The widget is a second target, `rent.ajar.app.ExpoWidgetsTarget`: on iPhone it needs its own signing profile, which EAS makes at the first signed build of 1.1.0. Android needs nothing extra.
- Staff alerts: a staff member signs in to the same app and allows alerts.
- Universal links and app links: `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` answer 404 until the two values below are set, then serve the file.
- The manual EAS build workflow `.github/workflows/apps-native.yml`. Store listing words: `docs/apps/store-listing.md`.
- `node node_modules/@almash/kit/bin/native-app-check.mjs` lists any gap in all of the above (CI runs it).

## What the owner does (accounts and keys)

Everything here is under Almash Inc., never another brand's account. Claude never types a password, a key or a code; paste secrets yourself. The company-wide steps (1, 2 and the Expo account) are done once for all brands; the Firebase and store records are per app.

1. **D-U-N-S number** for Almash Inc. (free, about 5 business days). Skip if it exists.
2. **Apple Developer Program**, organisation, 99 USD a year (once for all brands). Then App Store Connect: make the app record `Ajar`, bundle id `rent.ajar.app`. Tell Claude the 10 character Team ID.
3. **Google Play Console**, organisation, 25 USD once (all brands). Make the app `Ajar`, package `rent.ajar.app`. After the first signed build, copy the app signing SHA-256 fingerprint (Play Console, Setup, App signing).
4. **Expo account** (free, once): make an access token (expo.dev, Account settings, Access tokens) and add it as the GitHub secret `EXPO_TOKEN` on this repository.
5. **Firebase** (console.firebase.google.com): make the project `ajar` with the Android app `rent.ajar.app` and the iPhone app `rent.ajar.app`. Upload the Apple push key (Apple Developer, Keys, Apple Push Notifications) to Firebase, Project settings, Cloud Messaging. Download `google-services.json`, `GoogleService-Info.plist` and the service account JSON (Project settings, Service accounts, Generate new private key).
6. **Server env** (the Almash server's env file for ajar; paste yourself): `FCM_SERVICE_ACCOUNT` (the service account JSON on one line), `APP_APPLE_TEAM_ID` (step 2), `APP_ANDROID_CERT_SHA256` (step 3, comma separated if several). The next deploy picks them up.
7. **GitHub secrets** for the build: the two Firebase files as `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST` (base64 of each file).
8. **Store keys for submitting** (each store makes the key; paste them yourself as GitHub secrets, base64 of the file): App Store Connect, Users and Access, Integrations, App Store Connect API, make a key with the App Manager role: `APP_STORE_CONNECT_API_KEY` (the .p8 file), `ASC_KEY_ID`, `ASC_ISSUER_ID`. Google Play Console, Setup, API access: make a service account with the Release manager role: `PLAY_SERVICE_ACCOUNT_JSON`.

9. **Demo account for the reviewers** (both stores ask for one): on ajar.rent make an ordinary member account with an address you control, confirm its email, ask Claude to approve its lister profile, publish one sample listing and send one rent request to it from a second account. Type its email and password in the sign-in fields of App Store Connect (App Review Information) and Google Play (App content, App access). Never put the password in this repository. Close both accounts after approval.

## Build and submit (Claude, once the steps above are done)

1. Replace the icon files (`apps/ajar/assets/icon-only.png`, `apps/ajar/assets/splash.png`, `apps/ajar/assets/icon-foreground.png`, `apps/ajar/assets/icon-background.png`) with the final artwork if it changed (icon 1024 pixels square, splash 2732).
2. Run the workflow `apps-native` (Actions, Run workflow, platform `all`). It runs `eas build --profile production`. The iPhone build uses Xcode 27.1 (`image` in `eas.json`): an older Xcode makes an app that does not fill an opened iPhone Duo.
3. Store pack: everything to paste or upload is in `apps/ajar-native/store` (checked by `node node_modules/@almash/kit/bin/native-store-check.mjs`): the listing words, the icon and graphics without transparency, the pictures for iPhone 6.9 inch, iPad 13 inch and an Android phone (`store/screenshots`), the review notes, and the privacy, data safety and age answers (`store/console_answers.md`). Run the workflow again with Submit ticked: it sends the build to App Store Connect (TestFlight) and the Google Play internal track. Before the first iPhone submit, put the app's number from App Store Connect (App Information, Apple ID) in `eas.json` as `ascAppId`. Moving it to review and production release stays a click in each console.
   Each new upload needs a higher `buildNumber` and `versionCode` (and `extra.build`) in `app.json`.
4. After approval, check on a real phone: sign in, turn alerts on (the test alert arrives), tap a link from an email (it opens the app), delete the account from Settings.
