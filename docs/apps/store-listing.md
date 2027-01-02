# Ajar store listing

The store pack of the app is `apps/ajar-native/store`. It is checked against each store's limits by `node node_modules/@almash/kit/bin/native-store-check.mjs`. It was written for Ajar; nothing is copied from another brand.

| What | Where in `apps/ajar-native/store` |
|---|---|
| Name, subtitle, keywords, description, promotional text, what is new, links | `ios/en-CA/*.txt` |
| Title, short and full description, what is new | `android/en-CA/*.txt` |
| Icon and graphics, no transparency | `ios/app-icon-1024.png`, `android/play-icon-512.png`, `android/feature-graphic.png` |
| Pictures of the app and their captions | `screenshots/<device>/`, `screenshots.json` (made by `scripts/walk/shots.mjs`) |
| Privacy, data safety, age rating, category and permission answers | `console_answers.md` |
| Notes for the reviewers | `review_notes.txt` |

## Name, subtitle and keywords (Canada)

Name "Ajar: Rent Anything Nearby", subtitle "Tools, cameras and party gear": people search for the thing and for "rent" or "rental", not for a brand they do not know yet. Keywords add rental, equipment, items and Toronto words that the name and subtitle do not hold. No place in the results is promised.

## One app for every role

One app, **Ajar**, on both stores. A signed-in person lands on their home screen (one account lists and rents); staff land on the staff portal after the hub sign-in. The listing speaks to renters and listers only.

## Why it is an app and not a website (Apple guidelines 4.2 and 4.3)

Every screen is native. There is no web view. The app adds alerts with topics the person chooses, the camera for listing, ID and handover photos, a lock with Face ID or a fingerprint, links from emails and texts that open the right screen, and the share sheet. Other Almash apps publish from the same developer account, so the review notes say what Ajar is: a peer-to-peer marketplace for renting everyday items, with its own listings, accounts and brand.

## Content made by members (Apple guideline 1.2)

Listings and new listers are checked before they show. Contact details in messages are hidden. Every listing and rental has a Report button (`/report` in the app), which reaches the team as a lead. Staff can hide a listing and suspend an account. A member can block another on a listing or a rental.
