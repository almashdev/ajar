# Ajar store listing

The text lives in `apps/ajar/store` (one file a field, in the layout the stores' upload tools use) and is checked against each store's limits on every push (`node apps/ajar/scripts/check-app.mjs`). It was written for Ajar; nothing is copied from another brand.

| Field | App Store (`apps/ajar/store/ios/en-CA`) | Google Play (`apps/ajar/store/android/en-CA`) |
|---|---|---|
| Name | `name.txt`: Ajar (30 max) | `title.txt`: Ajar: rent anything nearby (30 max) |
| Subtitle or short description | `subtitle.txt`: Rent anything from neighbours (30 max) | `short_description.txt` (80 max) |
| Description | `description.txt` (4000 max) | `full_description.txt` (4000 max) |
| Keywords | `keywords.txt` (100 max, no spaces after commas) | none |
| Promotional text | `promotional_text.txt` (170 max) | none |
| What is new | `release_notes.txt` | `changelogs/1.txt` (500 max) |
| Links | `support_url.txt`, `marketing_url.txt`, `privacy_url.txt` | set in the console: the same three pages |
| Graphics | Icon from `assets/icon-only.png` | `play-icon-512.png`, `feature-graphic.png` |

Category: Shopping (primary), Lifestyle (secondary). Age rating: 4+ on the App Store, Everyone on Google Play. Price: free. Countries: Canada first.

## One app for every role

One app, **Ajar**, on both stores. A signed-in person lands on their account (one account lists and rents); staff land on the staff portal after the hub sign-in. The listing speaks to renters and listers only.

## Native value (Apple guideline 4.2 and 4.3)

The app is not a bare web view: alerts through the phone's notification service with topics the person chooses; the phone's camera for listing photos (and for ID and handover photos when those releases ship); Face ID, Touch ID or fingerprint unlock; universal links and app links from emails and texts; the share sheet on listings; haptics; a bundled offline screen. Other Almash apps publish from the same developer account, so the review notes below say what Ajar is and how it differs: a peer-to-peer marketplace for renting everyday items, with its own listings, accounts and brand.

## Privacy answers (both stores)

| Data | Collected | Why |
|---|---|---|
| Name, email, phone | Yes, linked to the person | Account, rent requests, support |
| Photos | Yes | Listing photos the person adds |
| Messages | Yes | Messages between renter and lister, through Ajar |
| Coarse location | Optional | Rentals near you |
| Device token | Yes | Alerts the person turned on |
| Usage data | Yes, not linked to identity | First-party page counts; no third-party trackers, no advertising id |
| Payment details | From the payments release | Handled by the payment provider; Ajar stores no card numbers |

Tracking across other companies' apps and sites: none. Account deletion: in the app, My profile, Delete my account (done within 30 days).

## Screenshots (to capture from the live site inside the app frame)

Sizes: iPhone 6.9 inch (1320 x 2868), iPad 13 inch only if the iPad build is offered, Android phone (1080 x 1920 or taller). Five screens, each with a short caption:

1. Browse by category near you. Caption: "Rent what you need from people nearby."
2. A listing with photos, price per day and the request form. Caption: "Pick your dates. Nothing is charged to ask."
3. List an item: the one page form with camera photos. Caption: "List your things in a few minutes."
4. A rent request with accept and decline. Caption: "Answer requests with one tap."
5. Alerts and app lock on the profile. Caption: "Alerts and face unlock, on your phone."

## Review notes (paste into both stores)

> Ajar is a peer-to-peer marketplace in Ontario, Canada for renting everyday items (tools, cameras, camping and party gear) between neighbours. People list items, others send rent requests with dates, and the lister answers. Rentals are real-world services, so in-app purchase does not apply.
>
> Native features to try: alerts (My profile, Alerts on this phone, Turn alerts on, Send a test alert); the camera when adding a listing photo; face or fingerprint unlock (My profile, App lock); the share sheet on any listing; account deletion (My profile, Delete my account).
>
> A demo account is in the sign-in fields below.

Before submitting: create the demo account on the live site with one published sample listing and one rent request, and put its password in the stores' sign-in fields, never in this file. Export compliance (App Store): the app uses only standard HTTPS, so the exemption applies (the build sets `ITSAppUsesNonExemptEncryption` to false).
