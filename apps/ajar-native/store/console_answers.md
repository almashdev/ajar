# Answers for App Store Connect and the Google Play Console

Copy these into the two consoles. They describe version 1.1.0. If a feature changes what the app collects, change this file in the same pull request.

## About the app

| Question | Answer |
|---|---|
| Category | Shopping (first), Lifestyle (second) |
| Name and subtitle (App Store) | Ajar: Rent Anything Nearby; Tools, cameras and party gear |
| Seller | The company that holds the store account (not decided in the accounts yet) |
| Price | Free, no in-app purchases, no subscriptions sold in the app |
| Countries | Canada |
| Advertising in the app | None. A lister can pay on the website to be shown first inside Ajar, always marked Sponsored |
| Sign-in needed | Only to rent, list and message. Demo account: see docs/apps/native-publish.md, step 9 |
| Content rights | Yes, it shows content from its members: listings they wrote and photographed. Our terms allow only items and photos they may list |
| Government app, health app, financial features, news app | No |

## Privacy (App Store) and Data safety (Google Play)

Data is encrypted on the way (HTTPS). Google Play "Data shared": none. Our hosting, email, text, alert (Firebase), speech and AI providers only process data for us. People can ask for deletion in the app (More, Settings on this device, My data and deleting my account). The web address for deletion requests is https://ajar.rent/privacy. No data is sold. Nothing is used for tracking. The App Store table below must agree with `ios.privacyManifests` in `app.json`.

| Data | Collected | Linked to the person | Why |
|---|---|---|---|
| Name, email address, phone number | Yes | Yes | Account, app functions, support. Email also for our own marketing, with one-click unsubscribe |
| Postal or pickup address | Yes, for listers and delivery | Yes | App functions |
| Photos | Yes, the ones the person adds (listings, handover, ID check) | Yes | App functions, safety |
| Government ID (App Store: Sensitive information or Other user content; Google: Other personal info) | Yes, when an ID check is asked for. The pictures are deleted 90 days after the check | Yes | Fraud prevention and security |
| Messages between members (App Store: Emails or text messages) | Yes | Yes | App functions |
| Support chat (App Store: Customer support). An automated assistant answers first; when the site has an AI model set, the words go to that AI provider (Cloudflare unless changed) | Yes | Yes | App functions, support |
| Listings, reviews, questions (App Store: Other user content) | Yes | Yes | App functions |
| Account number (App Store: User ID) | Yes | Yes | App functions |
| Crash and error reports (App Store: Crash data; Google: Crash logs): the message, the screen, the app version and phone system, with contact details masked | Yes | No | App functions |
| Rental history (App Store: Purchase history) and saved items | Yes | Yes | App functions |
| Payment details | No. Paying is on the website, with the payment provider | No | |
| Location from the phone | No. The person picks an area, and the app asks for no location permission | No | |
| Device token for alerts (App Store: Device ID) | Yes, when alerts are on | Yes | App functions |
| Voice (App Store: Audio data) | Only when the person presses Speak or Fill by voice. The clip goes through our server to Cloudflare speech to text and is not kept | No | App functions |
| Contacts, browsing history, health | No | No | |

## Age rating questionnaire

| Question | Answer |
|---|---|
| Violence, sexual content, bad language, drugs, alcohol, horror | None |
| Gambling, simulated gambling, contests | None in the app. The prize game is on the website only |
| Unrestricted web access | No. Website pages open in the phone's own browser |
| Content made by users | Yes, listings and reviews |
| AI chat | Yes, the support chat can answer with an AI model |
| Messages between users | Yes, about a rental only, with phone numbers and emails hidden |
| Reporting and moderation | Yes: a Report button on listings and rentals, members can block each other, checks before publishing, staff can hide and suspend |
| Age limit in our terms | 18 or older. Choose the 18+ override on the App Store and target age 18 and over on Google Play |

The store works out the rating from these answers. Do not type a lower one.

## Permissions the phone asks for

| Permission | When | Words shown (from `app.json`) |
|---|---|---|
| Camera | Adding a photo | Ajar uses the camera for listing photos, your ID and the item's condition at handover. |
| Photos | Choosing a photo | Ajar reads the photos you choose for listings, your ID and handovers. |
| Microphone | Pressing Speak or Fill by voice | Ajar uses the microphone when you press Speak or Fill by voice, to turn your words into text. |
| Face ID | Turning on the app lock | Ajar uses Face ID to unlock your account on this phone. |
| Notifications (Android `POST_NOTIFICATIONS`) | Turning alerts on | The phone's own question |
| Biometrics (Android `USE_BIOMETRIC`) | App lock | None |

Location: not asked for. Encryption export: the app uses only standard HTTPS, so the answer is exempt (`usesNonExemptEncryption` is false).
