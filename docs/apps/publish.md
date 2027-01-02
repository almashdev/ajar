# Publishing the Ajar app: the owner's steps

Everything that can be done in code is done: the app shell (`apps/ajar`), the build workflow (`.github/workflows/apps.yml`), the store text (`apps/ajar-native/store`), the icons and the site's side (alerts, camera, unlock, links). These steps need the owner's accounts. Nothing here goes into the code: keys and files go into GitHub secrets or the server env file, never the repository.

| Step | Cost | Wait |
|---|---|---|
| Apple Developer Program (company account) | 99 USD a year | A few days for Apple to confirm the company |
| Google Play Console (company account) | 25 USD once | A few days for Google to confirm the company |
| Firebase project (alerts) | Free | Minutes |

The apps publish from Almash Inc.'s developer accounts (OPEN_QUESTIONS 6). The stores show the company's legal name under the app.

## 1. Apple

1. Enroll the company at https://developer.apple.com/programs/enroll/ (needs the company's D-U-N-S number; Apple's lookup finds or requests it).
2. In App Store Connect, My Apps, New App: platform iOS, name **Ajar: Rent Anything Nearby**, bundle id `rent.ajar.app`, language English (Canada).
3. Users and Access, Integrations, App Store Connect API: create a key with the App Manager role. Note the key id and the issuer id and download the `.p8` file once.
4. Your Team ID is under Membership details.

## 2. Google Play

1. Create the Play Console account for the company at https://play.google.com/console/signup.
2. Create app: name **Ajar: rent anything nearby**, package `rent.ajar.app`, app, free.
3. Make an upload key on any computer and keep the file and its passwords somewhere safe:
   `keytool -genkeypair -v -keystore ajar-upload.jks -alias ajar-upload -keyalg RSA -keysize 4096 -validity 10000`
4. Setup, API access: create a service account with release permission and download its JSON (for uploads from the workflow). Google asks for the very first upload by hand in the console.

## 3. Firebase (alerts on both phones)

1. Create a Firebase project named Ajar at https://console.firebase.google.com.
2. Add an Android app with package `rent.ajar.app` and download `google-services.json`. Add an iOS app with bundle id `rent.ajar.app` and download `GoogleService-Info.plist`.
3. Project settings, Cloud Messaging, Apple app configuration: upload an APNs authentication key (Apple Developer, Keys, new key with Apple Push Notifications).
4. Project settings, Service accounts, Generate new private key: the JSON that lets the site send alerts.

## 4. Where each value goes

GitHub, the repository, Settings, Secrets and variables, Actions.

| Name | Kind | Value |
|---|---|---|
| `APP_APPLE_TEAM_ID` | variable | The Apple Team ID |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | secrets | The App Store Connect API key (the `.p8` file's text) |
| `ANDROID_UPLOAD_KEYSTORE_B64` | secret | `base64 -w0 ajar-upload.jks` |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | secrets | The upload key's passwords and alias |
| `FIREBASE_ANDROID_JSON_B64`, `FIREBASE_IOS_PLIST_B64` | secrets | The two Firebase files, base64 |
| `PLAY_SERVICE_ACCOUNT_JSON` | secret | The Play service account JSON (optional: uploads to Internal testing) |

The server env file for `ajar`:

| Name | Value |
|---|---|
| `FCM_SERVICE_ACCOUNT` | The Firebase service account JSON (or that JSON in base64). Until it is set, alerts wait in the queue. |
| `APP_APPLE_TEAM_ID` | The Apple Team ID (turns on universal links: `/.well-known/apple-app-site-association`) |
| `APP_ANDROID_CERT_SHA256` | The SHA-256 fingerprints of the app signing key and the upload key, comma separated (Play Console, Setup, App integrity). Turns on app links: `/.well-known/assetlinks.json` |

## 5. Build and test

1. GitHub, Actions, **apps**, Run workflow: platform both, version 1.0.0. A platform whose secrets are missing is skipped with a notice.
2. iPhone: the build appears in TestFlight after Apple's processing. Android: download the `.aab` artifact for the first upload by hand (Testing, Internal testing), later builds upload by themselves.
3. On a phone, check: sign in; My profile, Alerts on this phone, Turn alerts on, Send a test alert; App lock on, leave the app five minutes, Face ID or fingerprint opens it; a listing photo taken with the camera is saved to the listing; a link to a listing in an email opens the app; Share on a listing opens the share sheet; airplane mode shows the offline screen.

## 6. Submit

Store text, privacy answers, screenshots list and the review notes are in `docs/apps/store-listing.md`. Submit both listings when the checks above pass.
