# 0141 The Live map, and a way out for a payout that does not go (REQ-112, REQ-088)

- **Live map** (kit 0.54.0, `@almash/kit/live-map`): Visitors opens with a street map of who is on the site now, today and in the last 7 days, with leads, rentals and sales. For Admin, Support and Marketing; a person whose visitor desk an Admin closed does not get it, and a pin links only to a page the role opens. The hub reads the same map on its signed route for its Admins. The app draws the street map once a build carries `@maplibre/maplibre-react-native`, and dots before that.
- A visit keeps the town and a point about 1 km wide, never an address, and goes after 8 days (the `live_map` job). No bots, no staff browsers, no private pages.
- **Payouts**: until now no screen could cancel a payout, and one that Airwallex did not approve had no way back. Payout approvals lists every payout that did not go. An Admin releases it or cancels it. One that was tried is cancelled only with the tick that Airwallex has no transfer with its request id; one that was not approved needs the tick that the transfer was cancelled there. Both ticks are in the audit log. A cancel takes back the payout in the ledger.
- Closing an e-Transfer to do no longer marks a payout as sent when Airwallex may have it. A payout that was on hold and is released is asked for again.

Tests: `db/tests/99_zzzzz_live_map.sql`, `db/tests/99_payouts_way_out.sql`, `src/features/staff/live-map.test.ts`.
