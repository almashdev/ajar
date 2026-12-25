# Tidier account hand-over, sign-in options, and invitations to shops made ready

- Request: REQ-031, REQ-105, REQ-114 (Almash).
- Accounts: one shared step, `app.account_hand_over`, for a confirm link, a sign-in link, the Almash login and a shop's claim: the owner of an address starts with a clean account and chooses a password. A bank account is added after the address is confirmed.
- Links in emails open a page with a button; the button does the work (`/verify-email`, `/sign-in/link`, the investor link). The app shows the same pages.
- "Continue with your Almash account" is an Admin setting, `almash_login_on`, off by default.
- Live mode: the image sets `APP_ENV=production`. A service without its keys is off, or keeps its last saved values: cards off means the e-Transfer steps, exchange rates come from the bank only, Search Console and phone alerts wait. Public forms and sign-in work without the robot check keys, for requests from our own pages. `tests/lint/live-adapters.test.mjs` checks each service.
- Shop invitations stay off. Each one names who sends it, our mailing address, an address for questions and a one-press unsubscribe. It goes only to an address the shop's own page shows, when that page has no note against it, once per address. The number a day starts at `invite_warm_start` and doubles every `invite_warm_days` days up to `invite_daily_cap`. It stops by itself after one complaint, or more than 3 returned in the last 100. Staff > Rental businesses shows sent, opened, claimed, returned, unwanted and unsubscribed.
- `/api/webhooks/ses` takes the bounce and complaint reports of Amazon SES (`SES_EVENTS_TOPIC_ARN`). Invitations wait until it is connected.
- The mailing address (Settings) is printed in the footer of the site, the terms, the privacy policy and every Ajar email once it is written.
- Website prices of a dollar or less are cleared, except linen, party things and kitchenware. Shops in Prince Edward Island are read again.

Test: `db/tests/99_z154_trust_invites.sql`, `src/lib/own-page.test.ts`, `tests/lint/live-adapters.test.mjs`, the hand-over, invitation and live mode steps of `tests/e2e`.

Undo: turn the settings off. The clean-up of prices is not undone; the next read of a site fills them again.
