# Answers for App Store Connect and the Google Play Console

Copy these into the two consoles. They describe version 1.0.0. If a feature changes what the app collects, change this file in the same pull request.

## About the app

| Question | Answer |
|---|---|
| Category | Shopping (first), Lifestyle (second) |
| Price | Free, no in-app purchases, no subscriptions sold in the app |
| Countries | Canada |
| Advertising in the app | None. A lister can pay on the website to be shown first inside Ajar, always marked Sponsored |
| Sign-in needed | Only to rent, list and message. Demo account: see docs/apps/native-publish.md, step 9 |
| Content rights | Yes, it shows content from its members: listings they wrote and photographed. Our terms allow only items and photos they may list |
| Government app, health app, financial features, news app | No |

## Privacy (App Store) and Data safety (Google Play)

Data is encrypted on the way (HTTPS). People can ask for deletion in the app and at https://ajar.rent/privacy. No data is sold. Nothing is used for tracking.

| Data | Collected | Linked to the person | Why |
|---|---|---|---|
| Name, email address, phone number | Yes | Yes | Account, app functions, support |
| Postal or pickup address | Yes, for listers and delivery | Yes | App functions |
| Photos | Yes, the ones the person adds (listings, handover, ID check) | Yes | App functions, safety |
| Government ID (App Store: Sensitive information or Other user content; Google: Other personal info) | Yes, when an ID check is asked for. The pictures are deleted 90 days after the check | Yes | Fraud prevention and security |
| Messages in the app and support chat | Yes | Yes | App functions, support |
| Rental history and saved items | Yes | Yes | App functions |
| Payment details | No. Paying is on the website, with the payment provider | No | |
| Location from the phone | No. The person picks an area | No | |
| Device token for alerts (App Store: Device ID) | Yes, when alerts are on | Yes | App functions |
| Voice (App Store: Audio data) | Only when the person presses Speak or Fill by voice. The clip becomes text and is deleted at once | No | App functions |
| Contacts, browsing history, health | No | No | |

## Age rating questionnaire

| Question | Answer |
|---|---|
| Violence, sexual content, bad language, drugs, alcohol, horror | None |
| Gambling, simulated gambling, contests | None in the app. The prize game is on the website only |
| Unrestricted web access | No. Website pages open in the phone's own browser |
| Content made by users | Yes, listings and reviews |
| Messages between users | Yes, about a rental only, with phone numbers and emails hidden |
| Reporting and moderation | Yes: a Report button on listings and rentals, checks before publishing, staff can hide and suspend |
| Age limit in our terms | 18 or older. Choose the 18+ override on the App Store and target age 18 and over on Google Play |

The store works out the rating from these answers. Do not type a lower one.

## Permissions the phone asks for

| Permission | When | Words shown |
|---|---|---|
| Camera and photos | When the person adds a photo | In app.json (expo-image-picker) |
| Face ID | When the person turns the lock on | In app.json (expo-local-authentication) |
| Notifications | When the person turns alerts on | The phone's own question |
