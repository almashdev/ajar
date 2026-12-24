# Open items, checked against the code on 2026-12-24 (REQ-031)

Every item an older note calls pending, missing, a gap or open, from `docs/almash-port/carmacars-port-log.md`, `parity-gaps.md`, `NEXT.md`, `docs/handoff/BUILD_PLAN.md`, `OPEN_QUESTIONS.md`, `YORENT_PARITY.md`, `SHARED_TODO_AJAR.md`, `docs/owner/requirements.md` and the release notes. Each was looked up in the code first.

State: **was there** (built before, the note was stale), **built now**, **off** (built, waits for the owner's switch), **open** (with the reason), **not here** (belongs to another build).

## Named in the request

| Item | State | Proof |
|---|---|---|
| A replaced tip that was already paid stays cancelled | built now | `db/migrations/0133_tips_etransfer.sql`, `db/tests/99_z133_tips_etransfer.sql` |
| Monthly check-in visits on rentals of 28 days or more | was there | `db/migrations/0086_checkins_lister_steps.sql:87`, `src/features/checkins/RentalCheckin.tsx`, `/staff/checkins`, `src/server/mobile-views/account/rentals.ts` |
| Academy: the live screen in every See it lesson | built now | `scripts/academy-shots.mjs`, `public/academy/*.webp` (24 to 61 KB). They show once the integrator makes the content migration |
| REQ-007 a check fails the build on the owner's name | built now | pages: the SEO audit in `tests/e2e/run.mjs:693`; emails: `emails/check.mjs:19`; the source itself: `tests/lint/owner-rules.test.mjs` |
| REQ-009 holiday promos ahead | built now | `src/lib/holidays-ahead.ts`, Staff > Promo codes. The hub plans campaigns (`hub.promo`); this makes the code that runs |
| REQ-009 backlink tracker | not here | the hub: `hub/db/migrations/0030_growth.sql:22` |
| REQ-009 posting to Instagram, TikTok, Facebook, WhatsApp; ChatGPT profile | open | needs the owner's accounts and sign-ins |
| REQ-017 a test fraud pattern is flagged and its payout blocked | built now | `db/migrations/0136_risk_referrals_holidays.sql:45`, `db/tests/99_z136_risk_referrals.sql` |
| REQ-017 evaluate Sardine | open | a paid outside service: owner decision |
| REQ-020 books page, no Xero | was there | `src/app/staff/accounting/page.tsx:14`, `db/migrations/0058_ledger.sql`; now kept so by `tests/lint/owner-rules.test.mjs` |
| REQ-024 every email has a registry row | was there | `npm run check:registry` in `scripts/check-all.sh`, `db/tests/99_notification_matrix.sql` |
| Gift cards | built now | `db/migrations/0135_gift_cards.sql:18`, `/account/gift-cards`, Staff > Wallets |
| Saved items: price-drop email | was there | `db/migrations/0039_perms_privacy_saved.sql:286`, `src/emails/templates.ts` (`renter_saved_price_drop`) |
| Calendar two-way sync | was there | `db/migrations/0067_ical_map_listers.sql:16` |

## Marketplace improvements

| Item | State | Proof |
|---|---|---|
| Instant book per listing | was there; the renter check is new | `db/migrations/0134_lister_tools.sql:101` (`instant_ok`: checked ID or an earlier finished rental) |
| Reply time and acceptance badges | reply time was there; acceptance is new | `0134_lister_tools.sql:94`, `src/features/listing/answers.ts` |
| Price suggestion for a day, week and month | built now | `0134_lister_tools.sql:75`, `src/features/listing/PriceSuggest.tsx` |
| Copy this listing | built now | `0134_lister_tools.sql:16` |
| Add many items: spreadsheet or photos | built now | `0134_lister_tools.sql:35`, `/account/listings/import` |
| Damage explained from the deposit settings | built now | `src/features/listing/Protection.tsx`, `protection-words.ts` |
| Reminders with a calendar file | the file was there; the emails now link it | `src/app/(site)/account/requests/[id]/page.tsx:64`, `src/emails/templates.ts:13` |
| One-tap extra days on a late return | built now | `0134_lister_tools.sql:132` |
| Earnings by month and a year summary | built now | `0134_lister_tools.sql:110`, `/account/earnings` |

## Found in the older notes

| Item | State | Proof or reason |
|---|---|---|
| Report a bug, Guide me, photo renders, investor portal, disabled-button hints | was there | `db/migrations/0081` to `0084`, `src/features/guide-me/` |
| Renter sent an e-Transfer, Finance records it (3610) | built now | `0133_tips_etransfer.sql:84`, Staff > Money |
| Referral credit (parity gaps, row 100) | off | `0136_risk_referrals_holidays.sql:103`. It gives money away: the owner turns on `referral_on` |
| Partner desk for referrals | open | needs the owner's partner terms and rates |
| Finance bank import and matching (3480) | open | needs a sample export from the bank account in use |
| Drawn e-signature pad, place and ID name check (REQ-186) | open | terms are signed by typed name, which works; the pad is a kit piece and best built once for every brand |
| Lister agreement | open | needs the owner's text |
| Design kit guard (REQ-001, REQ-151) | open | kit |
| Arabic (open question 5) | open | needs a translator the owner accepts; every string is in one table |
| Site sounds, browser push | open | kit |
| Admin connector read tools | open | no connector on Ajar yet; best shared through the hub |
| AI agents per role (REQ-021) | open | the hub; the setup is chosen with the owner |
| Store apps live (REQ-005), go-live steps (REQ-006), card processor (REQ-012) | open | owner accounts: `docs/handoff/OWNER_STEPS.md` |
| US places for sourcing | not wanted now | owner, 2026-12-24 |
| Interviews, townhall, in-site calls, hiring | not here | the hub |
| `SHARED_TODO_AJAR.md` 1 to 7 | open | kit or platform repo items; the local workarounds are in place |

## Faults found on the way, fixed

- Purchases, sales and carts could not start while cards are off: they asked the card provider first (`src/server/actions/sponsored.ts`, `sale.ts`, `cart.ts`).
- Finance saw Hold and Lift the hold on a payout, but the function behind the button refused Finance.
- The prize game could open over the payment page and cover the Pay button (`src/features/games/GameGate.tsx`).
- About 110 form fields across the site had no field style (thin grey boxes, 24 px high): one rule in `src/app/ajar.css`.
- The Report a bug button in the staff header broke its words in the middle.

## Known limit

A rental paid by e-Transfer has no card on file, so no deposit hold and no card charge for extra days. The deposit then has to be agreed by hand.
