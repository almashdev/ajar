# 0154: Account set-up is finished by the owner of the address

- Request: REQ-114, REQ-031.
- What: when the owner of an email address confirms an account for the first time, the account's settings start afresh, in one transaction and in one function, `app.account_owner_setup`. It serves the sign-in link, the reset link, the confirm link pressed while signed out, the Almash login and a business claim. A confirmed account keeps everything. Signed in to that same account, the confirm link keeps everything.
- The confirm link opens a page with a button. Opening it changes nothing; the button confirms. Signed out, the next step is choosing a password. The app does the same.
- Payout bank details are taken once the email is confirmed.
- Setting `almash_login_button` (Admin, Settings, Verification and approval): the Almash button on the sign-in page, off to start. The hub has no answer that a brand can read for "the login is on here", so an Admin turns the button on after the hub switch. `/account/almash/start` works either way.
- Where: `db/migrations/0154_account_setup_by_owner.sql`, `src/server/actions/auth.ts` (`confirmEmail`), the pages `/verify-email`, `/update-password` and `/sign-in`, `src/server/mobile-views/public/auth.ts`.
- Test: `db/tests/99_z154_account_setup.sql`, the confirm link steps in `tests/e2e/run.mjs`, the button in `tests/browser/public.spec.ts`.
- Undo: the previous image runs on this database as it is. A new migration with the earlier function texts undoes the rules.

## Decision per table

| Table | At set-up |
|---|---|
| `account` | Cleared: password, phone, place, bio, lister status, type, answers and rental terms, birthday, news and saved-item emails, refund choice (back to card). Kept: name, email, currency, fees set by an Admin, referral code. |
| `account_session`, `account_token` | Sessions and unused links end. |
| `push_device`, `push_outbox`, `push_pref` | Removed (website and app phones). |
| `text_outbox` | Waiting texts are dropped. |
| `payout_bank`, `payout` | The bank account is no longer current; a payout not yet sent loses its approval. Payout rows stay. |
| `connect_account`, `payment_customer` | Removed. An older payment that settles later keeps no card. |
| `subscription` | Ends at the end of its paid period. A plan given by the team stays. |
| `id_check` | Not valid any more; pictures leave at the normal keeping period. |
| `shop` | Words, pictures, own domain and the store switch are cleared. The handle and the name stay. |
| `notify_pref`, `notify_setting`, `saved_listing` | Removed. |
| `listing_ical` | Calendar links end. |
| `privacy_request`, `account_deletion_request` | Open ones are withdrawn; a data download link ends. |
| `listing` and its tools (`checklist`, `price_rule`, `closed_day`, `ship_profile`, `listing_feature`, `promo_campaign`, `company_listing`) | Kept with the listing. |
| `rent_request`, `sale_order`, `cart_checkout`, `quote_request`, `quote_invite`, `quote_reply`, `item_ask`, `ask_chain`, messages, `sale_message`, `review`, `renter_review`, `tip`, `checkin_photo`, `catalog_item` | Kept: records. A rental under way gives Support a To do. |
| `payment`, `payment_request`, `purchase`, `wallet_entry`, `gift_card`, `reward_redeem`, `ad_ledger`, `lister_fee_due`, `journal_line` | Kept: money records and the balance. |
| `document`, `sign_request`, `audit_log`, `lead`, `account_update`, `notify_digest_item` | Kept: records, and messages to the address itself. |
| `company`, `company_member`, `company_invite` | Kept: making a company needs a confirmed email and an invite goes to the address. |
| `source_business` | Kept: Ajar's own data. A business account Ajar prepared, never signed in to, keeps all its settings. |
| `referral`, `guide_me_pref`, `guide_me_run`, `phone_thread`, `act_as` | Kept: no access and no contact detail of the account. |

Ajar has no passkeys, no two-step codes and no connected outside sign-ins for customers, and no API tokens beyond the calendar links.
