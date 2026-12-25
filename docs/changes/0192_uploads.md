# Many photos at once, sent while the person carries on (REQ-112)

- Before: most places took one photo at a time, some opened only the camera, and the person waited on the page for each one.
- Now: every place for photos takes many from the phone's library, or one from the camera, on the website and in the app. They are sent in the background, also after the person opens another page, closes the page or loses the connection. One line at the bottom says what is still on its way and what needs the person.
- Listings, sets of photos that become drafts, pickup and return checks, monthly check-in visits and evidence for a charge take many. A logo, a banner, a stock photo, a file for renters and the two ID images stay one by design, and no longer make the person wait.
- A check, a visit or an ID that is finished while photos are on their way is sent by itself when the last one is in. The database still refuses each of them without its photos, so none counts as finished early.
- Each file has a key made on the device. The same key stores nothing twice, and the key belongs to the account: another account with the same key gets nothing of it. Listing photos keep the order in which they were picked.
- ID images are held in memory only. Signing out, or another person signing in, removes what is left on the device.

SQL: the kit's `uploads` template (the record of keys, kept for a short time), `app.upload_known`, `listing_photo.picked` and the order of photos. New routes: `/api/finish`; the upload routes take the key. Older versions of the app work as before: they send one photo at a time with no key. The app part has no new native module and reaches people with the next store build. Tests: `db/tests/99_zzzzzzzzzzzzzzzzzz_uploads.sql`, `tests/e2e/run.mjs`, `tests/browser/uploads.spec.ts`. Undo: put the previous site version back; the table and the column may stay.
