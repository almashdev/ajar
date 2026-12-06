# Ajar build plan

Five releases. R1 is a deployable MVP: listers list items, renters send rent requests, with SEO, first-party analytics, email, the shared phone line and hub SSO. R1A ships the iOS and Android apps. R2 makes rentals bookable and paid with deposits and lister payouts. R3 is the trust and safety release. R4 grows supply and search. R5 adds channels, partners and the long tail.

| Release | Goal | Size |
|---|---|---|
| R1 | Platform base, accounts, listings, rent requests, leads, signals, email, phone, SEO, hub contract | XL |
| R1A | iOS and Android apps (owner rule): the CarmaCars store app copied and branded Ajar | M |
| R2 | Offers and instant book, availability calendar, Stripe card on file, deposit holds, Connect payouts, rental terms, lister and renter portals | XL |
| R3 | Trust and safety: ID verification, risk panel, handover photos, condition reports, claims and disputes, two-way reviews, live chat and AI answers | L |
| R4 | Supply and search growth: lister onboarding, photo studio, programmatic pages, Arabic and English, pricing options, statements, partners | L |
| R5 | Channels, aggregators, protection products, field staff, debits, investor (off) | M |

## How to read this plan

- Every feature is named by its row in the Almash repo's `docs/spec/carmacars-inventory.md` as "Row name (section)". The full list at the end walks the whole inventory column for this business: every row not marked N is placed in a release, given to the hub or infra, or skipped with a reason.
- CarmaCars paths use the inventory's short forms, all inside the attached read-only CarmaCars repo: `mig` = `supabase/migrations/` (open the file whose name starts with the number), `f/` = `web/src/features/`, `s/` = `web/src/server/`, `sa/` = `web/src/server/actions/`, `i/` = `web/src/integrations/`, `l/` = `web/src/lib/`, `api/` = `web/src/app/api/`, `wf/` = `.github/workflows/`, `ch/` = `docs/changes/`. Email codes are rows of `emails/catalogue.json`.
- Port rule for every row: CLAUDE.md "Copy from CarmaCars first". Where the kit already has the piece (the note says so), use the kit and port only what is missing.
- Feature parity target: `YORENT_PARITY.md` (features only; never copy Yo!Rent's code, text or design). Its new builds (`YP-nn`) are listed in the release sections below, each with acceptance.
- Each release is one branch, one combined CI run, one deploy. A release is done when its acceptance list passes on the live site and `docs/KNOWLEDGE_BASE.md` and `docs/releases/` are updated.
- Sizes: S (under a day of agent work), M (1 to 2 days), L (3 to 5 days), XL (a week or more). Ported migrations are counted roughly.
- If a SHARED_TODO item (Almash repo `docs/handoff/SHARED_TODO.md`) is not in the kit yet when a release needs it, port it locally under `src/lib/<module>-local/` and keep going.

## Before R1: existing repo check (first hour of the first session)

No existing Ajar repo was provided (`EXISTING.md`): Ajar is built new from CarmaCars and the kit. Start at `0001_platform.sql`. If an old Ajar site or data turns up, list it in `docs/KNOWLEDGE_BASE.md`, keep its URLs (301 any that move) and move its data by the hub spec section 12 cutovers before R1 ships.

## R1: listings and rent requests (XL)

- **Branded email theme** (CLAUDE.md, "Email branding"): every email in this business's own brand from the first send.

- **About page explains the name** (see CLAUDE.md, "The name"): the Arabic root of rent (إيجار) and the English "a door left ajar". Acceptance: /about shows both meanings; the footer tagline uses the short version.

Features (inventory rows):
- Platform, security, CI, SEO, email, signals, leads, to-dos and the hub contract exactly as listed in the R1 table at the end (the common platform set), with `orders.kind = rental`.
- Accounts from day one: Email + password sign-in, Password links, One confirmation email, Sessions and edge refresh, Self profile, After-sign-in routing (6). One account can be lister and renter (Person roles (4) with `lister`, `renter`).
- Supply: Supplier application (21) as "Become a lister", Add items (21) as quick add, Listing pipeline (21): submitted, auto checks, published by itself or sent to review, photos needed; Fleet signature (1) rebuilds category and city pages; Photos stuck in processing (29); Upload hardening (5) with resize on upload; Address autofill (8) for the pickup area (area shown, exact address never public).
- Demand: Catalogue listing (14) by category and city, Item page (14) as listing page, Request to book (16) as rent request (dates, message; no payment yet), My request page (14), Per-item search copy (13).
- Phone (shared line): Caller matching (10) through `customers/lookup?phone=` covering listers and renters, Notes box (10), Call helper (10) Ajar tab, Missed-call handling (10), Call and Text buttons (10), Number masking (10), Lead hold (10), Calls first (10).
- Brand kit (8): A inside a jar logo direction (was E, REQ-025) as vectors for emails, PDFs and OG images.

CarmaCars files to copy: everything in the common R1 set (the R1 table at the end lists it: `f/capture`, `f/sales-leads`, `f/visitors`, `f/alerts`, `f/unanswered`, `f/activity`, `f/legal`, `emails/*` builder, components), plus `/sign-in`, `/create-account`, `l/auth/*`, `sa/auth.ts`, `s/auth-links.ts`, `s/after-sign-in.ts`, `s/self-profile.ts`, `/list-your-car/apply` (as `/become-a-lister`), `sa/apply.ts`, `f/listing`, `s/listing-worker.ts`, `api/jobs/listing`, `api/listing/upload`, `l/file-sniff.ts`, `f/fleet` (list and filters), `f/listing-page`, `f/booking` (request form), `s/request.ts`, `/my-request`, `l/edge/fleet-sig.ts`, `f/addresses`, `api/address`. Migrations: the common R1 set plus `0016_request_to_book`, `0022` (application), `0032_pipeline_documents` (listing part), `0036` sign-in, `0045` one confirmation, `0070_listing_no_roadblocks`, `0090_contact_capture`, `0432_more_listing_photos`, `0521_listing_steps_photos`, `0566_listing_photos_any_order`, `0812` self profile, `2120` Canadian addresses, `2372`/`2450` photos stuck.

Emails: `renter_account_created` to `account_created`, `account_password_reset`, `account_sign_in_link`, `renter_request_received` to `rent_request_received`, `renter_request_declined` to `rent_request_declined`, `renter_request_needs_info`, `owner_application_received` to `lister_welcome`, `owner_vehicle_listed` to `listing_published`, `staff_listing_ready_for_review`, `staff_booking_request_new` to `staff_rent_request_new`, `staff_request_waiting`, the site health emails. A new email `lister_rent_request_new` tells the lister (port the shape of `owner_new_booking`).

What changes for Ajar: categories table (OPEN_QUESTIONS 1 defaults) instead of makes and models; listing fields: title, category, condition, photos, price per day, pickup area, rules; no VIN, plates, km or fuel; rent request goes to the lister and to the staff queue; lister answers accept or decline from email or the account page in R1 (payment arrives in R2, so an accepted request in R1 is confirmed by staff by hand and marked "payment by link"); every listing page carries Product JSON-LD with an offer; listings without photos are never published.

Acceptance (live site):
1. A new account lists an item with 3 photos from a phone; it publishes by itself when the auto checks pass, appears on its category and city pages, in the sitemap and in the IndexNow log within the tick.
2. Another account sends a rent request; the lister gets `lister_rent_request_new`, staff see it in the queue and the hub sees one `rental` order with `status_group = new`.
3. A visitor's phone and email are never shown to the other side (DB test on the views both portals read).
4. Hub SSO, contract test, shared-line caller match for a renter and a lister, unassigned lead alert, SEO audit, Lighthouse at 375 px, unsubscribe one click: all as in the common R1 list.
5. A 25 MB upload, a renamed `.exe` and an image with the wrong extension are refused with plain messages.

**Yo!Rent parity: new builds in R1** (spec in `YORENT_PARITY.md`; no Yo!Rent code, text or design).

- YP-01 Configurable vendor registration page. Admin chooses which fields "Become a lister" asks (business name, phone, tax number, categories, bio, ID) per lister type, as a settings list; answers stored on the lister profile. Acceptance: Admin adds a required field "Business number" for the lister type "business"; the next application cannot be sent without it and shows the answer on the lister profile; a field set to hidden disappears from the form and from new profiles.
- YP-02 Verification and approval switches. Settings: require a verified email before a listing can be saved as published; require Admin approval of new lister profiles; require Admin approval of new listings (each on or off, per category). Default: email verified required, profile approval on, listing approval off once the lister has 1 approved listing. Acceptance: With profile approval on, a new lister cannot publish until Admin approves (DB test on the publish function); with it off, the first listing publishes by itself when the auto checks pass; an unverified email cannot publish in either mode.
- YP-03 Single-page listing form. Quick add is one page with sections (basics, photos, price, availability, rules, pickup area), autosave as a draft, a missing-fields list beside Publish, and an alt-text field per photo that defaults to the title plus the photo order. Acceptance: A listing is created from a phone in one page without leaving it; reload keeps the draft; Publish names each missing field; a published photo without alt text fails the SEO audit.
- YP-04 Grid and list views, sort options. The listing pages offer grid or list (remembered in the browser) and sort by newest, price low to high and high to low. Acceptance: Switching to list view keeps filters and page; each sort orders the first page correctly (e2e on 20 seeded listings); the view choice survives a reload.

## R1A: iOS and Android apps (M)

Owner decision 2026-11-13: every business gets real iOS and Android apps. Copy the CarmaCars store app; do not write a new shell. The "Store app (Capacitor) (27)" row and "Native app links (6)" move here from R5; the native part of "Web push + native push (9)" and "Customer push topics (9)" are pulled forward.

Files: `apps/carmacars/` (whole folder: `capacitor.config.ts`, `www/`, `assets/`, `store/ios`, `store/android`, `scripts/{gen-assets,native-setup,check-app}.mjs`, `scripts/ios-project.rb`), `wf/apps.yml`, `docs/apps/{publish,store-listing}.md`, `web/src/lib/native/{bridge,shell,camera}.ts` with tests, `api/app-links/{apple,android}`, `l/push/fcm.ts`. Migrations: `0390_native_apps`, `0391`, `0300_push_notifications`, `0463_customer_push_topics`.

What changes for Ajar: `apps/ajar/`, app name "Ajar", bundle and package id `rent.ajar.app`; Ajar icon, splash and status bar from the brand kit (right-to-left ready for R4); universal links and app links for `ajar.rent` (listing, rent request, rental, messages, account); push topics: rent request received (listers), offer ready, booking confirmed, pickup and return reminders, new message, payout sent; native camera for listing photos (and in R3 for ID and handover photos); share sheet on listing pages; biometric unlock. Store listing copy and screenshots written for Ajar (rent anything near you, list your things and earn). Developer account: Almash Corp's (OPEN_QUESTIONS 6); other Almash apps publish from the same account, so Apple guideline 4.3 native value is required.

Acceptance: 1. `wf/apps.yml` builds signed iOS and Android artefacts in CI from `apps/ajar`. 2. A listing link opens the app when installed and the site when not. 3. A test "rent request received" push reaches a test device and opens that request. 4. A listing photo taken in the app is saved to the listing. 5. Both store listings are submitted with Ajar copy and screenshots; no other brand's name appears.

## R2: bookable, paid, protected rentals (XL)

Features: One offer per request (16) as lister accepts or counter-offers, Choices drive charges (16), Offer expiry (16), Instant book (16), Book it now (16), Booked when accepted (16), Drafts (16), Manual rentals (16), Placeholders and conflicting dates (16), Calendar (16) availability per listing, Bookings > Now (16), Booking page (16), Renter walkthrough (16), Cancellation tiers (16), Pricing: rate cards (16), Tax rules (16), Secondary contact (16); Status flows (4) for rentals; Stripe payments, Pay links, One card charge, Sign and pay on one page, Card payments outside, Manual payments, Payments view, Credit card required, Deposit holds, Refunds and disputes, Balance overdue chase, Dev fake payments (17); Payouts (22) via Stripe Connect Express, Booking split (22), Reconciliation, Customer invoices, Fee audit (22); Owner fee privacy (5); In-house e-signature, Sign links, Agreement generation as rental terms per booking, Paper signature fallback, Document store, Forms drafts (18); Customer portal and Supplier portal (7) as one account with My rentals and My listings; Google OAuth sign-in (6); Owner trip-complete email (9); Transactional texts, Call lanes, Email the customer from the portal (10) plus renter and lister messaging with contact masking (new); Staff digests, Reminders, ICS, Booking moments, One alert per booking moment (9); Auto leads, Bulk assignment, Whole person, Person timeline, Sales dashboard, No credit for support, Request-failure follow-up (12); Signed file links, View-as, Approval guards, In-window access, Forced terms, Account deletion, Limited views (5); PDF, export, bookings search (8); Data health (3); Expired holds fallback (29); Guided actions, Approvals, View-as and portals list (26).

Files: `f/offers`, `s/book-now.ts`, `f/calendar`, `f/bookings-now`, `f/booking-page`, `f/booking-sections`, `f/walkthrough`, `f/rates`, `s/pay-card.ts`, `s/paylink.ts`, `s/pay-token.ts`, `s/stripe-events.ts`, `s/deposit-auto.ts`, `api/jobs/deposits`, `f/money`, `s/money-steps.ts`, `sa/manual-records.ts`, `/admin/payouts`, `f/signing`, `s/signing/*`, `s/agreements/*`, `s/sign-requests.ts`, `f/documents`, `s/files.ts`, `i/storage/sign.ts`, `s/pdf-jobs.ts`, `f/portal`, `f/owner`, `web/src/app/{account,owner}/*`, `f/messages`, `s/oauth-sign-in.ts`. Migrations: `0003_pricing`, `0007` (split), `0011_status_flows`, `0019_booking_app`, `0129_offers_and_rentals`, `0154`, `0177_one_offer_per_request`, `0185`, `0186`, `0196`, `0198`, `0230`, `0241_non_refundable_week_ahead`, `0250`, `0260`, `0261_deposit_pickup_day`, `0262_debit_deposit`, `0283_placeholder_bookings`, `0284_conflicting_dates`, `0330_bookings_now`, `0430`, `0502`, `0540`, `0541_deposit_holds_stay`, `0680`, `0720`, `0721`, `0741`, `0750`, `1304_r35a_instant_book`, `2430_r40_book_now_choice`, `2620`, `2650_r42_extended_auth`.

Emails: `renter_offer_*` (rent_offer_*), `renter_booking_confirmed`, `renter_booking_reminder`, `renter_booking_cancelled`, `renter_booking_cancelled_by_us`, `renter_pickup_details`, `renter_pickup_soon`, `renter_return_due`, `renter_return_reminder`, `renter_agreement_ready`, `renter_agreement_signed`, `renter_payment_receipt`, `renter_payment_failed`, `renter_deposit_declined`, `renter_deposit_released`, `renter_refund_issued`, `renter_balance_overdue`, `renter_rental_started`, `renter_staff_message`, `owner_new_booking` (lister_booking_new), `owner_booking_confirmed`, `owner_booking_changed`, `owner_trip_completed` (lister_rental_completed), `owner_payout_sent` (lister_payout_sent), `owner_bank_details_changed` (payout account changed), `staff_payment_failed`, `staff_payouts_due`, `staff_dispute_opened`, `staff_cancellation_received`, `staff_approval_needed`, `staff_digest_*` per Ajar role.

What changes: fees from settings (OPEN_QUESTIONS 2): renter service fee and lister commission, split per rental; deposit hold amount per category, placed at pickup morning like CarmaCars, never captured to payout; payouts via Stripe Connect Express (new code, SHARED_TODO payments) after the return window; contact masking until booked; one calendar per listing, lister blocks dates; rental statuses: requested, offered, accepted, signed, paid, active, returned, closed, cancelled, disputed.

Acceptance:
1. Renter requests, lister counter-offers, renter accepts, signs the rental terms and pays with a test card on one page; dates block on the listing calendar; a second request for the same dates shows the conflict.
2. Instant book works only for a listing with it on and a verified repeat renter.
3. A deposit hold is placed the morning of pickup, stays a hold, and is released by Finance after return; an expired extended hold falls back to a normal hold.
4. After return and the window, the lister's Connect account receives the payout minus the commission; the lister never sees the renter-side fee line (DB test).
5. Messages between renter and lister never show a phone or email before booking (filter test).
6. Stripe wrong-signature webhook 400; replayed event applies once; refund above the limit needs Admin.

**Yo!Rent parity: new builds in R2** (spec in `YORENT_PARITY.md`; no Yo!Rent code, text or design).

- YP-05 Vendor shop page. A public page per lister (`/shop/<name>`): logo, banner, bio, area, response time, listings, reviews and a map pin of the area; the lister edits it from their account. Single-vendor store mode is one lister with the site hidden behind it (off by default). Acceptance: A lister with 3 listings has a shop page listing exactly those 3, in the sitemap with Organization JSON-LD; a paused listing disappears from it; the page never shows the lister's phone, email or exact address.
- YP-06 Commission per category. A commission table: percent per category with an optional per-lister override and a minimum; applied at payout on the rental subtotal; renter fee stays separate; the lister sees their own rate, the renter never sees it. Acceptance: Camping 8 percent and tools 12 percent: one rental in each pays the lister the subtotal minus 8 and 12 percent to the cent; an override of 5 percent on one lister applies only to that lister; changing a rate does not change paid rentals (DB test).
- YP-07 Payout rules and vendor balance. Settings: minimum withdrawal balance and minimum days between withdrawals. A lister balance ledger shows pending (before the return window), available, withdrawn; the lister requests a withdrawal (or automatic payout is on); Finance sees the queue. Acceptance: With a minimum of 50 dollars, a withdrawal request for 30 is refused with the reason; a second request inside the interval is refused; after the return window a rental moves from pending to available; the ledger totals equal Stripe transfers (reconciliation test).
- YP-08 Hourly rentals and time slots. A listing may rent by the hour: slot length and opening hours per weekday, hourly rate beside the daily rate, booking picks a start time and hours, the calendar shows slots; mixing hourly and daily on one listing is a setting. Acceptance: An hourly listing with hours 09:00 to 18:00 offers only free slots; booking 10:00 to 13:00 blocks them for others; a daily request on an hourly-only listing is refused; price equals hours times the hourly rate, capped by the daily rate when the setting is on.
- YP-09 Closed days (holiday module). Lister or Admin marks non-operating days (a date, a range or a weekly day) for a shop or a listing; pickups and returns cannot fall on them and the rental charge skips them when the setting says so. Acceptance: A rental from Friday to Monday with Sunday closed is charged for 3 days when "skip closed days" is on and 4 when off; a pickup on a closed day is refused with the next open day offered.
- YP-10 Units per listing and stock alerts. A listing may have a quantity of identical units; availability is the count of free units per date; a low-units alert notifies the lister at a threshold they set. Acceptance: A listing with 3 units accepts 3 overlapping rentals and refuses the 4th for those dates; blocking 1 unit leaves 2; dropping to the threshold sends one alert, not one per booking.
- YP-11 Listing attachments. A lister attaches PDFs or images (manual, guide, size chart) to a listing; shown as downloads on the listing page; size and type checked from the bytes. Acceptance: A 3 MB PDF attaches and downloads from the listing page; a renamed `.exe` and a 25 MB file are refused with plain messages; the file key is built by the server.
- YP-12 Category attributes and filters. Admin defines attributes per category (text, number, choice, yes or no) with "use as filter"; they appear in the listing form and as filters in search. Acceptance: Admin adds "Brand" (choice) to cameras; a camera listing must fill it; the cameras page shows a Brand filter whose counts match; a category without the attribute shows no such filter.
- YP-13 Search with map and distance sorting. A search page with a map beside the list: pins for the area of each listing (never the exact address), the list follows the map bounds, sort by distance from a typed place or the browser location; Maps SKUs under the daily caps. Acceptance: Moving the map changes the list to listings inside the bounds; a pin shows the area centre only (DB test: public views hold no exact address); sorting by distance orders three seeded listings correctly; the daily Maps cap setting stops new map loads and shows the list only.
- YP-14 Reviews on completed rentals. After a rental closes, the renter can rate (1 to 5) and write about the listing and lister; the lister can reply once; reviews show on the listing and shop page with markup only for real reviews. Two-way publish-after-both rules arrive in R3. Acceptance: A review is accepted only from the renter of a closed rental, once; the lister reply shows under it; AggregateRating appears on the listing only after the setting's minimum number of real reviews.
- YP-15 Lister rental terms. A lister writes their own rental terms (text blocks from a template, e.g. cancellation notes, usage rules, damage rules); the renter signs the platform terms plus those on the one signing page. Acceptance: The signed PDF holds the platform terms and the lister's terms as of signing; editing the terms later does not change signed rentals; platform terms cannot be overridden by lister text (the platform clauses are fixed blocks).
- YP-16 Admin acts as a lister (audited). Admin (not other staff) opens a lister's account in act-as mode to help with onboarding: a banner shows who is acting, every change is audited with the admin as actor, and money, payout and password settings are read-only in this mode. Acceptance: Admin edits a lister's listing in act-as mode; the audit row names the admin and the lister; changing the payout account is refused in act-as mode; the lister gets no notification of read-only views.
- YP-17 Admin content pages, blog, FAQ and navigation. Admin edits custom pages, blog posts, FAQ entries and the header and footer links in the database (title, slug, body in simple blocks, meta title and description, publish date, social image); pages are in the sitemap and pass the SEO audit. Acceptance: A new blog post published at 10:00 is in the sitemap and IndexNow log within the tick; a page without a meta description cannot be published; a footer link added in Admin shows on every page; the FAQ page emits FAQPage JSON-LD only for published answers.

**R2 status (2026-11-15, built and checked locally):** Done: offers and instant book, choices drive charges, offer expiry, Book it now, booked when accepted, drafts, manual rentals (confirm by hand), placeholders (holds) and conflicting dates, calendar, booking page, cancellation tiers, rate cards and tax rules, status flows; Stripe pay links, one card charge, sign and pay on one page, manual payments, payments view, deposit holds with the expired-hold fallback, refunds (second Admin above the Finance limit) and disputes, balance overdue chase, fake payments; payouts via Connect Express, booking split, owner fee privacy; in-house e-signature, sign links, rental terms per rental, document store, signed file links; one account with My rentals and My listings; transactional texts for urgent notices, account updates, contact masking; staff digest, reminders, ICS, one notice per booking moment; view-as (act as a member, audited), approval guards, account deletion; export and bookings search; approvals page; YP-05 to YP-17. Moved, with the reason in `docs/releases/r2.md` "Not in R2": Google sign-in for members, customer invoices, reconciliation and fee audit pages, paper signature (never: electronic only), renter walkthrough, Bookings > Now board, secondary contact, auto leads and the sales dashboard.

## R3: trust and safety (L)

**R3 status (2026-11-15, building):** owner rules first: Ajar is the marketplace (0032), fees on both ends per category and per lister (0033), featured and promoted listings (YP-29, YP-34, 0035), listers' own stores on a subdomain or their own domain with a monthly plan (0036), lister plans (YP-23, 0037); team access per area (YP-18), privacy requests (YP-19) and saved listings (YP-22) (0039); pickup and return checks with checklists (YP-20), unit codes and QR labels (YP-21), claims from the deposit hold, late returns and two-way reviews (0041). The master catalog (YP-24), quote requests (YP-25), price rules by dates, weekdays and lead time within a cap and a floor (YP-26, with Lead-time pricing and Price limits), compare (YP-27), and collections, home slides and suggestions (YP-28) (0043). Reports with a spreadsheet export (YP-30), monthly payments (YP-31), pay at pickup (YP-32) and the renter wallet (YP-33) (0045). Prices in the lister's currency with daily rates (YP-35) and checkout steps (YP-38) (0047). Rent plus sell with clearance and a return window, and search on base prices (YP-36, 0049). One checkout for rentals from several listers (YP-37, 0051). Accounting sync to the books (YP-39, 0053). Delivery by distance and shipping profiles (YP-40, 0054). The home page for each visitor (YP-41, 0056). Owner, same day: every YORENT_PARITY row is built now regardless of its R3, R4 or R5 label; the open rows are listed in `docs/releases/r3.md`. Since then: accounting moved into Ajar (in-house ledger, 0058), business accounts (YP-42, 0060), ID checks with a 90-day image removal (0062); add-ons with hour to month prices, a monthly price ladder, turnaround days and lister terms for all items (0064); the risk panel with fraud removal and the rates and fees admin (0066); calendar sync by iCal, listers on the map and guide pages (0067); promo codes with rules, rewards, the installable site and new categories (0069); tips for the lister, on by default (0070). Every YORENT_PARITY row is built.

Features: ID/licence upload + read (19) as ID read, Identity review queue (19), Additional drivers (19) as co-renter, Renter details completion (19), Unverified requests (16), Vision: document (11), Data retention purge (4), Risk-style flags (12) as one T&S risk panel (new: ID state, card checks, account age, disputes, duplicate listings, signals), Account merge (4), Similar items check (26); Handover (20) as pickup and return photos by both sides, Self check-in (20), Condition reports (20), Returns and overdue (20), Incidents and accidents (20), Damage and claims (20), Deposit guard (17), Extra charges after the rental (17); Edit dates (16), Extensions (16), Add-ons (16), Change requests (16); Live chat, Meta messaging, AI auto-replies (10), LLM adapter, AI budget, AI chat answers, AI lead intent, AI SEO writing queue, Claude connector (11), OAuth server, API keys, Sign-in settings, Phone sign-in by SMS code (6); Reviews requests, Google sync, Review helper (15) as two-way reviews with consent to publish; Reviews on SEO pages (13); Search terms x places, Places gazetteer, Region switches, Page families, Longer pages, Writing kit, SEO batches (13); Discount games, Phone number box, Exit intent, Greeting by name, PWA (14); Email campaigns, pacing, comeback (9, 15); Promo codes, My discounts (15); Site search (8); Web push (9); Inbound email (9); Usage guard and degrade (1, 3); One-click visitor actions, Per-item interest, Live map (12); Wallet + calendar link (16); Site Call button (10).

Files: `f/licence`, `s/licence-read.ts`, `sa/driver-licence.ts`, `i/vision/*`, `/staff/verify/[number]`, `api/jobs/purge`, `f/handover`, `api/handover-photo`, `sa/self-handover.ts`, `f/returns`, `f/deposit-review`, `s/deposit-guard.ts`, `/admin/damages`, `/admin/incidents`, `s/agreements/dispute-pack.ts`, `f/reviews`, `s/reviews/google.ts`, `f/chat`, `s/chat.ts`, `f/auto-reply`, `i/llm/*`, `i/ai/*`, `f/places`, `web/scripts/places/*`, `f/games`, `f/search`, `f/push`. Migrations: `0008`, `0040_operations_gaps`, `0041`, `0071`, `0130_handover_signing_licence`, `0146`, `0155_deposit_guard`, `0162`, `0169`, `0480`, `0542`, `0545_one_screen_handovers`, `0602_licence_reader`, `0780`, `0844`, `0955`, `1010`, `1066`, `1200`, `1870`, `2002`, `2110`, `2300_r37_unverified_requests`, `0095_local_seo_places`, `0098`, `0522`, `2402`, `0370`, `0561`, `0300`.

Emails: `renter_identity_*`, `staff_identity_review`, `renter_damage_found`, `staff_return_findings`, `renter_extra_charge`, `renter_final_statement`, `renter_late_return_first`, `renter_late_return_final`, `staff_late_return_alert`, `renter_accident_instructions` (report an issue), `owner_incident_opened`, `owner_incident_update`, `staff_incident_reported`, `renter_extension_*`, `renter_change_*`, `renter_review_*`, `staff_review_received`, `renter_accounts_merged`, `renter_chat_transcript`, `staff_chat_waiting`, `renter_game_code*`, `renter_promo_expiry_*`, `renter_comeback_*`, `marketing_weekly`, `marketing_new_vehicle` (new listings near you).

What changes: ID rules from OPEN_QUESTIONS 4; reviews both ways (renter rates lister and item, lister rates renter), published only after both sides answer or 14 days; claims flow: lister opens a claim within the return window with photos, T&S reviews both photo sets, Finance captures from the hold within limits; programmatic pages `rent <item> <city>` only where real listings exist.

Acceptance: 1. A renter without an approved ID cannot book a category that needs one; the ID image is unreadable to the lister and purged 90 days after the rental (test). 2. A claim with photos captures part of the hold after T&S approval and sends `renter_extra_charge`; the dispute pack PDF builds. 3. The risk panel shows on the person page for T&S and Admin only. 4. Two-way review publishes after both answers. 5. AI answers stay inside the daily allowance and never promise refunds.

**Yo!Rent parity: new builds in R3** (spec in `YORENT_PARITY.md`; no Yo!Rent code, text or design).

- YP-18 Granular staff permissions. Per-person overrides on top of the role matrix: for each admin area (listings, rentals, payments, users, content, settings) none, read or write; the database checks them, the menu hides what is not allowed. Acceptance: A staff member with "payments: read" sees payments but the refund button is absent and the refund function refuses (DB test); "users: none" hides the page and its API; overrides are audited and removable.
- YP-19 Privacy requests (export and delete). A person asks for a copy of their data or deletion; Admin queue with a 30-day timer; export is a signed-link ZIP of their records; deletion follows Account deletion and the retention rules and keeps legally required money records. Acceptance: A request creates a task with a due date; the export holds profile, rentals, messages and consents and nothing about other people; deletion removes personal fields and keeps financial rows without personal data; both are audited.
- YP-20 Inspection checklists per category. Admin or lister defines before-rental and after-rental checklists per category (items to tick, photos required or not); handover uses the listing's checklist; differences between before and after feed claims. Acceptance: A tent listing uses the "Tent" checklist at pickup and return; a required photo blocks completing the handover; a failed return item is shown side by side with the pickup result in the claim.
- YP-21 Item code and QR label. Each listing unit gets a code and a printable QR label that opens the handover for that unit when scanned in the browser camera. Acceptance: Scanning the label on a phone opens the right unit's pickup or return; a code from another lister is refused; printing produces a PDF label with code and QR.
- YP-22 Wishlist. Renters save listings; lists on their account; counts feed reports; price or availability change on a saved listing can notify them (opt-in). Acceptance: Saving needs sign-in; the same listing saved twice is one row; the lister sees the count only, not who; unsubscribing from alerts keeps the list.

## R4: supply and search growth (L)

Features: Onboarding checklist, Supplier added alone, Supplier terms per item, Supplier visibility rules, Listing photo studio, Drive photo import (21); Supplier pipeline, Marketplace/directory sign-ups, Social scheduler, Short social video, Marketing photo scenes, Advertising automation, Rewards, Event pages (15); Sales brings in suppliers, Risk flags follow-ups, Sales work modes, Staff gamification (12); Earnings calculator, Referral/partner links, Guides on the public site (14); Vehicle catalogue pages (13) as category x item pages, SEO data loads, Languages (13) Arabic and English with right-to-left layout; Lead-time pricing, Price limits, Long rentals, Delivery priced by distance, Change the item (16); Calendar sync (iCal) (16) and Calendar feed recovery (29); Supplier statements, Company monthly statement, Expenses, Partner invoices (22); Referral partners (24), Partner portal (7); Supplier agreement set (18) as lister terms; Supplier handoffs, Vehicle disable as pause listing, Daily checks (20); Staff assistant, AI image editing, AI social video, AI guide rewrite (11); User guides, Stuck help, Academy brand path, Role KPIs, Commissions (25, 26); Guide links in emails (9); Address autofill caps (3); Audits, CPU trimming, Security audit (2, 3, 5); Native app links (6).

Files: `f/onboarding`, `s/onboarding.ts`, `f/terms`, `f/listing/{worker,Cover,photo-sort}.ts*`, `s/listing-photos.ts`, `i/photos/*`, `s/drive-import.ts`, `f/owner-pipeline`, `f/social`, `f/marketing-photos`, `f/ads`, `f/rewards`, `f/i18n`, `web/scripts/seo-i18n.mjs`, `l/delivery.ts`, `f/delivery`, `supabase/functions/calendar-sync` (as a tick job), `api/ical/[token]`, `s/statement-mail.ts`, `api/jobs/statements`, `f/referral`, `f/partner-invoices`, `f/owner-agreement(s)`, `f/assistant`, `f/guides`, `f/kpis`. Migrations: `0022`, `0062_calendar_sync_recovery_uptime`, `0067`, `0135`, `0205`, `0214_rewards`, `0217_owner_pipeline`, `0264`, `0331`, `0344`, `0354_owner_calculator`, `0360_lead_time_pricing`, `0546`, `0760`, `0820`, `0821`, `0823`, `1205_r35h_price_limits`, `1403_r35b_delivery_distance`, `2004`, `2302`, `2220`.

Emails: `owner_onboarding_steps` (lister_onboarding_steps), `owner_agreement_*` (lister_terms_*), `owner_statement_ready` (lister_statement_ready), `owner_weekly_summary`, `owner_recruit_outreach` (CASL-safe lister outreach), `staff_owner_application_received`, `staff_calendar_feed_failing`, `staff_calendar_conflict`, `renter_rewards_expiring`, `renter_vehicle_disabled` (listing_paused).

Acceptance: 1. Arabic pages render right-to-left with hreflang pairs and pass the SEO audit. 2. A lister's iCal feed from another site blocks dates within one tick; a failing feed alerts. 3. A monthly lister statement PDF ties to payouts to the cent. 4. Delivery fee equals base plus per km from the lister's area.

**Yo!Rent parity: new builds in R4** (spec in `YORENT_PARITY.md`; no Yo!Rent code, text or design).

- YP-23 Lister subscriptions. Packages (free, plus, pro) with a monthly price, a listing limit, a commission discount and featured slots; Stripe subscription billing; lapse downgrades gently (listings kept, extras paused). Acceptance: Subscribing to Plus raises the listing limit and applies the discounted commission from the next rental; a failed renewal moves the lister to free after the grace days without deleting listings; Admin can grant a package by hand with an end date.
- YP-24 Master catalog and new-item requests. Admin keeps master items (name, category, specs, stock photos, default price band); a lister creates a listing from a master item (specs and photos prefilled) or requests a new master item; Admin approves into the catalog. Acceptance: Creating a listing from a master item fills name, category, specs and photos; a request for a missing item shows in an Admin queue and, when approved, becomes selectable; master item pages (`/rent/<item>`) are SEO-gated by real listings.
- YP-25 Request for quote. A renter asks listers for a quote on a bulk or complex need (items, dates, quantity, delivery); listers reply with a price; the renter compares and accepts one, which becomes a normal rental; quotes are stored and expire. Acceptance: A quote request sent to 3 listers gets 2 replies; accepting one creates a rental at the quoted price and closes the others; an expired quote cannot be accepted; contact details stay masked until acceptance.
- YP-26 Surge pricing rules. Seasonal rules per category or listing: date range (or weekday) and a percent uplift or discount; shown to the renter as the final price; a cap and floor apply (ported price limits). Acceptance: A rule +20 percent for 20 to 28 December raises a 3-day rental inside the range by 20 percent per night; a night outside is unchanged; the cap stops a stacked rule above the listing's limit; the quote shows the rule name.
- YP-27 Compare up to 4 listings. A compare tray holds up to 4 listings and shows price, deposit, specs and rating side by side; the 5th is refused. Acceptance: Adding a 5th listing shows a plain message; the table shows the attributes of YP-12 for same-category listings and "n/a" otherwise; the tray survives a reload.
- YP-28 Collections, homepage slider and recommendations. Admin curates collections (a titled list of listings with a page) and a homepage slider of collections or banners; Admin-set recommendations per listing ("also consider"). Acceptance: A collection page lists its chosen live listings and drops a paused one; the slider shows only collections that are live and in date; recommendations show on the listing page and never include the listing itself.
- YP-29 Featured listings. Admin or a lister (when the setting allows a fee) marks a listing featured for a period; featured listings sort first in their category and carry a label; an optional charge is paid by the lister. Acceptance: A featured listing appears first until its end date, then returns to normal order without a code change; a paid feature is recorded as a lister charge and shows on the statement; the label says "Featured".
- YP-30 Marketplace reports. Admin reports with XLSX export: listing performance (top, non-performing, most refunded, most saved), inventory, lister performance (orders, rating, cancellations, refunds), user (new and returning, orders, wallet balance) and sales (totals, top sellers). Acceptance: Each report totals to the ledger for the same period to the cent (test on seeded data); a listing with zero views and zero requests in 90 days appears under non-performing; the export opens with the same rows as the screen.
- YP-31 Instalments for long rentals. For rentals over a month, the renter pays upfront or in scheduled instalments (monthly) with the deposit held separately; a failed instalment starts the balance-overdue chase. Acceptance: A 3-month rental creates three charges on the schedule; a declined second charge raises `renter_balance_overdue` and a to-do and does not cancel the rental by itself; paying upfront creates one charge.
- YP-32 Pay at pickup. A listing may allow paying the rental in cash at pickup; the lister confirms receipt in the app; the platform fee is settled from the lister's next payouts; the deposit rule stays. Acceptance: A pay-at-pickup rental shows paid only after the lister confirms; the platform fee appears as a deduction on the lister's next payout; a lister with unsettled fees above a limit cannot offer pay at pickup.
- YP-33 Renter wallet credit. A renter wallet holds credit from refunds (renter chooses card or wallet), promo gifts and reimbursements; credit is spent at checkout before the card; a ledger shows every movement. Acceptance: A refund sent to wallet raises the balance and the ledger; checkout uses the balance first and charges the card for the rest; the wallet cannot go negative (DB test); cash-out is refused unless Admin enables it.

## R5: channels and the long tail (M)

Features: Channel API (6), Listing channels, Facebook Marketplace kits (15), Partner widget and feed, Channel partners (24), Partner rental companies, Fleet supplier route (21) as rental shops; Coverage choice, RentalCover quotes (17), Affiliate coverage link (14) (only with a signed partner); Field jobs, Field help, Field crew portal, Field staff manifest (7, 20, 27) only if staff do inspections or courier runs; Tolls, tickets, fines, Maintenance tracker (20); Supplier fee invoices, Automatic monthly debit, Missed debit recovery, Kickbacks, Finance model (22, 29); Owner exit, Move item, Profit extras, Owner referral links, Registry visits, Turo/marketplace import (21); Incident card (18) as item care card; Government forms (18 none); Investor portal and section 23 rows, Investor video, Investor search traction (off by default); AI car value estimate (11) as item value for deposits; Partner CRM sync (12); Camera (27); Chauffeur pattern N/A.

Files: `api/channel/v1/[...path]`, `f/channel`, `docs/channel-api.md`, `api/feeds/[token]`, `app/partner-widget/[partner]`, `app/partner-feed/[partner]`, `f/partner`, `f/coverage`, `f/protection`, `f/field`, `f/maintenance`, `f/tolls`, `supabase/functions/owner-debit` (as a tick job), `f/investor`. Migrations: `2304_r37_channel_api`, `0216_listing_channels`, `0410`, `0710`, `0093`, `0105`, `0361`, `0089`, `0009`, `0037`, `0038`, `0871`, `0543`, `0581`.

Acceptance: 1. An aggregator key reads listings and availability in JSON and XML, rate limited, with no personal data. 2. Each optional feature stays off (404, not in sitemap) until its setting is on.

**Yo!Rent parity: new builds in R5** (spec in `YORENT_PARITY.md`; no Yo!Rent code, text or design).

- YP-34 Promoted listings (pay per click). Listers fund a budget and set a cost per click; promoted listings appear in marked slots in search and category pages; impressions and clicks are counted server-side and bots are filtered; spend stops at the budget. Acceptance: A listing with a 10 dollar budget and 0.50 per click stops showing after 20 counted clicks; a repeat click by the same visitor within the window is not charged; the lister sees impressions, clicks and spend; promoted slots are labelled "Promoted".
- YP-35 Multi-currency. Listings priced in the lister's currency from a list; renters see the price in their currency using a stored daily rate; charges happen in the listing currency; reports show the base currency. Acceptance: A USD listing viewed in CAD shows the converted price with the rate date; the charge is in USD; changing the daily rate does not change a quote already shown; reports total in CAD.
- YP-36 Rent plus sell. A listing may be for sale (or both): sale price, quantity, clearance flag, buy checkout with a return window; stock reduces on sale; sale-only listings skip the calendar. Acceptance: Buying a for-sale item takes payment, reduces quantity, and a return inside the window refunds it; a rent-and-sell item keeps its calendar for rentals; a sold-out item shows as such and leaves the sitemap.
- YP-37 Multi-cart checkout across listers. A cart holds rentals from several listers and pays once; the payment is split to each lister at payout; each rental keeps its own terms, deposit and cancellation. Acceptance: A cart with two listers' items makes two rentals and one payment; refunding one rental refunds only its part; one lister declining voids only their line and releases its share of the hold.
- YP-38 Custom checkout steps. Admin adds, removes and reorders optional checkout steps (extra info, add-ons, documents, notes) within the fixed required steps (sign and pay). Acceptance: Admin moves "Add-ons" before "Documents" and the checkout follows the order; the required signing and payment steps cannot be removed; each step stores its answers on the rental.
- YP-39 Accounting (owner change 2026-11-15: in Ajar, no Xero). A double-entry ledger with a Canadian chart of accounts; every payment, refund, payout, fee, chargeback, wallet credit and tip posts a balanced entry once; trial balance, P&L, balance sheet, general ledger, GST/HST return with CRA lines, payouts owed, manual entries, month close, CSV and PDF exports, monthly statement to Finance. Acceptance: an entry that does not balance is refused; replaying the sweep posts nothing twice; the balance sheet balances. Built: 0058.
- YP-40 Shipping profiles. For items that can be shipped, a shipping profile per listing or category: flat fee, per-weight table or carrier rate, with a lead time; the renter picks pickup, delivery or shipping. Acceptance: A listing with a flat 15 dollar profile adds 15 to the quote when shipping is chosen; a destination outside the profile's countries is refused; shipping lead time moves the earliest start date.
- YP-41 Homepage personalisation. Homepage rails by the visitor's recent views, saved listings and nearby listings, with a safe default for new visitors; no third-party trackers. Acceptance: A visitor who viewed two camera listings sees a cameras rail on the next visit; a new visitor sees the default rails; clearing cookies resets it; the page stays under the Lighthouse budget.
- YP-42 Business accounts. A renter account may be a company: company details, several users, invoices on net terms (setting) with a credit limit, and a statement. Acceptance: A company user rents on net-30; the invoice is due in 30 days and appears on the statement; exceeding the credit limit blocks new net-term rentals; a user of another company cannot see these rentals (DB test). Built: 0060 (team roles owner, booker, viewer; shared list; one invoice a month).

## Release 44 port (reference platform releases 43 and 44, 2026-11-13)

| Piece | From | Ajar change | Status |
|---|---|---|---|
| Calls in the browser on the shared line | `2790_r44_browser_calls`, `f/phone/voice.ts` | The hub places every call (kit 0.1.4 `voice`); Call buttons here ask the hub (`requestHubCall`); no `tel:` links | Done (R2 part 1, 0022) |
| Sales reads only their own leads | `2790` restrictive policies | `marketing` role (hub Sales): own leads only in the door and the internal API | Done (0022) |
| Which cars are free (availability view) | `2792_r44_fleet_availability`, `AvailabilityView.tsx` | Which items are free, with reason and next free; every staff role | Done (0022) |
| Owner rental history | `2830_r44_owner_rental_history` | Lister rental history, owner-safe fields only, kept cancellations only | Done (0022) |
| Cancellations count only what was kept | `2781_r44_cancelled_owner_revenue` | In the rental history now; in lister statements when R4 builds them | Done (history), R4 (statements) |
| Payment capture asks the processor before marking failed | `s/portal/payment.ts` | Kit `captureChecked` inside `settlePayLink` | Done (kit 0.1.4) |
| Phone menu stays closable when long | `GroupNav.tsx`, `admin.css` | Menu button on phones, overlay, Esc closes | Done (0022) |
| Listing photos with Gemini | `2780_r44_photo_spec`, `2782` | Structure only: the standard each photo was made under, originals kept, redo list. Gemini edits from originals only; never an image service that edits photos | Structure done (0022); edits R4 photo studio |
| First statement period and partial-month notice | `2783_r44_statement_period` | Lister statements | R4 (statements) |
| Booking totals follow every line change; a hand-set total | `2810` | When rentals get editable lines (R2 booking page sections) | R2 (booking page sections) |
| Missing check-in and check-out list for field staff | `2815` | Handover photos, for Trust and Safety | R3 (handover photos) |
| Insurer and third-party documents with a cheque section; agreements after a rental ended | `2811`, `2812`, `2819` | Protection products and claims | R5 (protection products) |
| AI auto-reply waits when staff reply (by address, account and item; live chat hands over) | `2814`, r43 | With the AI answers | R3 (live chat and AI answers) |
| Hiring defaults, the welcome, staff terms by country | `2791`, `2820` | Central in the hub (careers sync only here) | Not here (hub) |


## Full row list by release

Generated from the inventory: every row for this business, its release, the CarmaCars files the row cites, and what changes here.

Rows covered: 1014. R1 324, R2 199, R3 172, R4 137, R5 92, Hub 69, Infra 13, Skip 8.

### Rows in R1

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| One Next.js app for site + every portal (1) | Y | `web/src/app`, `web/README.md`, `docs/architecture.md` | One app, route groups `(site)`, `admin`, `staff`, `account`; keep the existing brand repo's pages and move them into the groups |
| Website as Node server in Docker behind Caddy (1) | Y | `infra/vps/web/{Dockerfile,site.caddy,docker-compose.yml}`, `web/scripts/vps-server.mjs`, `l/platform/{runtime,node-edge,cron-plan}.ts`, `docs/hosting/off-cloudflare.md` | `output: standalone`, `infra/docker/app.Dockerfile`, `infra/caddy/sites/biz.caddy.tmpl`; minute tick from `kit/platform` |
| Deploy pipeline (VPS) (1) | Y | `wf/deploy-vps.yml`, `scripts/deploy/{vps.sh,web-vps.sh,web-vps-remote.sh,supabase.sh,sb.sh,email-templates-sql.mjs,auth-templates.mjs,vapid.sh,quo.mjs,fee-audit.sh,owner-steps.sh,lib.sh}` | Kit `ci/ci.yml` deploy job + `infra/ci/deploy-app.sh`; drop Edge Function and VAPID push steps until used |
| Owner-steps annotation (1) | Y | mig `0321_owner_steps`, `scripts/deploy/owner-steps.sh` | Port `owner-steps.sh` and the `owner_steps` table; lists SETUP.md steps still open |
| Worker/Node smoke and bundle budget (1) | Y | `web/scripts/{worker-smoke,node-smoke,worker-size}.mjs`, `ch/10-22-worker-size.md` | Node smoke only (kit ci.yml step 7) |
| Cloudflare free tier in front (1) | Y | `infra/cloudflare/email-forwarder/`, `i/turnstile`, `f/forms/Turnstile.tsx` | Proxied DNS, Turnstile widget; email forwarder Worker in a later release (inbound email row) |
| Integration adapters with fakes (1) | Y | `i/README.md` and 17 adapters | Copy the `i/README.md` rule: interface, real, fake by dynamic import |
| Edge page cache + last-good copy (1) | Y | `l/edge/{page-cache,global-store,warm,tag-cache-gen}.ts` | `kit/platform` `LastGood` + disk cache on Node only |
| Public read cache in the database (1) | Y | mig `0533_public_read_cache`, `0534_public_read_cache_safeupdate` | Port `0533`/`0534` as one migration; drop on settings change |
| Fleet signature + public rebuild (1) | A (listings) | `l/edge/fleet-sig.ts`, `api/jobs/public-rebuild` | Listings signature rebuilds category and city pages when a listing changes |
| Minute/5-minute cron plan + jobs-due gate (1) | Y | `l/platform/cron-plan.ts`, `l/edge/cron-gate.ts`, mig `0076_cpu_and_storage` | `kit/platform` `tick` and `due`; port `cron-plan.ts` job list idea |
| Token-gated job endpoints (1) | Y | `api/jobs/*`, `s/job-auth.ts` | One `/api/tick` with shared secret calls jobs in-process; keep `s/job-auth.ts` for any manual job route |
| Edge Functions for outside calls (1) | A (+ lister payouts, iCal) | `supabase/functions/*` | No Edge runtime (spec D2): `send-outbox` becomes `kit/email` outbox in the minute tick |
| Setup and env documentation (1) | Y | `docs/setup.md`, `docs/decisions/`, `infra/vps/web/web.env.example` | `docs/setup.md` + `.env.example` from SETUP.md |
| GeoIP and visitor place (1) | Y | `l/platform/node-edge.ts` | Cloudflare visitor location headers (spec 9 Cloudflare row) |
| CI pipeline (2) | Y | `wf/ci.yml`, `.github/ci-run.sh`, `scripts/test-merge.sh`, `docs/ci-minutes.md` | Copy kit `src/ci/ci.yml` and `seo-check.yml`; one combined run per release |
| CI minutes budget (2) | Y | `docs/ci-minutes.md` | Copy `docs/ci-minutes.md` rules |
| Migration guard (2) | Y | `scripts/check-migrations.mjs`, `docs/engineering-rules.md` | `npx almash-check-migrations` (kit), folder `db/migrations` |
| Generated DB types (2) | Y | `web/scripts/gen-types.mjs`, `l/db/types.ts` | `npm run db:types` into `src/lib/db/types.ts` |
| Schema marker (2) | Y | `l/schema-marker.ts`, `api/health` | `src/lib/schema-marker.ts` `SCHEMA_MARKER`; `x-almash-schema` header; `/api/health` via `kit/platform` |
| Release notes from change records (2) | Y | `scripts/{gen-release-notes,check-release-notes,check-change-guides}.mjs`, `docs/runbooks/release.md`, `docs/releases/` | Copy the three scripts and `docs/runbooks/release.md` |
| Post-deploy live verification (2) | Y | `web/scripts/verify-live.mjs`, `wf/verify.yml` | Port `verify-live.mjs` with this site's key pages |
| Engineering rules with checks (2) | Y | `docs/engineering-rules.md`, `web/eslint.config.mjs` | Copy `docs/engineering-rules.md` and the eslint rules |
| Text/copy checks (2) | Y | `scripts/check-text.sh`, `web/tests/lint/copylint.mjs` | `npx almash-check-text` + port `copylint.mjs` page list |
| SEO copy check (2) | Y | `scripts/check-seo-copy.mjs`, `web/tests/lint/seo-audit.mjs` | `npx almash-seo-audit` + port `check-seo-copy.mjs` banned phrases |
| Blueprint + traceability (2) | Y | `docs/blueprint/00..15, 99-traceability.md` | `docs/blueprint/` one file per area, kept short |
| Release checks migrations (2) | Y | mig `0128_release_4_checks`, `2140_wave1_integration_fixes`, `2160_wave2_integration_fixes`, `2360_r38_release_fixes`, `2426_r40_policies_audit_grants` | Every release ends with a checks migration when the run found fixes |
| Engineering prototypes (2) | Y | `prototype/`, `seo/` (DESIGN.md, PHOTOS.md, batches) | Static prototype of home and one item page before build |
| In-database site health + uptime (3) | Y | mig `0062_calendar_sync_recovery_uptime`, `0075_site_health_quiet`, `0104_audit3_fixes`; emails `staff_site_alert`, `staff_site_recovered`, `staff_job_failed` | Port job failure tracking and the `staff_job_failed`, `staff_site_alert`, `staff_site_recovered` emails |
| Scheduled jobs framework (3) | Y | mig `0001_foundation`, `0015_scheduled_jobs`, `0024_gap_fixes` | `app.job_runs` + tick; pg_cron only for pure SQL jobs |
| Outbox stale guard (3) | Y | mig `0601_outbox_stale`, `scripts/deploy/outbox-stale.sh` | Port `0601` rule into the outbox |
| Client error capture (3) | Y | `l/client-error/`, `l/chunk-guard.ts`, `api/client-error`, mig `0433_client_errors` | Port `l/client-error/`, `l/chunk-guard.ts`, `api/client-error`, `0433` |
| Load guards (busy DB) (3) | Y | mig `0106_gentle_imports`, `0111_anon_timeout_5s`, `0099_wrappers_evaluate_once`, `l/import-pace.ts`, `ch/10-22-stay-up-when-busy.md`, `ch/11-06-r27b-load-guard.md` | Port `0111_anon_timeout_5s` and `0099` wrapper rule; import pacing when imports exist |
| Database holds the rules (4) | Y | `docs/architecture.md`, `docs/data-model.md` | Rules as SQL functions; UI mirrors |
| Foundation schema (4) | Y | mig `0001_foundation` | Kit `platform.sql.tmpl` first, then port the users/settings/documents parts of `0001_foundation` that kit lacks |
| Program settings (no constants) (4) | Y | mig `0001_foundation`, `0014_reference_data`, `/admin/settings/[section]` | `app.setting` table + Admin > Settings sections |
| Reference data seed (4) | A | mig `0014_reference_data`, `supabase/seed/` | Seed this business's settings and price list |
| Audit every change (4) | Y | mig `0013_audit`, `/admin/audit` | Kit `app.audit_log` + port `0013_audit` triggers and `/admin/audit` |
| Events core (`emit_event`) (4) | Y | mig `0017_events_core` | Port `0017_events_core` (`app.emit_event`) |
| The door (single DB access seam) (4) | Y | `l/db/repo.ts`, `s/door.ts`, mig `0825_r34p_door`, `1309_r35a_door` | Kit `door.sql.tmpl` + `kit/db` `createDoor` |
| Friendly refusals (4) | Y | `l/db/{friendly,refusal}.ts` | `kit/db` friendly + refusal |
| Safe updates (4) | Y | mig `0194_self_hosted_usage_safeupdate`, `2254_safeupdate_where` | `pg_safeupdate` if the server allows it (spec extensions list); else a DB test bans unguarded UPDATE/DELETE in functions |
| FK indexes everywhere (4) | Y | mig `2252_r36b_fk_indexes`, `2160_wave2_integration_fixes`, `supabase/tests/99_r35sec_security.sql` | Port the FK index test from `99_r35sec_security.sql` |
| DB test suite (4) | Y | `scripts/test.sh`, `supabase/tests/`, `supabase/tests/shim` | `db/tests/*.sql` with kit `test-helpers.sql`; minimum `01_rls`, `02_security`, `03_internal_api` |
| Local stack (4) | Y | `web/scripts/local-db.sh`, `l/db/local.ts`, `l/auth/local.ts`, `api/rpc/[fn]`, `i/storage/local.ts` | Throwaway Postgres via `scripts/test-db.sh` pattern (hub); fake hub for SSO |
| Seed and fixtures (4) | Y | `web/scripts/seed.mjs`, `web/tests/fixtures/` | `example.test` people only |
| Test accounts fenced (4) | Y | mig `0343_test_accounts_never_credited`, `0440_test_accounts_fenced`, `1831_r35g_test_bookings` | Port `0440_test_accounts_fenced` |
| Person roles (4) | A (lister, renter) | mig `0470_person_roles` | Port `0470_person_roles` with this business's kinds |
| Newest-first ordering (4) | Y | mig `2580_r41_newest_first`, `l/sort.ts`, `f/list-filters` | `kit/sort` |
| Live version number (4) | Y | mig `2522_r41_live_updates`, `f/live`, `l/poll/poll.ts` | `kit/live` + `app.live_topic` |
| RLS on every table (5) | Y | mig `0012_security`, `1600_r35sec_hardening`, `supabase/tests/04_rls.sql`, `99_r35sec_security.sql`, `docs/permissions.md` | Kit rule + port `04_rls.sql` and `99_r35sec_security.sql` |
| Function grants fixed in a test (5) | Y | `99_r35sec_security.sql`, mig `2426_r40_policies_audit_grants` | SECURITY DEFINER, fixed search_path, execute granted to `service_role` only; callable list pinned by test |
| Suspension kills access at once (5) | Y | `docs/permissions.md` | `app.staff.active` + hub `/staff/revoke` |
| Admin access by allow-listed address (5) | Y | mig `0054_admin_access_samples_applications`, `0882_r35t_admin_only` | Admin only from hub role `admin`; break-glass `app.local_admin` |
| Cross-site write guard (5) | Y | `l/security/request-guard.ts` | `kit/security` `requestGuard` |
| Nonce CSP + security headers (5) | Y | `l/security/csp.ts`, `web/custom-worker.ts` | `kit/security` `securityHeaders` |
| Webhook signature checks (5) | Y | `s/stripe-events.ts`, `i/payments/signature.ts`, `l/ses-sns.ts`, `api/webhooks/*` | `kit/security/webhook.ts`; SES SNS in R1, Stripe in R2 |
| Upload hardening (5) | Y | `l/file-sniff.ts`, `f/uploads` | `kit/security` upload + file-sniff |
| Rate limits (5) | Y | mig `0012_security`, `2670_r42_request_failures` | `kit/security` `rateCheck` over `app.rate_check` on every visitor write |
| Bot shield + scraper guard + crawl scope (5) | Y | `l/edge/{bot-shield,scraper-guard,crawl-scope}.ts`, mig `0324_crawler_guard_greeting`, `ch/10-30-bot-traffic.md`, `ch/11-03-crawl-scope.md` | `kit/security` `botShield` + `crawlScope` |
| Turnstile on forms (5) | Y | `f/forms/Turnstile.tsx`, `i/turnstile` | `kit/security/turnstile.ts` + port `f/forms/Turnstile.tsx` |
| Secrets server-side + vault (5) | Y | `l/env.ts`, `l/public-env.ts`, `s/crypto.ts` | `server-only`; port `l/env.ts`, `l/public-env.ts` |
| No personal data in logs/URLs (5) | Y | `docs/engineering-rules.md` | `maskPersonal`; console lint |
| Cookie notice and consent record (5) | Y | `web/src/components/CookieBanner.tsx`, test `52_cookie_notice_site_health.sql` | Port `web/src/components/CookieBanner.tsx` + consent record |
| Consents ("saved as you type") (5) | Y | mig `0004_renters`, `0094_release_3` | Port consent records from `0004_renters`/`0094_release_3`; per business only |
| Legal texts managed in DB (5) | A | mig `0051_legal_texts_fixes`, `0053_legal_review`, `2560_r41_privacy_marketing`, `f/legal`, `docs/source/website_terms_policies.md`, `/terms`, `/privacy` | Port `f/legal`, `/terms`, `/privacy`; this business's wording from `docs/source/website_terms_policies.md` as a starting draft for the lawyer |
| CASL implied consent + one-click unsubscribe (5) | Y | mig `2520_r41_marketing_everyone`, `2560_r41_privacy_marketing`, `api/unsubscribe`, `/unsubscribe`, `sa/unsubscribe.ts` | Port `2520`, `2560`, `api/unsubscribe`, `/unsubscribe`, `sa/unsubscribe.ts`; consent for this business only |
| Visit summaries retention (5) | Y | mig `0118_visitor_history`, `0121_retention_auto_services` | 13 months, port `0118`/`0121` rule |
| Email + password sign-in and sign-up (6) | Y | `/sign-in`, `/create-account`, `/choose-portal`, `l/auth/`, `sa/auth.ts`, mig `0036_sign_in` | Listers and renters need accounts from R1 (listing and requesting) |
| Password links (6) | Y | `/reset-password`, `/update-password`, `/link-expired`, `s/auth-links.ts`, email `account_password_reset` | With accounts |
| Magic links (6) | Y | email `account_sign_in_link`, `app/continue`, mig `0090_contact_capture` | "Continue your request" link (`app/continue`, `0090`) so a visitor finishes a request without an account |
| One confirmation email per sign-up (6) | Y | mig `0045_one_confirmation_email`, `scripts/deploy/auth-templates.mjs`, `/verify` | With accounts |
| Sessions and edge refresh (6) | Y | `l/auth/{session-cookie,edge-refresh,jwt-verify}.ts` | With accounts |
| Self profile everywhere (6) | Y | mig `0812_r34o_self_profile`, `s/self-profile.ts`, `/account/profile`, `/owner/profile`, `/staff/profile`, `/investor/profile`, `/admin/settings/profile` | With accounts |
| After-sign-in routing (6) | Y | `s/after-sign-in.ts`, `s/portals.ts`, `app/app` | Lister or renter portal |
| Role matrix (7) | A (Support, T&S, Finance, Lister, Renter) | `docs/permissions.md`, mig `0012_security`, `0197_staff_portal`, `0970_r35z_roles_alerts` | Hub roles mapped to this business's roles in `/meta` |
| Admin portal (7) | A | `web/src/app/admin/*` (~140 pages), `f/admin`, mig `0030_admin_portal`, `0157_admin_portal_design`, `0500_consolidation`, `ch/11-05-fewer-pages.md` | Today, Leads, Requests, Settings first; other areas arrive with their release |
| One staff portal, role-based pages (7) | Y | `web/src/app/staff/*` (~110 pages), `f/staff`, `f/shared-pages`, mig `0197_staff_portal`, `0500_consolidation`, `0620_staff_listing_link` | `/staff` with menu by function; every Admin upgrade mirrored to each relevant staff role |
| Portal switcher (7) | Y | `app/staff/switch`, `/choose-portal`, `f/access` | Staff switch functions; customers with two roles choose a portal |
| No-access and read-only pages (7) | Y | `/admin/no-access`, `/staff/no-access`, `/investor/no-access`, `/owner/not-an-owner`, `/read-only` | Port the refusal pages |
| Portal design revamps (7) | Y | `ch/11-06-portals-revamp.md`, `ch/11-07-simple-portals.md`, mig `0600_r31_simple_guides` | Card language and simple filter bar from the start |
| Shared UI kit + tokens (8) | Y | `web/src/styles/{ui-kit,tokens}.css`, `web/src/components/ui/`, `docs/style-guide.md`, `/admin/style-guide` | `@almash/kit/ui` tokens.css + ui-kit.css; brand only by CSS variables |
| Portal UI parts (8) | Y | `web/src/components/portal-ui/` | Port `web/src/components/portal-ui/` parts not in the kit |
| App shell and nav (8) | Y | `f/app-shell`, `f/portal-nav`, `s/app-shell.ts` | `kit/ui` shell + port `f/portal-nav` |
| Form guard (8) | Y | `web/src/components/FormGuard.tsx`, `l/forms/`, `ch/11-12-r40-forms.md` | `kit/forms` + port `web/src/components/FormGuard.tsx` |
| Address autofill (8) | Y | `f/addresses`, `api/address`, `api/address/place`, `wf/addresses.yml`, `web/scripts/addresses/load.mjs`, mig `2120_r36x_ca_addresses` | Pickup area on listings (Canadian address DB) |
| Date/range pickers, quick ranges, clock (8) | Y | `web/src/components/{DateInput,DateRangePicker,QuickRange}.tsx`, `l/{date-input,dates,clock}.ts`, mig `0189_interview_slots_dst`, `0282_text_quiet_end_clock` | Port `DateInput`, `DateRangePicker`, `QuickRange`; `kit/time` |
| Info tips (8) | Y | `web/src/components/InfoTip.tsx`, `f/info`, `ch/11-01-info-tips.md` | Port `InfoTip.tsx`, `f/info` |
| Motion and toasts (8) | Y | `l/motion.ts`, `f/motion`, `l/toast.ts`, `web/src/components/Skeleton.tsx`, `l/wait-words.ts`, mig `1055_r35s2_alert_pulse` | `kit/ui` toast + wait words; port `l/motion.ts`, `Skeleton.tsx` |
| Accessibility (8) | Y | `docs/style-guide.md`, `web/tests/e2e` | axe at 375 and 1440 in e2e |
| Phone-first rule + overflow tool (8) | Y | `web/tests/tools/overflow.mjs` | Port `web/tests/tools/overflow.mjs` |
| Admin keeps scroll (8) | Y | `ch/10-31-admin-keeps-scroll.md`, `l/nav/same-page.ts` | Port `l/nav/same-page.ts` |
| Brand kit (8) | Y | `f/brand`, `app/brand/email/[surface]`, `web/scripts/{gen-app-icons,og-image,og-pages}.mjs` | A-in-a-jar logo direction (was E, REQ-025) as vectors for PDFs, emails, OG images |
| Outbox pattern (9) | Y | `supabase/functions/send-outbox`, mig `0018_notifications`, `0023_notification_wiring`, `0670_instant_notifications`, `0827_r34p_notify_speed`, `l/edge/notify-kick.ts` | `kit/email` outbox; instant kick for urgent rows |
| Notification catalogue (9) | A | `emails/catalogue.json`, mig `0018_notifications`, `0026_reply_to_alignment` | New `emails/catalogue.json` for this business, rows ported from CarmaCars keys listed per release |
| Hand-built email templates (9) | A | `emails/{build,check,shots}.mjs`, `emails/src/*`, `web/tests/lint/emails-db.mjs` | Port `emails/build.mjs`, `check.mjs`, `shots.mjs`, `emails/src/*` components and layout |
| Email providers + sender chain (9) | Y | `l/{email-ses,email-mail,email-combine}.ts`, `s/email-send.ts`, `i/email`, `docs/email-providers.md`, mig `0222_cloudflare_email`, `0531_email_provider_budgets`, `1750_r35_email_cloudflare_first`, `2570_r41_ses`, `2600_r41_email_route` | `kit/email` SES first, Resend fallback for transactional Order since `2600`: Amazon SES first, then Resend's free plan; Cloudflare sending is off by default; marketing uses Resend only. |
| Daily email cap + capacity (9) | Y | mig `0043_email_cap`, `0530_hotfix_load_email_alerts`, `0900_r35v_fewer_repeats`, `1501_r35c_email_capacity` | Per-business cap setting (`0043`, `1501`) |
| Bounces and complaints (9) | Y | `api/ses/events`, `l/ses-sns.ts`, mig `2630_r42_ses_events` | `/api/webhooks/ses` with `kit/email` `verifySns` |
| Email status tracking (9) | Y | `api/email-status`, `api/email/send` | Status per outbox row on the record |
| Email aliases and reply-to desks (9) | A | `docs/email-aliases.md`, mig `0026_reply_to_alignment` | Per-brand desks (hello@, bookings@, billing@, privacy@) on this domain |
| Dedupe: one message per moment (9) | Y | mig `0270_no_double_texts`, `0535_r27b_texts_emails`, `0900_r35v_fewer_repeats` | Port `0270`, `0900` rules |
| Quiet hours (customer texts) (9) | Y | mig `0282_text_quiet_end_clock`, `1871_r35gaps4_renter_text_quiet` | Hub gateway enforces 21:00 to 09:00; port `0282`/`1871` urgent exceptions as a tag |
| Plain staff emails (9) | Y | `ch/11-06-plain-staff-emails.md`, mig `0584_owner_debit_amounts` | Staff copies in plain text |
| In-app alerts bell (9) | Y | `f/alerts`, `s/alerts.ts`, `api/alerts/{latest,snooze}`, mig `0460_lead_alerts`, `0462_staff_alert_rules`, `0464_r27_alert_wiring`, `0465_staff_alerts_wired`, `docs/alerts/matrix.md`, `/admin/alerts`, `/staff/alerts` | Kit `alerts.sql.tmpl` + port `f/alerts` UI, `0460`, `0462` |
| Caller matching (10) | A (shared line) | mig `0085_quo_phone` (`app.phone_match`), `0190_quo_contacts_visitor_names` | `customers/lookup?phone=` answers from this database (E.164); hub `lookupAll` does the cross-business match (inventory 10b) |
| Notes box (renter notes) (10) | A (shared line) | `f/caller/RenterNotes.tsx`, mig `0800_r34n_caller_popup`, `2320_r37_cs_lead_hold`, `0850_r35r_activity_log` | Kit `telephony.sql.tmpl` `app.phone_note` with `brand_id`; notes show on this business's customer page |
| Call helper (scripts) (10) | A (shared line) | `f/caller/CallHelper.tsx`, `/admin/settings/call-helper`, mig `2720_r43_call_helper`, `2721_r43_call_helper_guides` | Port `0800`/`2720` data shape as this business's script tab: greetings without the business name, situations, FAQ from settings tokens |
| Missed-call handling (10) | A (shared line) | mig `0085_quo_phone`, `0950_r35y_sales_leads`, `2321_r37_calls_first`, `1061_r35k_clock_partners_unanswered`, `f/unanswered` | Missed call with no match becomes a lead tagged by the tap; port `0950` source `missed_call` |
| Call and Text buttons via Quo (10) | A | `f/phone/{QuoButtons.tsx,quo-links.ts}`, mig `0500_consolidation` | Port `f/phone/{QuoButtons.tsx,quo-links.ts}` with `from=` the shared number |
| Number masking for Sales (10) | Y | mig `0970_r35z_roles_alerts` | Port `0970` masking on every Sales read |
| Lead hold on a call (10) | Y | mig `2320_r37_cs_lead_hold` | Port `2320_r37_cs_lead_hold` |
| Calls first rule (10) | Y | mig `2321_r37_calls_first` | Port `2321` Unanswered ordering |
| Quiet hours on phone (10) | Y | mig `1871`, `1872`, `0466`, `0282` | Gateway enforces; missed-call tasks due when quiet hours end |
| First-party beacon (12) | Y | `l/track/{emit,shared}.ts`, `api/t`, mig `0060`, `0086`, `0103_live_visitors_heartbeat` | `kit/track` emit + `/api/track`; port `l/track/{emit,shared}.ts` events list |
| Live visitors (12) | Y | `f/visitors`, `/admin/visitors`, `/staff/visitors`, `/admin/live`, mig `0060`, `0103`, `0190` | Port `f/visitors`, `/admin/visitors`, `/staff/visitors` |
| Visitor signals (29 rules) (12) | A | mig `0086_live_visitor_signals`, `/admin/live/signals` | Kit `signals.sql.tmpl` + port `0086` rule table with this business's rules |
| Booking likelihood score (12) | A | mig `0086`, `0460` | Port `0086` score with this business's weights |
| Signal alerts on their own (12) | Y | mig `0814_r34o_signal_alerts` | Port `0814` |
| Visitor history (12) | Y | `/admin/live/history`, mig `0118`, `0121` | Port `/admin/live/history`, `0118` |
| Lead capture from every form (12) | Y | `f/capture`, `s/capture.ts`, `api/capture`, mig `0090`, `0344` | Port `f/capture`, `s/capture.ts`, `api/capture`, `0090`, `0344`; kit `cleanLead` |
| One Sales lead list (12) | Y | `f/sales-leads`, `/admin/sales-leads`, `/staff/sales-leads`, mig `0950` | Port `f/sales-leads`, `/admin/sales-leads`, `/staff/sales-leads`, `0950` |
| Claims with timers (12) | Y | mig `0950`, `0177` | Port `0950`, `0177` |
| Open pool (no auto-assign) (12) | Y | mig `1152`, `2428` | Port `1152`, `2428` |
| Unassigned lead alerts (12) | Y | mig `1153` | Port `1153_r35g_unassigned_lead_alerts` |
| Outcomes + attribution (12) | Y | mig `0950`, `0057` | Port `0950` outcomes; won when an order follows within 60 days |
| Lead intent score (12) | A | mig `1506`, `1703`, `f/intent` | Rules only in R1 (`1506`), AI reading in R3 |
| Lead alerts (12) | Y | mig `0460`, `0461` | Port `0460`, `0461` |
| Sales tracking + first reply target (12) | Y | mig `0057`, `0177`, `0184`, `api/staff/request-claim` | 5-minute first reply target, port `0057`, `0177` |
| SEO foundation (13) | Y | `f/seo`, `web/src/components/{JsonLd,Faq,AnswerBlock,Crumbs}.tsx`, mig `0061_seo`, `docs/blueprint/14-seo.md` | `kit/seo` (`pageMeta`, JSON-LD, robots, sitemap, og, llms); port `Faq`, `AnswerBlock`, `Crumbs` components |
| Per-item search copy (13) | A (listings) | mig `0061`, `0073`, `0074`, `0082` | One title and description per listing from its data |
| Sitemaps at scale (13) | Y | `app/sitemap*.xml`, `app/sitemap-*/*`, `app/sitemap-files/*`, mig `0107`, `0109`, `0110`, `0119`, `0124` | `kit/seo` sitemap; port precomputed files when page count passes 5,000 |
| IndexNow + crawl speed (13) | Y | mig `0124`, `0220`, `1101` | Port `0124`, `0220`, `1101` |
| Search Console API (13) | Y | `s/gsc/google.ts`, `api/google/search-console/*`, `api/jobs/gsc`, `web/scripts/gsc*.mjs`, `wf/gsc.yml`, `f/seo/{gsc-sync,actions-model,ActionsView}.ts*`, mig `1860`, `1103`, `2640`, email `staff_seo_digest` | Kit `gsc.sql.tmpl` + `seo/gsc-sync.ts` in the tick; port `ActionsView` for Admin |
| Index coverage tracking (13) | Y | mig `0564`, `1103` | Port `0564`, `1103` |
| SEO admin page (13) | Y | `/admin/marketing/seo`, `/staff/marketing/seo`, `sa/seo.ts` | Port `/admin/marketing/seo`, `/staff/marketing/seo`, `sa/seo.ts` |
| OG images (13) | Y | `web/scripts/{og-image,og-pages}.mjs` | `kit/seo` `ogHandler` |
| llms.txt for AI search (13) | Y | `app/llms.txt`, `app/llms-full.txt`, `ch/10-23-ai-search.md` | `kit/seo` `llmsTxt`, `llmsFull` |
| Redirects (13) | Y | `/rent/[hub]`, `l/redirects.test.ts` | Map the old site's URLs to the new ones with 301s; port `l/redirects.test.ts` |
| SEO audits (13) | Y | `web/tests/lint/{seo-audit,linkcheck}.mjs`, `scripts/check-seo-copy.mjs` | `almash-seo-audit` + port `linkcheck.mjs` |
| Public pages set (14) | A | `web/src/app/{about,how-it-works,faq,contact,requirements,cancellation-policy,...}`, `f/home`, mig `0027_web_app`, `0563_hero_fleet` | Home, about, how it works, FAQ, contact, terms, privacy, careers link to the hub careers site |
| Site facts (14) | Y | mig `0027` (`public.site_facts`) | Port `public.site_facts` from `0027` |
| Catalogue listing + filters (14) | A (listings) | `/cars`, `f/fleet`, mig `0102`, `0126`, `0352`, `0520`, `0035`, `0065` | Browse by category and city with filters |
| Item page (14) | A | `/cars/[slug]`, `f/car`, `f/vehicle-page`, `f/listing-page` | Listing page: photos, price per day, deposit, pickup area, lister badge, request form |
| My request page (14) | A | `/my-request`, `/book/sent/[number]` | Visitor checks a sent rent request |
| "How did you hear about us?" (15) | Y | mig `0410`, `/admin/marketing/report` | Source captured on every request (`0410`) |
| Request to book (16) | A (rent request) | `/book`, `/book/[slug]`, `f/booking`, `s/request.ts`, mig `0016`, `0019`, `0130` | Rent request: dates, item, message; lister or staff answer; no payment until R2 |
| Legal texts for lawyer (18) | Y | mig `0051`, `0053` | Port `0051`, `0053` collection page |
| Supplier application (21) | Y (lister) | `/list-your-car/apply`, `app/list-your-car/apply/resume`, `/admin/applications`, `sa/apply.ts`, mig `0022`, `0344`, emails `owner_application_*` | Lister sign-up: become a lister in the account portal (simple in R1, full onboarding R4) |
| Add items (VIN first, VIN list, permit photo, Drive import) (21) | A (item quick add) | `f/supply`, `f/vin`, `i/vin.ts`, `/admin/vehicles/new`, `/admin/owners/add-car`, mig `0082`, `0087`, `0237`, `0290`, `0350`, `0560`, `0824` | Quick add: category, title, photos, price, pickup area |
| Listing pipeline (21) | Y | `f/listing`, `s/listing-worker.ts`, `api/jobs/listing`, `/admin/listings`, mig `0032`, `0040`, `0070`, `0236`, `0432`, `0521`, `2690`, emails `staff_listing_*`, `owner_vehicle_listed` | Listing submitted, auto checks, published by itself or to review; photos needed |
| Sample items + sample photos (21) | A | `/admin/vehicles/samples`, `web/scripts/gen-sample-*.mjs`, `app/sample-photos/studio/*`, mig `0035`, `0065` | Port sample generators so pages are never empty |
| To do (tasks) (26) | Y | `/admin/tasks`, `/staff/tasks/[id]`, mig `0020`, `0235`, `0320`, `0325` | Kit `alerts.sql.tmpl` `app.todo` + port `0020`, `0235` (close themselves), `0320`, `0325` |
| Unanswered (26) | Y | `f/unanswered`, `/admin/unanswered`, mig `1061`, `2321` | Port `f/unanswered`, `1061`, `2321` |
| Activity log (26) | Y | `f/activity`, `api/staff/activity`, mig `0850` | Kit `app.activity` + port `f/activity`, `0850` |
| Admin logs (26) | Y | `/admin/logs` | Port `/admin/logs` |
| Bug reports (26) | Y | `f/bug-report`, `api/bug-report`, `/admin/bug-reports`, `/staff/bug-reports`, mig `2340` | Port `f/bug-report`, `api/bug-report`, `2340` |
| Admin overview (26) | A | `/admin/overview` | Port `/admin/overview` with this business's figures |
| New-request pulse (26) | Y | mig `1055` | Port `1055` |
| E2E (Playwright) (28) | Y | `web/tests/e2e/`, `web/playwright.config.ts` | Playwright at 375 and 1440 with axe; staff SSO against the kit fake hub |
| Crawl as every role (28) | Y | `web/tests/lint/{crawl,crawl-roles}.mjs` | Port `crawl-roles.mjs` (kit `lint/crawl.mjs`) |
| Unit tests (Vitest) (28) | Y | `**/*.test.ts` | `node --test` or Vitest next to code |
| Lighthouse (28) | Y | `web/tests/lint/lighthouse.mjs` | Port `lighthouse.mjs` |
| Link check, SEO audit, copy lint, email DB check (28) | Y | `web/tests/lint/*` | Kit lint + port `emails-db.mjs` |
| Screenshot + overflow tools (28) | Y | `web/tests/tools/{shots,overflow}.mjs` | Port `web/tests/tools/{shots,overflow}.mjs` |
| Flaky = failure, no focused tests (28) | Y | `docs/engineering-rules.md` | Policy |
| Test data rules (28) | Y | `web/tests/fixtures/` | `example.test` only |
| In-DB site check + job failure email (29) | Y (hub watchdog, business signatures) | mig `0062`, `0075`, `0104` | With in-database site health |
| Tasks close themselves (29) | Y (hub watchdog, business signatures) | mig `0235` | With To do |
| Outbox stale + backlog release (29) | Y (hub watchdog, business signatures) | mig `0601`, `0530`, `0583` | With the outbox |
| Client errors (29) | Y (hub watchdog, business signatures) | mig `0433`, `l/chunk-guard.ts` | With client error capture |
| Photos stuck in processing (29) | Y (hub watchdog, business signatures) | mig `2372`, `2450` | With the image pipeline |
| Email provider fallback (29) | Y (hub watchdog, business signatures) | mig `2570`, `2600` | `kit/email` chain |
| SES suppression (29) | Y (hub watchdog, business signatures) | mig `2630` | `kit/email` suppression |
| Deploy self-check (29) | Y (hub watchdog, business signatures) | `web/scripts/verify-live.mjs`, `wf/worker-rollback.yml` | `verify-live.mjs` + rollback |
| Build without database timeouts, schema marker (1) | Y | mig `0063`, `web/src/lib/db/postgrest.ts` | Take as is; rename CarmaCars nouns. |
| Listing row cache and post-deploy warming (1) | Y | mig `0102` | Take as is; rename CarmaCars nouns. |
| Stale-on-error serving and fail-fast reads (1) | Y | mig `0106`, `web/src/lib/import-pace.ts`, `web/src/lib/db/postgrest.ts` | Take as is; rename CarmaCars nouns. |
| Site self-check report (2) | Y | mig `2400_r39_showroom_photos`, `web/scripts/verify-live.mjs`, `web/scripts/selfqa-checks.mjs` | Take as is; rename CarmaCars nouns. |
| CI on a public repository (2) | Y | `.github/workflows/ci.yml`, `docs/ci-minutes.md`, `web/scripts/verify-live.mjs` | Take as is; rename CarmaCars nouns. |
| Guide-per-change CI rule (2) | Y | `scripts/check-change-guides.mjs` | Take as is; rename CarmaCars nouns. |
| Friendly database errors (2) | A | `web/src/server/door.ts`, `friendly.ts`, `friendly.test.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Deploy resolves owner steps and secrets (2) | Y | mig `0321`, `0322`, `scripts/deploy/{supabase.sh,vapid.sh,email-binding.sh,owner-steps.sh}`, `l/deploy-scripts.test.ts`, suite `99_owner_todo_usage_noise.sql` | Take as is; rename CarmaCars nouns. |
| Uptime check settings (3) | Y | mig `0062_calendar_sync_recovery_uptime` and `0063` (settings `uptime_enabled`, `uptime_interval_minutes`, `uptime_fail_threshold`, `uptime_page_alert_minutes`, `uptime_email_alert_minutes`, `uptime_stripe_alert_minutes`, `uptime_max_alert_emails`, `uptime_alert_cooldown_minutes`, `uptime_quiet_from_hour`, `uptime_quiet_until_hour`, `uptime_quiet_outage_minutes`, `uptime_backup_max_hours`, `uptime_keep_days`) | Take as is; rename CarmaCars nouns. |
| Housekeeping jobs (0024) (3) | Y | mig `0024_gap_fixes` (`app.job_slot`, `app.job_rate_limit_purge`, `app.job_form_drafts_purge`, `app.job_lapse_extensions`, `app.job_listing_sweep`, `app.job_publish_listings`, `app.schedule_listing_publish`), cron `carmacars-*` (20 jobs where pg_cron exists) | Take as is; rename CarmaCars nouns. |
| Site check mechanics and alert rules (3) | Y | mig `0062`, `api/health` | Take as is; rename CarmaCars nouns. |
| Site-check hardening, Workers AI guard, import caps (3) | Y | mig `0104`, `0097` | Take as is; rename CarmaCars nouns. |
| Emails card and Cloudflare binding check (3) | Y | `app.cf_email_setup`, `scripts/deploy/email-binding.sh`, `f/usage`, mig `0322` | Take as is; rename CarmaCars nouns. |
| Guide upkeep trigger (3) | Y | `.github/workflows/guides.yml`, `f/guides/upkeep.ts` (`rewriteTargets`), `web/scripts/guide-upkeep.mjs` | Take as is; rename CarmaCars nouns. |
| Test bookings marked and deleted with the car (4) | A (rentals) | mig `1831_r35g_test_bookings`, `0046_supply_manual_rentals`, table `deleted_booking_requests` | Adapt: rentals; rename CarmaCars nouns. |
| Data health checks (17) (4) | A (own checks) | mig `0441_data_health` (`app.data_health`, `data_health_fix`), `ch/11-07-data-health.md`, Admin Today card | Adapt: own checks; rename CarmaCars nouns. |
| Encrypted pay identity (SIN, void cheque) (5) | Y | mig `0931_r35x_field_shifts_pay` (`staff_pay_identity`), `0730`, `0022` (same pattern as payout accounts), `l/security/` | Take as is; rename CarmaCars nouns. |
| Public sign-in code limits (5) | Y | mig `0091_phone_sign_in` (`signin_phone_*`, `signin_confirm_*`), `0154` (`esign_code_minutes`), `s/auth-sms.ts` | Take as is; rename CarmaCars nouns. |
| Never-send-twice guard on staff and customer messages (5) | Y | mig `0900_r35v_fewer_repeats` (`notify_repeat_window_minutes` 30, `notify_merge_window_minutes` 2, `notify_reminder_confirm_gap_hours` 12), `l/email-combine.ts`, `ch/11-08-r35-fewer-repeat-messages.md` | Take as is; rename CarmaCars nouns. |
| Company address on documents (5) | Y | mig `0079` | Take as is; rename CarmaCars nouns. |
| Microphone allowed for the site's own pages (5) | Y | `l/security/csp.ts`, `web/scripts/serve.mjs`, security blueprint | Take as is; rename CarmaCars nouns. |
| Scraper guard on long-tail pages (5) | Y | `web/custom-worker.ts`, `l/edge/{scraper-guard,bot-shield,crawlers}.ts`, `wf/cf-logs.yml`, `ch/2026-11-06-r27b-load-guard.md`, `ch/2026-11-06-r27b-load-texts-emails.md` | Take as is; rename CarmaCars nouns. |
| Database capacity for staff: public slots and cached-only mode (5) | Y | mig `0535`, `web/custom-worker.ts`, `l/edge/scraper-guard.ts`, `wf/vps-health.yml` | Take as is; rename CarmaCars nouns. |
| Image optimizer path closed (5) | Y | mig `1600`, `l/file-sniff.ts`, `99_r35sec_security.sql` | Take as is; rename CarmaCars nouns. |
| One door for portals and second-factor rule (6) | Y | mig `0030_admin_portal`, `0031_staff_investor_portals` (`app.door`, `app.admin_begin`, `app.admin_do`, `app.admin_save`, `app.admin_list`, `app.admin_read`, `request_response_target_minutes` 120) | Take as is; rename CarmaCars nouns. |
| Function switcher and portals a person has (6) | Y | mig `0033_gap_close`, `0036_sign_in` (`app.view_as_start`, `app.person_portals`, `app.admin_invite_account`, `app.admin_account_link`, `app.verify_accounts`, `app.admin_rail_counts`), `ch/2026-10-14-sign-in.md` | Take as is; rename CarmaCars nouns. |
| Renter account registration (6) | Y | mig `0027_web_app`, `0028_renter_portal`, `0034` | Take as is; rename CarmaCars nouns. |
| Session refresh, landing and link handling (6) | Y | `web/src/lib/auth/edge-refresh.ts`, mig `0036_sign_in`, `ch/2026-10-14-sign-in.md` | Take as is; rename CarmaCars nouns. |
| Show/Hide password and region cookie notice (6) | Y | mig `0075_site_health_quiet`, `CookieBanner.tsx`, `custom-worker.ts` | Take as is; rename CarmaCars nouns. |
| Sign without confirming the account; fix a wrong phone while signing (6) | Y | mig `0183`, `f/signing/EsignFlow.tsx` | Take as is; rename CarmaCars nouns. |
| Everyone's profile: display name and legal-name change (6) | Y | mig `0812`, `f/portal/SelfProfile.tsx` | Take as is; rename CarmaCars nouns. |
| Admin portal menu and To do (7) | A | mig `0053`/`0054`, `ch/2026-10-16-legal-review-admin-redesign.md` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Portal cleanup: shared frame (7) | A | `web/src/features/portal/Chrome.tsx` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Portal design system rules (7) | A | `web/src/components/portal-ui/`, `portal-ui.css`, `pt--lux`, `pt--renter`, mig `0150`, `0152` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Which staff agreement a person signs (7) | A | mig `0197`, `f/person-agreements/model.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Booking page "Next step" and More actions menu (7) | Y | `f/admin/{next-step.ts,NextStep.tsx}`, `next-step.test.ts`, e2e `offers-and-rentals.spec.ts` | Take as is; rename CarmaCars nouns. |
| Page groups, sections and the revamped look (7) | A | `f/admin/{hubs,revamp,settings-index/groups,ui}.ts(x)`, `f/staff/nav.ts`, mig `0450_row_car_photos`, `0451_fewer_pages_guides`, e2e `fewer-pages.spec.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Bookings area structure (Now / All bookings) (7) | Y | `ch/2026-11-06-bookings-now` | Take as is; rename CarmaCars nouns. |
| Customer portal menus: at most five links, merged tabs (7) | Y | `f/portal-nav/tabs.ts` (`movedTo`), `f/portal/menu.ts`, `f/owner/menu.ts`, `f/investor/menu.ts`, `tests/e2e/portals-revamp.spec.ts`, `ch/2026-11-06-portals-revamp.md` | Take as is; rename CarmaCars nouns. |
| View as matches the person's own portal (7) | Y | mig `0325`, `tests/e2e/signin.spec.ts` | Take as is; rename CarmaCars nouns. |
| Staff parity and Visitors tabs (7) | Y | mig `0500`, `0501`, `99_consolidation.sql`, `f/admin/hubs.test.ts`, `f/staff/nav.test.ts` | Take as is; rename CarmaCars nouns. |
| Choose a portal and no renter portal for Admins (7) | Y | `f/access/PortalChooser.tsx`, `cc_last_portal` | Take as is; rename CarmaCars nouns. |
| One shared page per object, one filter rule (7) | Y | `f/booking-page`, `f/vehicle-page`, `f/listing-page`, `f/requests-page`, `f/list-filters`, mig `0600`, `0620`, `tests/e2e/shared-pages.spec.ts` | Take as is; rename CarmaCars nouns. |
| Small pop-ups on a schedule: 'What's new' (8) | Y | mig `2730_r43_whats_new`, `f/whats-new`, `s/whats-new.ts`, `l/whats-new.ts`, `sa/whats-new.ts`, `docs/releases/` | Take as is; rename CarmaCars nouns. |
| Sort control on every list (8) | Y | mig `2580_r41_newest_first`, `l/sort.ts`, `f/list-filters` | Take as is; rename CarmaCars nouns. |
| Motion layer (8) | Y | mig `0070`, `web/tests/e2e/motion.spec.ts` | Take as is; rename CarmaCars nouns. |
| Photos shrunk in the browser before upload (8) | Y | `l/image-shrink.ts` (unit tests) | Take as is; rename CarmaCars nouns. |
| Class pickers read the real class list (8) | A | mig `0233_vehicle_classes_everywhere` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Staff screen polling pace (8) | Y | `l/poll/poll.ts`, `ch/2026-11-06-owner-todo-usage-noise.md` | Take as is; rename CarmaCars nouns. |
| Error page says whose problem it is (8) | Y | `app/error.tsx`, `app/global-error.tsx`, `l/client-error/ErrorPanel.tsx`, `recover.ts` | Take as is; rename CarmaCars nouns. |
| No jump to the top on same-page clicks (8) | Y | `components/{Link,GetForm,QuickRange,DateInput,DateRangePicker}.tsx`, `l/nav/same-page.ts`, `l/nav/nav.test.ts` | Take as is; rename CarmaCars nouns. |
| One primary action, the rest under More (8) | Y | `f/admin/{MoreMenu.tsx,jumpPages.ts}`, `components/BrandMark.tsx`, classes `hd-act`/`hd-lbl` | Take as is; rename CarmaCars nouns. |
| Moments of motion (8) | Y | mig `1055`, `src/features/motion` | Take as is; rename CarmaCars nouns. |
| Booking and checklist progress motion (8) | Y | mig `2130`, `features/motion/Progress.tsx` | Take as is; rename CarmaCars nouns. |
| Notification timing settings (9) | Y | mig `0018_notifications` (`notify_*`), `0430_booking_moments` (`notify_pickup_soon_hours` 2, `notify_return_soon_hours` 3, `notify_late_first_minutes` 15, `notify_pickup_unrecorded_minutes` 30, `notify_not_back_minutes` 15), `/admin/settings` Text alerts + Program > Email and notifications | Take as is; rename CarmaCars nouns. |
| Email capacity wording (9) | Y | mig `1501_r35c_email_capacity`, `0043_email_cap` (`notify_count_auth_emails`), `0531`, `1750_r35_email_cloudflare_first` (`notify_cf_daily_budget`, `cf_email_enabled`), `2570_r41_ses` (`email_ses_daily_max`, `email_ses_marketing`), `2600`, `f/usage` (`emailCapLabel`) | Take as is; rename CarmaCars nouns. |
| Email footer contact values (9) | Y | mig `2427_r40_outbox_contact_values`, `1851_r35g2_phone_number`, `emails/build.mjs` | Take as is; rename CarmaCars nouns. |
| Event to outbox engine (9) | Y | mig `0018_notifications`, `0023_notification_wiring`, `0017` (`app.emit_event`), tables `notification_outbox`, `notification_catalogue`, `staff_digest_items`, `notifications`, `notification_preferences` | Take as is; rename CarmaCars nouns. |
| Send priority classes and daily cap rules (9) | Y | mig `0018` (`notify_daily_cap`, `notify_monthly_cap`, `notify_class_limits`, `notify_marketing_*`, `notify_backoff_minutes`, `notify_sending_lock_minutes`, `notify_max_attempts`), `0043_email_cap`; function `app.outbox_claim` | Take as is; rename CarmaCars nouns. |
| Notification exception thresholds (9) | Y | mig `0018`, `0023_notification_wiring` (`app.notify_followups`) | Take as is; rename CarmaCars nouns. |
| Email duplicate-avoidance wiring rules (9) | Y | mig `0023`, `0018`, `ch/0018_notifications.md` | Take as is; rename CarmaCars nouns. |
| Reply-to resolution order (9) | A | mig `0025`, `0026_reply_to_alignment` (`email_aliases`, `email_reply_to`, `app.email_reply_to_for`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Hand-added charge line emails (9) | Y | mig `0024_gap_fixes` (`app.manual_charge_after`, `app.ntf_payload_base`) | Take as is; rename CarmaCars nouns. |
| Marketing waits for the mailing address (9) | Y | mig `0034_audit_fixes`, `0035_launch_audit` (`app.outbox_claim`, `public.server_unsubscribe`) | Take as is; rename CarmaCars nouns. |
| Staff reply and renter reply on a booking (9) | Y | mig `0033_gap_close` (`app.staff_send_message`, `public.renter_send_message`, `public.my_booking_messages`) | Take as is; rename CarmaCars nouns. |
| Text alert opt-out confirmations and quiet hours (9) | Y | mig `0096` | Take as is; rename CarmaCars nouns. |
| Unstaffed-function emails go to Admins in their digest (9) | Y | mig `0322`/`0583`, `app.staff_fallback_urgent`, `ch/2026-11-06-owner-todo-usage-noise.md` | Take as is; rename CarmaCars nouns. |
| Cloudflare-first email budget release (9) | Y | mig `0535`, `send-outbox` Edge Function | Take as is; rename CarmaCars nouns. |
| Notification speed: settings read once (9) | Y | mig `0827` | Take as is; rename CarmaCars nouns. |
| Quiet-hours summary (9) | Y | mig `0970` | Take as is; rename CarmaCars nouns. |
| Text template and missed-call settings (10) | A (shared line) | mig `0085_quo_phone` (`phone_sms_*`, `phone_missed_call_*`, `phone_ai_*`, `phone_link_visitors`), `0096` (`sms_*`, STOP/START confirm texts), `0190` (`phone_quo_contacts`), `0500` (`phone_quo_buttons`) | Adapt: shared line; rename CarmaCars nouns. |
| Text button sends once (10) | Y | mig `0535` (`app.phone_compose`), `QuoButtons.tsx`, `/api/staff/phone`, `s/phone.ts`, `l/postgrest.ts`, `friendly.ts` | Take as is; rename CarmaCars nouns. |
| Visitor signal thresholds as settings (12) | Y | mig `0060_live_visitors_chat` (`visitor_live_minutes`, `visitor_spree_cars`, `visitor_spree_minutes`, `visitor_returning_visits`, `visitor_offer_no_answer_hours`, `visitor_proposal_opens`, `visitor_pay_left_minutes`, `visitor_request_stopped_minutes`, `visitor_followup_tasks`), `0103` (`visitor_heartbeat_seconds`) | Take as is; rename CarmaCars nouns. |
| Lead alert burst and money alert rules (12) | Y | mig `0460_lead_alerts` (`notify_lead_new`, `notify_lead_burst_count`, `notify_lead_burst_minutes`), `0462` (`alert_money_threshold_cents`, `alert_escalate_minutes`, `alert_brief_enabled`), `0465` (`alert_complaint_words`), `0466` (`alert_burst_count`) | Take as is; rename CarmaCars nouns. |
| Next lead order and old leads (12) | Y | mig `1152`, `2428_r40_old_leads_in_pool`, `0950` (`app.sl_open_pool`), `2411_r40_leads` | Take as is; rename CarmaCars nouns. |
| Lead intent score settings (12) | Y | mig `1506_r35c_lead_intent` (`app.intent_extract`, `intent_scores`, `app.job_intent`, `intent_hot_score`, `intent_warm_score`), `1703_r35fix_intent_channels`, `s/intent-ai.ts`, `f/intent` | Take as is; rename CarmaCars nouns. |
| My sales figures and first-reply target (12) | Y | mig `0057` (`app.sales_figures`, `app.sales_revenue_cents`, `request_response_target_minutes`), `/va/my-sales`, `/admin/staff/[id]/sales` | Take as is; rename CarmaCars nouns. |
| What is recorded, privacy of visitor signals (12) | Y | mig `0060_live_visitors_chat`, `web/src/lib/track/shared.ts` | Take as is; rename CarmaCars nouns. |
| Beacon path and rate limits (12) | Y | mig `0060` | Take as is; rename CarmaCars nouns. |
| Visitor follow-up tasks (12) | Y | mig `0060` | Take as is; rename CarmaCars nouns. |
| Contact capture rules (what, when, limits) (12) | Y | mig `0090_contact_capture`, `useCapture`, `api/capture` | Take as is; rename CarmaCars nouns. |
| Account opened by a captured form (12) | Y | mig `0090` | Take as is; rename CarmaCars nouns. |
| Unverified session (cc-pending) threat model (12) | Y | mig `0090` | Take as is; rename CarmaCars nouns. |
| "Continue your request" email and retention (12) | Y | mig `0090` | Take as is; rename CarmaCars nouns. |
| Extra tracking events for signals (analytics consent only) (12) | Y | mig `0086`, `web/src/lib/track/shared.ts` | Take as is; rename CarmaCars nouns. |
| Live heartbeat and "on the site now" (12) | Y | mig `0103_live_visitors_heartbeat` | Take as is; rename CarmaCars nouns. |
| Name a live visitor (12) | A | mig `0190_quo_contacts_visitor_names` (`app.visitor_who`, `app.visitor_chat_name`, `app.assert_live_staff`, `live_name`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Live chat counts, alerts and auto-close (12) | Y | mig `0370`, `0371`, `app.job_chat_auto_close`, `chat_counts` | Take as is; rename CarmaCars nouns. |
| Visitors page (Live now, History, map) and Show contact (12) | A | mig `0311`, `/admin/visitors`, `f/live/contact.ts`, `f/live-map/model.ts`, suites `live-map.spec.ts`, `visitor-history.spec.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner leads from the application as it is filled in (12) | A | mig `0344`, `f/owner/apply-schema.ts`, `/list-your-car/apply`, `99_owner_unfinished_applications.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Missed calls and Hot visitors become leads (12) | Y | mig `0950`, `0969`, `app.job_capture` | Take as is; rename CarmaCars nouns. |
| Leads open to every salesperson: pacing and cap (12) | Y | mig `1152`, `app.sl_cap` | Take as is; rename CarmaCars nouns. |
| Search growth loop settings (13) | Y | mig `1860_r35g3_seo_loop` (`seo_click_goal`, `seo_low_ctr_pct`, `seo_low_ctr_min_impressions`, `seo_digest_on`), `2350` (`seo_striking_min_pos`, `_max_pos`), `2640` (`gsc_sync_on`, `gsc_rewrite_on`, `gsc_rewrite_daily_max`, `gsc_inspect_daily_max`), `1103`, `web/scripts/gsc-coverage.mjs`, `gsc-search.mjs`, email `staff_seo_digest` | Take as is; rename CarmaCars nouns. |
| IndexNow and sitemap limits (13) | Y | mig `0097` (`indexnow_*`), `1101_r35m_indexnow_backoff`, `0095` (`place_sitemap_file_urls`, `place_hubs_index`) | Take as is; rename CarmaCars nouns. |
| Listing publish gate and redirects (13) | Y | mig `0022` (`app.publish_listing`, `app.unlist_listing`, `listing_redirects`, `app.car_page`, `app.sitemap_rows`, `vehicle_listings` new columns) | Take as is; rename CarmaCars nouns. |
| Listing intake queue (13) | Y | mig `0022` (`listing_intakes`, `listing_jobs`, `provider_calls`, `app.claim_listing_jobs`, `app.review_listing`, `app.listing_cost_report`) | Take as is; rename CarmaCars nouns. |
| Editable site settings and content blocks (13) | A | mig `0022` (`site_settings`, `site_content_blocks`, `app.public_site_settings`, `app.public_site_content`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Listing worker, budgets and fallbacks (13) | Y | mig `0032_pipeline_documents` (`app.worker_claim_listing_jobs`, `app.listing_budget`, `app.listing_job_context`, `app.retry_listing_job`, `provider_calls.units`), `web/src/features/listing/worker.ts`, `/api/jobs/listing`, `custom-worker.ts` | Take as is; rename CarmaCars nouns. |
| Licence plate cover on listing photos (13) | Y | mig `0042` (`vehicle_photos.plate_*`, `app.photo_plate_record`, `app.listing_plate_problems`), `features/listing/PlateEditor.tsx`, `POST /api/listing/plate` | Take as is; rename CarmaCars nouns. |
| Car copy written by itself: facts, structure, checks (13) | Y | mig `0061_seo`, `web/src/features/seo/copy.ts`, `CarCopyPanel` | Take as is; rename CarmaCars nouns. |
| Guides (articles) and technical SEO details (13) | Y | mig `0061`, `0068`, `web/tests/lint/seo-audit.mjs` | Take as is; rename CarmaCars nouns. |
| Vehicle page sitemaps, IndexNow sweep, cost guardrails (13) | Y | mig `0097`, `web/src/lib/edge/page-cache.ts` | Take as is; rename CarmaCars nouns. |
| IndexNow back-off and hub sitemap (13) | Y | mig `0104_audit3_fixes`, `0102`, `web/src/server/seo-job.ts` | Take as is; rename CarmaCars nouns. |
| Intent landing pages and matching rules (13) | Y | mig `0095`, `web/src/features/seo/` | Take as is; rename CarmaCars nouns. |
| AI crawler robots, llms.txt facts, answer blocks (13) | Y | `web/src/features/seo/crawlers.ts`, `facts.ts`, `llms.ts`, `web/src/components/AnswerBlock.tsx` | Take as is; rename CarmaCars nouns. |
| Root-level sitemaps and Search Console submission plan (13) | Y | mig `0124`, `.github/workflows/gsc.yml`, `web/scripts/gsc.mjs` | Take as is; rename CarmaCars nouns. |
| Stable public fleet order (13) | Y | mig `0126_fleet_order` | Take as is; rename CarmaCars nouns. |
| Search scope Full/Core and the crawler CPU guard (13) | Y | mig none for the scope (`program_settings.search_scope`), `l/edge/crawl-scope.ts`, `l/edge/bot-shield.ts`, `/admin/settings` Vehicle pages | Take as is; rename CarmaCars nouns. |
| Index coverage buckets and IndexNow sizes (13) | Y | mig `1101`, `1103`, `features/seo/coverage.ts` | Take as is; rename CarmaCars nouns. |
| Positive SEO copy rule and car data (13) | Y | mig `2000`, `2001` | Take as is; rename CarmaCars nouns. |
| Booking request form limits (14) | A (rental requests) | mig `0019_booking_app` (`booking_min_notice_minutes`, `booking_open_request_limit`, `max_additional_drivers`, `max_baby_seats`, `request_note_max_chars`, `info_request_reply_hours`), `2670_r42_request_failures` | Adapt: rental requests; rename CarmaCars nouns. |
| Site facts from settings (14) | A | mig `0027_web_app` (`public.site_facts`, `public.handover_places`, `public.delivery_origin`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sample cars kept out of search (14) | Y | mig `0035_launch_audit`, `0054` (`vehicles.is_sample`, `app.public_car_page`, `app.public_sitemap`) | Take as is; rename CarmaCars nouns. |
| Sample cars show/hide and enquiry (14) | A | mig `0065` sample cars back, `sample-cars.spec.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sample photos for cars without photos (14) | Y | mig `0054`, `0065` | Take as is; rename CarmaCars nouns. |
| Real cars look like sample cars (page format) (14) | Y | mig `0073_real_car_listing_format`, `0074_car_seo_unique`, `web/src/app/cars/[slug]/page.tsx` | Take as is; rename CarmaCars nouns. |
| Studio stand-in images for real cars (14) | Y | mig `0073`, `web/src/features/listing/worker.ts` | Take as is; rename CarmaCars nouns. |
| Car card photo hover and swipe (14) | Y | `l/card-photos.ts`, `Effects`, `.car-card__deck`, `tests/e2e/card-photos.spec.ts` | Take as is; rename CarmaCars nouns. |
| Renter quick links and licence link in emails (14) | Y | mig `0681`, `f/portal/quick-links.ts` | Take as is; rename CarmaCars nouns. |
| Logo watermark on public car photos (14) | Y | `pages.css`, `f/brand/draw-logo.ts` | Take as is; rename CarmaCars nouns. |
| Customer reviews added from outside, with ratings on pages (14) | Y | mig `2002` | Take as is; rename CarmaCars nouns. |
| Legal review changes (0053) (18) | A | mig `0052`, `0053` (`supabase/tests/33_legal_review.sql`), `web/src/server/signature-lines.ts`, `web/src/features/legal-review.test.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Legal name alone on invoices, receipts and statements (18) | A | mig `0321`, `0322`, `f/documents/pdf.ts`, `pdf-company.test.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Listing publish settings (21) | A (listings) | mig `0022_owners_forms_listings` (`listing_*`), `0070` (`listing_publish_new_cars_automatically`), `0040` (`listing_similarity_*`), `0042` (`listing_plate_check_required`), `0087_car_defaults` (`fleet_number_prefix`, `fleet_number_first`) | Adapt: listings; rename CarmaCars nouns. |
| Retry and process photos without the resize service (21) | A (listings) | mig `2372_r38_photos_without_resize_service` (`app.listing_photos_reprocess_local`), `1050_r35s2_showroom_v2_photos`, `0568` (`listing_photo_enhance`), `1050` (`listing_cf_transformations`), `i/photos/local.ts` | Adapt: listings; rename CarmaCars nouns. |
| First photo is the exterior front (21) | A | mig `2690_r43_primary_photo`, `2100_r36x_listing_covers` (`listing_cover_model_prompt`, `listing_cover_flyer`), `2200_r36b_missing_angle` (`listing_angle_prompt`), `0990` (`listing_showroom_ai_model`, `listing_showroom_ai_daily`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner application and situations (21) | A | mig `0022_owners_forms_listings` (`app.submit_owner_application`, `app.add_owner_vehicle`, `onboarding_situations`, `owner_private_details`, `app.submit_lead`, `leads`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| VIN-first entry and decode fallback (21) | Y | mig `0082_vin_first_entry`, `web/src/features/vin/` | Take as is; rename CarmaCars nouns. |
| After a car is added (hook) and colour reading (21) | Y | mig `0082` | Take as is; rename CarmaCars nouns. |
| Trim lists, gearbox and seats confirmation (21) | Y | mig `0094` release 3, `web/src/features/vin/vin.ts` | Take as is; rename CarmaCars nouns. |
| Cars on sample photos: use the handover photos (21) | A | mig `0236_photos_needed`, `s/actions/listing.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Ownership permit read from a photo (21) | A | mig `0290_permit_read`, `f/vehicles/{permit-read.ts,PermitScan.tsx}`, `api/permit/read` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Published listings always have a slug (21) | Y | mig `0310_listing_slug_verify_link`, suite `99_listing_slug_verify_link.sql` | Take as is; rename CarmaCars nouns. |
| VIN by barcode or photo (21) | Y | mig `0560`, `f/vin/{VinScan.tsx,vin-read.ts}`, `/api/vin/read`, `public/vendor/zxing-wasm-3.1.6` | Take as is; rename CarmaCars nouns. |
| One model per car family (21) | A | mig `0520`, `f/vin/model-family.ts`, `99_model_family.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Reframed photos return to the site (21) | Y | mig `0661` | Take as is; rename CarmaCars nouns. |
| Unanswered queue (26) | Y | mig `1061_r35k_clock_partners_unanswered` (`unanswered_sla_minutes`), `2321_r37_calls_first`, `/admin/unanswered`, `/staff/unanswered`, `f/unanswered` | Take as is; rename CarmaCars nouns. |
| Bug report (26) | Y | mig `2340_r37_bug_reports`, `sa/bug-reports.ts`, `f/bug-report`, `api/bug-report` | Take as is; rename CarmaCars nouns. |
| Release 'What's new' feed for staff (26) | Y | mig `2730_r43_whats_new`, `docs/releases/*.md`, `scripts/gen-release-notes.mjs` | Take as is; rename CarmaCars nouns. |
| Scheduled operations jobs (26) | Y | mig `0020` (`app.job_ops_watch`, `app.job_deposits_due`, `app.job_expiry_watch`, `app.job_reconcile`), `0015` | Take as is; rename CarmaCars nouns. |
| Staff scorecard (26) | Y | mig `0033` (`app.staff_scorecard`), `/va/scorecard`, `/admin/staff/[id]/scorecard` | Take as is; rename CarmaCars nouns. |
| Find a renter, staff quotes, Turo trip import (26) | Y | mig `0033` (`app.staff_quote_request`, `app.save_turo_trip`), `/va/renters`, `/va/quotes/new`, `/va/turo` | Take as is; rename CarmaCars nouns. |
| Renter document review without a task (26) | Y | mig `0078` | Take as is; rename CarmaCars nouns. |
| Nobody real on staff yet and tasks close by rule (26) | Y | mig `0078` | Take as is; rename CarmaCars nouns. |
| To do grouping and stale duplicate flags (26) | Y | mig `0104` | Take as is; rename CarmaCars nouns. |
| Staff To do without stale or duplicate tasks (26) | Y | mig `0325`, `app.task_merge_new`, `l/portal-ui/time.ts` | Take as is; rename CarmaCars nouns. |
| Address autofill and official-form coverage tests (28) | Y | `f/forms/address-coverage.test.ts`, `f/official-forms/not-mapped.ts`, `f/blindspot/boxes.ts` | Take as is; rename CarmaCars nouns. |
| Time-of-day-proof database tests (28) | Y | `supabase/tests/99_now_board.sql`, `99_lead_time_partner_pricing.sql` | Take as is; rename CarmaCars nouns. |
| No sideways scroll crawl (28) | Y | `web/src/styles/core.css`, `web/tests/lint/crawl-roles.mjs` | Take as is; rename CarmaCars nouns. |

### Rows in R2

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Self-QA checks (2) | A | `web/scripts/selfqa-checks.mjs`, `l/selfqa-checks.test.ts` | Money totals and data shapes once payments exist |
| Data health nightly (3) | Y | mig `0441_data_health`, `0442_data_health_guides`, `ch/11-07-data-health.md` | Port `0441`/`0442` checks for this business's tables |
| Status flows table + history (4) | Y (rentals) | mig `0011_status_flows` | Port `0011_status_flows` engine; this business's statuses |
| Limited views (5) | Y | mig `0012_security`, `docs/permissions.md` | security_barrier views for staff who see rows but not money columns |
| Approval and money-limit guards (5) | Y | mig `0012_security`, `0011_status_flows`, `0970_r35z_roles_alerts` | Refund limits by role, no self-approval |
| In-window access (5) | A (active rental) | `docs/permissions.md` s2 | Support sees a renter's data only while a rental is active or a dispute is open |
| Signed file links (5) | Y | `i/storage/sign.ts`, `app/d/[token]`, `app/files/[kind]/[key]`, `api/storage/[...key]` | Port `i/storage/sign.ts`, `app/d/[token]` |
| View-as (read-only) (5) | Y | `l/security/view-as-guard.ts`, `s/view-as.ts`, `api/view-as/{start,exit}`, mig `0036_sign_in`, `2425_r40_view_as_unonboarded_field`, `/read-only` | Port `l/security/view-as-guard.ts`, `s/view-as.ts`, `/read-only` |
| Forced acceptance of updated terms (5) | Y | mig `0721_updated_terms_acceptance`, `f/terms`, `s/terms.ts`, `/admin/settings/terms` | Port `0721`, `f/terms`, `s/terms.ts` |
| Account deletion (5) | Y | `sa/account-deletion.ts`, mig `0390_native_apps`, `0391_native_apps_guides` | Port `sa/account-deletion.ts` with customer accounts |
| Owner fee privacy (5) | A (platform fees) | mig `1830_r35g_owner_fee_privacy`, `0156_owner_hide_revenue` | A lister sees their payout and the platform fee, never the renter-side service fee breakdown beyond the total |
| Google OAuth sign-in (6) | Y | `s/oauth-sign-in.ts`, `l/auth/oauth.ts`, `app/auth/{oauth,callback}` | Most marketplace sign-ups come by Google |
| Security notice emails (6) | Y | emails `account_security_notice`, `owner_bank_details_changed` | Port `account_security_notice` |
| Change own sign-in email (6) | Y | mig `0742_r33h_change_own_email` | Port `0742` |
| Customer (renter) portal (7) | A (rentals both sides) | `web/src/app/account/*`, `f/portal`, mig `0028_renter_portal`, `0152_renter_portal_design`, `0452_portals_guides`, `1203_r35h_still_needed`, `2422_r40_guides` | One account portal with both sides: My rentals (renter) and My listings (lister) |
| Supplier (owner) portal (7) | A (lister portal) | `web/src/app/owner/*`, `f/owner`, mig `0029_owner_portal`, `0150_owner_investor_portal_design` | Lister portal: listings, calendar, requests, earnings, payouts, statements |
| Bookings search (8) | A | mig `0200_bookings_search` | Search by number, name, phone, email |
| XLSX/CSV/ZIP export (8) | Y | `l/xlsx.ts`, `l/zip.ts`, `app/admin/reports/export`, `api/payments/export` | Port `l/xlsx.ts`, `l/zip.ts` |
| PDF generation (8) | Y | `s/pdf-jobs.ts`, `api/jobs/pdf`, mig `0032_pipeline_documents` | Port `s/pdf-jobs.ts`, `api/jobs/pdf`, pdf-lib |
| Limit-reached falls back to text (9) | Y | mig `0212_email_limit_texts` | Port `0212` through the hub comms gateway |
| Text alerts (customer choice) (9) | Y | mig `0096_text_alerts`, `sa/notify-channel.ts`, `/account/notifications`, `/owner/notifications` | Port `0096`, `sa/notify-channel.ts` |
| Staff digests (9) | A | emails `staff_digest_*`, `staff_weekly_summary`, `emails/src/emails/_digest.mjs`, `f/notifications`, mig `0583_email_volume` | Port `_digest.mjs` and `staff_digest_*` for this business's roles |
| One alert per booking moment (9) | A | mig `0970_r35z_roles_alerts` | Port `0970` collapse rule |
| Reminders engine (9) | Y | mig `0181_no_evening_reminder`, `0199_interview_reminder_text_only`, `2590_r41_reminders` | Port `2590_r41_reminders` |
| Calendar invites (ICS) (9) | Y | `api/booking-ics/[token]`, `api/townhall-ics`, `api/ical/[token]` | Port `api/booking-ics/[token]` |
| Booking moments messages (9) | A | mig `0430_booking_moments`, emails `renter_trip_started`, `renter_trip_checkin` | Port `0430` |
| Owner trip-complete email (9) | A | mig `2620_r41_owner_trip_email`, emails `owner_trip_completed`, `owner_weekly_summary` | Lister emailed when the rental completes, with the payout line |
| Transactional texts (10) | A (shared line) | mig `0085_quo_phone`, `0213_deposit_link_text`, `f/phone/templates.ts`, `scripts/deploy/quo.mjs` | Send through `POST hub/internal/v1/comms/text`; signed with the staff member's name; STOP is all-business (10b) |
| Call lanes (Fleet vs CS) (10) | A (T&S vs support) | mig `0970_r35z_roles_alerts`, `/staff/fleet/calls` | Lanes by function for this business |
| Email the customer from the portal (10) | A | `f/messages`, mig `0187_portal_emails_deposits`, emails `renter_staff_message`, `insurance_staff_message` | Port `f/messages`, `0187`, `renter_staff_message` |
| Auto leads (12) | A | mig `0741`, `0950`, `2670` | Port `0741`, `0950`, `2670` sources |
| Bulk assignment (12) | Y | mig `2411_r40_leads` | Port `2411_r40_leads` bulk part |
| Whole person on the lead (12) | Y | mig `2411_r40_leads`, `0850_r35r_activity_log`, `f/activity` | Port `2411`, `0850`, `f/activity` |
| Person signals timeline (12) | Y | mig `2411_r40_leads` | Port `2411` timeline |
| Sales dashboard + leaderboard (12) | Y | `f/sales-leads/SalesDashboard.tsx`, `f/townhall/Townhall.tsx`, mig `0950`, `0970` | Port `f/sales-leads/SalesDashboard.tsx` |
| No credit for support (12) | Y | mig `2330` | Port `2330` |
| Request-failure follow-up (12) | Y | mig `2670`, `2671` | Port `2670`, `2671` |
| One offer per request (16) | A | `f/offers`, `/admin/offers/new`, `/staff/offers/new`, `/staff/quotes/new`, mig `0129`, `0177`, `1300` | Port `f/offers`, `0129`, `0177`, `1300` |
| Choices drive charges (16) | A | mig `0250`, `ch/11-04-send-an-offer-one-flow.md` | Port `0250` |
| Offer expiry, reminders, reopen (16) | A | mig `0502`, `0569`, `0741`, emails `renter_offer_*` | Port `0502`, `0569`, `0741`, `renter_offer_*` |
| Instant book / Book now choice (16) | Y | mig `1304`, `2430`, `s/book-now.ts` | Lister turns on instant book per listing; verified repeat renters only |
| Book it now (staff override) (16) | A | mig `0770`, `0810`, `/admin/bookings/new` | Staff create a rental for a renter |
| Booked when accepted (16) | A | mig `0540`, `0184` | Port `0540` |
| Drafts (finish later) (16) | Y | mig `0148` | Port `0148` |
| Manual rentals + rentals in progress (16) | A | mig `0046`, `0072`, `0195`, `/staff/field/rentals/new` | Port `0046`, `0072`, `0195` |
| Placeholders and conflicting dates (16) | Y | mig `0283`, `0284` | Port `0283`, `0284` |
| Calendar (Admin/staff) (16) | Y | `/admin/calendar`, `/staff/calendar`, `f/calendar` | Availability calendar per listing; lister blocks dates |
| Bookings > Now (16) | Y | `f/bookings-now`, `s/bookings-now.ts`, `api/staff/bookings-now`, mig `0330`, `0332` | Port `f/bookings-now`, `0330`, `0332` |
| Booking page (six sections) (16) | A | `/admin/bookings/[number]`, `f/booking-page`, `f/booking-sections` | Port `f/booking-page`, `f/booking-sections` |
| Renter walkthrough + Do this next (16) | Y | `/account/bookings/[number]/walkthrough`, `f/walkthrough`, mig `0291`, `1203`, `2422` | Port `f/walkthrough`, `0291`, `1203`, `2422` |
| Cancellation tiers + non-refundable (16) | A | `/account/bookings/[number]/cancel`, mig `0003`, `0241` | Port `0003`, `0241` |
| Pricing: rate cards + overrides (16) | A | mig `0003`, `0271`, `/admin/vehicles/bulk-rates`, `f/rates` | Port `0003`, `0271`, `f/rates` |
| Tax rules (16) | A | mig `0112`, `0175`, `0873`, `1105` | Port `0112`, `0175`, `0873`, `1105` |
| Secondary contact (16) | Y | mig `1302` | Port `1302` |
| Stripe payments (17) | Y | `i/payments/stripe.ts`, `s/pay-card.ts`, `/account/bookings/[number]/pay`, `s/stripe-events.ts`, `api/webhooks/stripe` | `kit/payments` Checkout + port `s/pay-card.ts`, `s/stripe-events.ts`, pay page |
| Pay links (17) | Y | `/pay/[token]`, `s/{paylink,pay-token}.ts`, mig `0260` | Port `/pay/[token]`, `s/{paylink,pay-token}.ts`, `0260` |
| One card charge (17) | Y | mig `0680` | Port `0680` |
| Sign and pay on one page (17) | Y | mig `0185`, `0750` | Port `0185`, `0750` |
| Card payments outside + Stripe link (17) | Y | mig `0201`, `1081` | Port `0201`, `1081` |
| Manual payments (cash, e-Transfer) (17) | Y | mig `0044`, `0970`, `sa/manual-records.ts` | Port `0044`, `sa/manual-records.ts` |
| Payments view (Finance) (17) | Y | `/admin/payments`, `/staff/payments`, `f/money`, `api/payments/export`, mig `0151` | Port `/admin/payments`, `f/money`, `0151` |
| Credit card required + overrides (17) | Y | mig `0230` | Card on file before acceptance; debit and prepaid need a higher deposit |
| Deposit holds (17) | Y | `s/deposit-auto.ts`, `api/jobs/deposits`, mig `0261`, `0262`, `0541`, `0582`, `2650`, `0213` | Deposit hold per category setting (needs SHARED_TODO payments holds) |
| Refunds and disputes (17) | Y | mig `0005`, `0032`, `s/agreements/dispute-pack.ts`, email `renter_refund_issued`, `staff_dispute_opened` | Port `0005`, `s/agreements/dispute-pack.ts`, `renter_refund_issued`, `staff_dispute_opened` |
| Balance overdue chase (17) | Y | email `renter_balance_overdue` | Port `renter_balance_overdue` |
| Dev fake payments (17) | Y | `api/dev/fake-payments`, `i/payments/fake.ts` | `kit/payments` `FakeStripe`; port `api/dev/fake-payments` |
| In-house e-signature everywhere (18) | Y | `f/signing`, `s/signing/{certified,content,prepare}.ts`, `api/sign/prepare`, mig `0154`, `0186`, `0193`, `0720`, `0790` | Port `f/signing`, `s/signing/*`, `api/sign/prepare`, `0154`, `0186`, `0193`, `0720`, `0790` (SHARED_TODO: move to kit) |
| Sign links and sign-now (18) | Y | `/sign/agreement/[token]`, `/sign/driver/[token]`, `/sign/owner/[token]`, `/admin/bookings/[number]/sign-now`, `s/sign-requests.ts` | Port `/sign/agreement/[token]`, `s/sign-requests.ts` |
| Agreement generation, versions, wording per booking (18) | A | `s/agreements/{bundle,versions}.ts`, `s/agreement-auto.ts`, `api/jobs/agreements`, `api/agreement-version/[token]/[which]`, mig `0154`, `0178`, `0198`, `0542` | Rental terms accepted per booking (click-sign with the platform terms and the lister's rules) |
| Paper signature fallback (refused) (18) | Y | mig `0044`, `0790`, mig `0720` | No paper signature for anyone since `0720` (`app.no_paper_guard` refuses it); every agreement goes through e-signature; old paper records stay readable and voidable. |
| Document store (18) | Y | `f/documents`, `s/files.ts`, `app/*/documents/[id]`, mig `0001`, `0032`, emails `owner_document_due`, `staff_expiry_watch` | Port `f/documents`, `s/files.ts` |
| Forms drafts (18) | Y | mig `0022`, `0094` | Port `0022`, `0094` |
| Payouts (22) | Y | `/admin/payouts`, `/owner/payouts`, mig `0196`, `0238`, emails `owner_payout_sent`, `staff_payouts_due` | Payouts to listers through Stripe Connect Express (new; SHARED_TODO) |
| Booking split (22) | Y | mig `0007` | Rental split: lister share, platform fee, renter service fee |
| Reconciliation (22) | Y | `s/money-steps.ts`, `/admin/reconciliation`, `/staff/reconciliation` | Port `s/money-steps.ts`, `/admin/reconciliation` |
| Customer invoices (22) | Y | `/admin/invoices/new`, mig `1108` | Port `/admin/invoices/new`, `1108` |
| Fee audit at deploy (22) | A | `scripts/deploy/fee-audit.sh` | Port `fee-audit.sh` against this business's fee table |
| Guided actions (26) | Y | `sa/guided.ts`, mig `0078`, `ch/10-21-guided-actions.md` | Port `sa/guided.ts`, `0078` |
| Approvals (26) | Y | email `staff_approval_needed`, mig `0012` | Port `staff_approval_needed` |
| View-as and portals list (26) | Y | `/admin/portals` | Port `/admin/portals` |
| Data health nightly (29) | Y (hub watchdog, business signatures) | mig `0441` | With data health |
| Request failure retry (29) | Y (hub watchdog, business signatures) | mig `2670` | With request-failure follow-up |
| Expired holds fallback (29) | Y (hub watchdog, business signatures) | mig `2650` | With deposit holds |
| Staff inactivity lock (5) | Y | mig `1060_r35k_staff_onboarding` (`staff_inactive_lock_days` 10, `staff_inactive_warn_days` 7, `app.job_staff_inactivity`, `staff_profiles.last_seen_at`, `lock_reason`), `1062`, email `staff_inactivity_warning`, alert `staff_inactive_locked` | Take as is; rename CarmaCars nouns. |
| Drive API key kept hidden (5) | Y | mig `0781` | Take as is; rename CarmaCars nouns. |
| Assistant portal To do (Next up and lanes) (7) | A | mig `0158_va_portal_design` (guides only), `f/va/{QueueHome,FleetDay,lanes,carboard}.ts(x)`, `components/portal-ui/WaitTimer.tsx`, `styles/va.css` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Booking moments settings (9) | Y | mig `0430_booking_moments`, `ch/11-07-booking-moments.md` | Take as is; rename CarmaCars nouns. |
| Outbox decisions, consent and suppression (9) | Y | mig `0018` (`app.has_marketing_consent`, `app.email_suppressed`, `app.unsubscribe`, `app.outbox_record_bounce`) | Take as is; rename CarmaCars nouns. |
| Notification jobs and run keys (9) | Y | mig `0023_notification_wiring` (`app.job_notify_reminders`, `app.job_notify_scheduled`) | Take as is; rename CarmaCars nouns. |
| Text alert routing rules (9) | Y | mig `0096_text_alerts`, `web/src/features/phone/` | Take as is; rename CarmaCars nouns. |
| Alerts asked at the right moment (9) | Y | mig `0523` | Take as is; rename CarmaCars nouns. |
| People are tagged by what they are, not as renters (12) | Y | mig `0470`, `99_person_roles.sql` | Take as is; rename CarmaCars nouns. |
| Turnaround and cleaning blocks (16) | A (between rentals) | mig `0040_operations_gaps` (`turnaround_block_enabled`, `turnaround_block_minutes`), `0062` (`calendar_export_turnaround`) | Adapt: between rentals; rename CarmaCars nouns. |
| Late return is a staff choice (16) | A (rentals) | mig `2710_r42_handover_late`, `0480` (`late_fee_hourly_*`), `0130` (`booking_return_auto_charges`), `ch/11-12-r42-handover.md` | Adapt: rentals; rename CarmaCars nouns. |
| Offer lifetime and reminders (16) | Y | mig `0016_request_to_book` (`offer_expiry_hours`), `0018` (`notify_offer_reminder_hours`, `notify_offer_halfway_below_hours`), `0064` (`stale_request_expire`, `stale_request_email_renter`), `0569`, `0741` | Take as is; rename CarmaCars nouns. |
| Recovery emails (abandoned steps) (16) | Y | mig `0062` (`recovery_emails_enabled`, `recovery_request_hours`, `recovery_offer_hours`, `recovery_pay_minutes`, `recovery_change_hours`, `recovery_second_hours`, `recovery_max_emails`, `recovery_send_from_hour`, `recovery_send_until_hour`), emails `renter_recovery_request`, `_offer`, `_pay`, `_change` | Take as is; rename CarmaCars nouns. |
| Request that fails is kept (16) | Y | mig `2670_r42_request_failures` (`app.request_refusal`, `booking_request_failures`, `server_booking_request_failed`, `server_request_failures`), `2672`, `ch/11-12-r42-request-failures.md` | Take as is; rename CarmaCars nouns. |
| Licence and selfie requirements (16) | A (renter ID) | mig `0130` (`booking_licence_required`, `booking_licence_selfie_required`), `0602` (`licence_auto_approve`, `licence_primary_ontario`), `0019` (`other_licence_for_review`), `f/licence` | Adapt: renter ID; rename CarmaCars nouns. |
| Price and policy defaults (16) | Y | mig `0271_weekend_above_daily` (`weekend_premium_bps`), `0079` (`cancel_refund_*`), `0241` (`non_refundable_min_days`), `0058` (`custom_price_max_discount_bps`), `0064` (`default_km_allowance_per_day`), `0161` (`promo_default_valid_days`), `0230` (`card_types_accepted`), `1304` (`instant_book_repeat_enabled`, `instant_book_min_rentals`), `2430` | Take as is; rename CarmaCars nouns. |
| Booking status machine and database guards (16) | A | mig `0016_request_to_book` (`app.booking_before_write`, `app.request_booking`, `app.adjust_booking`, `app.reprice_booking`, `app.send_offer`, `app.approve_offer`, `app.request_offer_change`, `app.decline_booking_request`, `app.withdraw_offer`), `ch/0016_request_to_book.md` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Offer versions and booking history (16) | A | mig `0016` (`booking_offers`, `booking_events`, `app.log_booking_event`, `app.issue_offer`, `app.close_offer`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Expired offer closes the request, staff can reopen (16) | Y | mig `0016_request_to_book` (`offer_expiry_hours` 24, `app.job_offers_expire`), `0025_owner_answers` (`app.expire_offers`, `app.reopen_expired_request`) | Take as is; rename CarmaCars nouns. |
| Confirming one booking pushes competitors back (16) | Y | mig `0016` (`app.booking_request_after`) | Take as is; rename CarmaCars nouns. |
| Calendar blocking switch (16) | Y | mig `0016` (`bookings.blocks_calendar*`, `app.set_blocks_calendar`, `vehicle_calendar_blocks.removed_*`) | Take as is; rename CarmaCars nouns. |
| Availability, public calendar and master calendar (16) | Y | mig `0016` (`calendar_entries` view, `app.master_calendar`, `app.public_vehicle_calendar`), test `supabase/tests/04_rls.sql` | Take as is; rename CarmaCars nouns. |
| Promo codes (rules) (16) | Y | mig `0016` (`promo_codes`, `promo_redemptions`, `app.promo_code_problem`, `app.apply_promo_code`, `app.remove_promo_code`, `app.promo_discount_cents`, charge types `promo_discount`, `staff_discount`) | Take as is; rename CarmaCars nouns. |
| Who bears a discount (owner split) (16) | A | mig `0016` (`app.compute_booking_split` recreated) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Booking numbers and permission rules for the flow (16) | Y | mig `0016` (`booking_number_seq`, RLS on the seven new tables, `renter_bookings`/`owner_bookings` views) | Take as is; rename CarmaCars nouns. |
| Public request submission (one transaction) (16) | A | mig `0019_booking_app` (`app.submit_booking_request`, `bookings.request_key`, `request_details`), `ch/0019_booking_app.md` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Request rate limits (16) | Y | mig `0019` (`app.rate_limit`, `app.request_ip`, `app.public_rate_check`) | Take as is; rename CarmaCars nouns. |
| Quote and availability search (16) | A | mig `0019` (`app.price_quote`, `app.quote_booking`, `app.search_available`, `app.age_band`), `public` wrappers `quote_booking`, `search_available` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Browser vs server action split (16) | Y | mig `0019` section 1, `supabase/tests/04_rls.sql` | Take as is; rename CarmaCars nouns. |
| Agreement opening and signature records (16) | A | mig `0019` (`app.open_rental_agreement`, `app.record_signature`, `app.complete_signature_request`, `app.attach_signed_agreement`, `rental_agreement_number_seq`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Confirmation under a vehicle lock (16) | Y | mig `0019` (`app.record_booking_payment`, `app.confirm_unpaid_booking`, `app.booking_payment_capture_failed`, `webhook_events`) | Take as is; rename CarmaCars nouns. |
| Handover readiness roll-up and deposit waiver (16) | Y | mig `0019`, `0020`, `0019_0020_integration` (`app.waive_deposit`, `bookings.deposit_waived_*`, `app.complete_handover`) | Take as is; rename CarmaCars nouns. |
| Identity and coverage uploads and retention (16) | Y | mig `0019` (`verification_uploads`, `app.review_verification_upload`), `0020` (`verify_renter`) | Take as is; rename CarmaCars nouns. |
| Questions from staff on a request (16) | A | mig `0019` (`booking_info_requests`, `app.ask_booking_info`, `app.reply_booking_info`, `app.close_booking_info`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| One task per event (merged design) (16) | Y | `ch/0019_0020_integration.md`, mig `0019`, `0020` | Take as is; rename CarmaCars nouns. |
| Timing answers as defaults (16) | Y | mig `0025` (`booking_min_notice_minutes`, `turnaround_buffer_minutes`, `take_deposit_lead_minutes`, `app.add_opening_minutes`) | Take as is; rename CarmaCars nouns. |
| Vehicle classes, deposit tiers, km choices (16) | A | mig `0025` (`vehicle_classes`, `vehicle_class_links`, `deposit_tiers`, `km_allowance_choices`, `app.set_vehicle_classes`, `app.rate_card_choices`, `app.set_vehicle_deposit`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Age rule and percentage-of-rate fees (16) | Y | mig `0025` (`fee_defaults`, `app.fee_per_day`, `fee_types.change_vehicle`) | Take as is; rename CarmaCars nouns. |
| Delivery fee rules and airports (16) | Y | mig `0025` (`app.delivery_fee`, `app.apply_booking_places`, `app.set_booking_places`, `airports`, `bookings.pickup_location_kind`) | Take as is; rename CarmaCars nouns. |
| Review request hold on problem bookings (16) | Y | mig `0025` (`review_request_decisions`, `app.booking_review_problems`, `app.decide_review_request`, trigger `marketing_sends_review_guard`) | Take as is; rename CarmaCars nouns. |
| Additional driver signing links (versions) (16) | A | mig `0040` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| One turnaround between trips (16) | Y | mig `0042` (`app.vehicle_is_available`, `app.public_vehicle_calendar`, `app.sync_turnaround_block`, `app.turnaround_minutes`, `program_settings_one_turnaround`) | Take as is; rename CarmaCars nouns. |
| Hand-added rentals await signature (16) | Y | mig `0051`, `0053` (`app.booking_awaiting_signature`, `bookings_awaiting_signature_guard`) | Take as is; rename CarmaCars nouns. |
| Toll matching around placeholders (16) | A | mig `0046` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Double-booking clash check and feed failure (16) | Y | mig `0062` | Take as is; rename CarmaCars nouns. |
| Pickup fee default (16) | Y | mig `0079` | Take as is; rename CarmaCars nouns. |
| Listing gates relaxed (no roadblocks) (16) | Y | mig `0070_listing_no_roadblocks` | Take as is; rename CarmaCars nouns. |
| Rental already underway: case rules and tasks (16) | A | mig `0072_rentals_in_progress` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Draft autosave and Unfinished rentals (16) | Y | mig `0148_long_rentals_2` (`rental_drafts`), door `ops_read drafts/draft_get`, `ops_do draft_save/draft_close` | Take as is; rename CarmaCars nouns. |
| Hold the car while I finish (16) | Y | mig `0148` | Take as is; rename CarmaCars nouns. |
| Quick start at pickup (16) | A | mig `0148` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Merge duplicate renters (16) | Y | mig `0148`, door `ops_read renter_duplicates`, `ops_do renter_merge` | Take as is; rename CarmaCars nouns. |
| Offer sign-in link for unconfirmed renters (16) | Y | mig `0148` (`app.offer_continue_link`, 0090 link) | Take as is; rename CarmaCars nouns. |
| Staff-made offer housekeeping (16) | Y | mig `0148` (`app.booking_price_spec`), `deliveryDistance` | Take as is; rename CarmaCars nouns. |
| Request claim ("I'm answering this") (16) | A | mig `0177_one_offer_per_request` (`request_claims`, `app.request_answer_guard`), `f/offers/claim.ts`, suite `99_offer_claims.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| One answer enforced in the database (16) | A | mig `0177` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sales wait before answering (16) | A | mig `0177`, Program settings > Booking requests and offers | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Why the answer buttons are off (16) | A | `ch/2026-10-28-sales-request-answer`, `f/offers/claim.test.ts`, e2e `sales-request-offer.spec.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sales opens a booking waiting for payment (16) | Y | mig `0184_sales_sees_pending_payment` | Take as is; rename CarmaCars nouns. |
| Amounts typed before or after tax (16) | A | mig `0175_tax_included_prices` (`app.price_lines.rate_sheet_rental_cents`, `app.price_quote` staff options, `price_tax` included/plus from 0112), `f/sales/taxIncluded.ts`, `TaxModeToggle.tsx` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Discounts apply to the rental charge only (16) | A | mig `0186_esign_no_code_discount_scope` (`app.price_lines`, `app.promo_discount_cents`, `app.preview_extension`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Staff assistant tax-included arguments (16) | A | `f/assistant`, `ch/2026-10-27-tax-included-prices` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Bookings list: waiting for payment first (16) | Y | `ch/2026-10-30-bookings-waiting-for-payment` | Take as is; rename CarmaCars nouns. |
| Renters complete the agreement's missing details (16) | Y | mig `0195`, `f/portal/CompleteDetails.tsx`, `renter-details.ts` | Take as is; rename CarmaCars nouns. |
| Bookings search details (16) | A | `app.bookings_search`, door `ops_read bookings_search`, `/staff/bookings`, suite `99_bookings_search.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Cars filters make, model, colour (16) | Y | `ch/2026-10-31-hiring-calls-and-fleet-filters` | Take as is; rename CarmaCars nouns. |
| Review screen mode conversion fix (16) | A | `f/sales/taxIncluded.ts` (`convertBoxes`), `f/admin/BookingReview.tsx`, e2e `release-21b.spec.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Send an offer as seven steps (16) | A | mig `0250_choices_drive_charges` (SCHEMA_MARKER 0250), `f/offers/{OfferComposer,model}.ts(x)`, `f/admin/BookingReview.tsx`, `f/supply/ManualRentalForm.tsx`, `missingFields` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Short-notice and ahead-of-time price interplay with the weekend rule (16) | Y | mig `0360`, `0271` | Take as is; rename CarmaCars nouns. |
| Change the car before pickup (16) | Y | mig `0910`, `app.car_change`, `99_r35w_booking_ops.sql` | Take as is; rename CarmaCars nouns. |
| Sales gets a renter ready (16) | Y | mig `1106`, `features/booking-page/readiness.ts` | Take as is; rename CarmaCars nouns. |
| Deposit timing settings (17) | Y | mig `0261_deposit_pickup_day` (`deposit_timing`, `deposit_auto_hour`), `0155` (`deposit_hold_capture_hours`, `deposit_auto_capture`, `deposit_toll_window_days`, `deposit_auto_max_age_days`), `0187` (`deposit_release_reminder_days`), `0262` (`debit_deposit_multiplier`), `0750`, `0541`, `2650` (`deposit_extended_holds`), `s/deposit-auto.ts` | Take as is; rename CarmaCars nouns. |
| Delivery price by distance (17) | A (delivery) | mig `1403_r35b_delivery_distance` (`delivery_base_cents`, `delivery_included_km`, `delivery_per_km_cents`, `delivery_road_factor`), `1701_r35fix_delivery_origin` (`delivery_origin_address`, `company_latitude`, `company_longitude`), `l/delivery.ts`, `f/delivery` | Adapt: delivery; rename CarmaCars nouns. |
| Pay again and Apple Pay note (17) | Y | `s/pay-token.ts`, `s/pay-card.ts`, `ch/10-31-pay-again-after-refusal.md`, `ch/10-31-apply-pay-note.md`, `ch/11-04-pay-link-confirms.md` | Take as is; rename CarmaCars nouns. |
| Link outside payment to a booking (17) | Y | mig `1081_r35l_stripe_link`, `s/stripe-events.ts`, `ch/11-08-r35-live-map-speed-stripe-link.md` | Take as is; rename CarmaCars nouns. |
| Card payment guard settings (17) | Y | mig `0129` (`stripe_moto_enabled`), `0230`, `0262_debit_deposit`, `0750`, `2650`, `s/pay-card.ts` | Take as is; rename CarmaCars nouns. |
| Issue an approved refund (17) | Y | mig `0032` (`app.refund_issue_begin`, `app.refund_issue_finish`, `app.deposit_preview`) | Take as is; rename CarmaCars nouns. |
| Generated documents and who may download (17) | Y | mig `0032` (`generated_documents`, `app.pdf_facts`, `app.file_access`, `app.file_record`), routes `/files/<kind>/<record>`, `/d/<token>` | Take as is; rename CarmaCars nouns. |
| Paid before signing (rules) (17) | Y | mig `0185_paid_before_signing` | Take as is; rename CarmaCars nouns. |
| Card payment hotfix (extended authorization refusal) (17) | Y | `ch/2026-10-30-card-hold-no-extended-authorization`, `s/pay-card.ts`, `i/payments/stripe` | Take as is; rename CarmaCars nouns. |
| Credit card coverage: the same card pays (17) | A | mig `0203_card_coverage_same_card`, suite `99_card_coverage_same_card.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Record a card payment taken outside the site (17) | Y | mig `0201_card_payment_outside` (`app.record_card_payment`), `f/money/CardTools.tsx`, `ops_do record_card_payment` | Take as is; rename CarmaCars nouns. |
| Deposit hold link by text before pickup (17) | Y | mig `0213_deposit_link_text`, `s/deposit-guard.ts` (`sendDepositLinks`), `s/paylink.ts`, suite `99_deposit_link_text.sql` | Take as is; rename CarmaCars nouns. |
| Staff pay links take the booking's cards (17) | Y | mig `0213`, `s/pay-card.ts` | Take as is; rename CarmaCars nouns. |
| Text first by default (17) | Y | mig `0213`, `0212`, `f/offers/model.ts`, `OfferComposer.tsx` | Take as is; rename CarmaCars nouns. |
| Deposit hold on the pickup morning (17) | Y | mig `0261_deposit_pickup_day` (`deposit_timing`, `deposit_auto_hour`), `s/deposit-auto.ts` | Take as is; rename CarmaCars nouns. |
| Higher deposit on a debit or prepaid card (17) | Y | mig `0262_debit_deposit` (`debit_deposit_multiplier`) | Take as is; rename CarmaCars nouns. |
| Pay link paid in full confirms the booking (17) | Y | mig `0260` | Take as is; rename CarmaCars nouns. |
| Booking Money tab: Rental charges and Security deposit (17) | Y | mig `0582`, `f/money/{BookingMoney.tsx,money-panels.ts}`, e2e `booking-money-panels.spec.ts` | Take as is; rename CarmaCars nouns. |
| Deposits stay holds, with re-authorize (17) | Y | mig `0541`, `f/payments/stripe.ts` | Take as is; rename CarmaCars nouns. |
| Expired deposit holds (17) | Y | mig `0750` | Take as is; rename CarmaCars nouns. |
| Debit deposit processing fee (17) | Y | mig `0750` | Take as is; rename CarmaCars nouns. |
| Finance countdowns (17) | Y | mig `1010`, `app.drr_countdowns` | Take as is; rename CarmaCars nouns. |
| Pay with the card that covers the rental (17) | Y | mig `2610` | Take as is; rename CarmaCars nouns. |
| Booking-level agreement versions (18) | Y | mig `0542`, `0900` (`app.agreement_changes`), `0154` (`agreement_claim_check`, `esign_strict`, `esign_typed_fallback`, `esign_code_required`, `esign_code_minutes`), `s/signature-lines.ts` | Take as is; rename CarmaCars nouns. |
| Signatures on paper (18) | Y | mig `0044` (`paper_signatures`, `app.record_paper_signature`) | Take as is; rename CarmaCars nouns. |
| Signing without crashing: prepare per document, copies as jobs (18) | Y | mig `0077`, `/api/sign/prepare`, `/api/jobs/pdf` | Take as is; rename CarmaCars nouns. |
| Agreement rendering fixes (18) | A | agreement PDF render, mig `0122` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| E-sign steps for every signature (18) | Y | mig `0193_esign_everywhere`, `f/signing/{terms,EsignFlow,PackageSignForm,certificate}.ts(x)`, `s/actions/esign.ts`, `s/signing/certified.ts`, email `document_signing_code`, suite `99_esign_everywhere.sql` | Take as is; rename CarmaCars nouns. |
| E-sign one-time code optional (18) | Y | mig `0186`, `0154`, `f/signing/EsignFlow.tsx`, `certificate.ts` | Take as is; rename CarmaCars nouns. |
| Coverage details before a proof exists (18) | Y | mig `0182` | Take as is; rename CarmaCars nouns. |
| Insurer picked from a list (18) | A | mig `0186`, `f/insurers/companies.ts`, `InsurerSelect.tsx` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Edit the agreement (every printed field) (18) | Y | mig `0183_staff_docs_insurer_agreement` | Take as is; rename CarmaCars nouns. |
| Agreement wording per booking (Edit the wording) (18) | A | mig `0198_agreement_wording`, `booking_clause_overrides`, `agreement_clauses`, `f/agreement/wording.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Cleaning fee and amendments (18) | Y | mig `0542` | Take as is; rename CarmaCars nouns. |
| Form D on screen and second signing officer (18) | Y | mig `0720`, `app.owner_witnessed_forms` | Take as is; rename CarmaCars nouns. |
| Payment detail block on invoices (22) | Y | mig `1108_r35x_invoices_unreturned` (`cc_pay_*`, `bs_pay_*`, `bs_billing_*`), `0547` (`partner_invoice_*`), `f/insurers`, `f/partner-invoices` | Take as is; rename CarmaCars nouns. |
| Payroll run (22) | Y | mig `1503_r35c_payroll` (`va_salary_defaults`, `va_salary_currency`, `payroll_submit`, `payroll_adjust`, `payroll_pay_all`, `my_pay_stubs`), `0165`, `f/payroll`, `/admin/money/field-pay`, `/staff/payroll`, email `staff_pay_statement` | Take as is; rename CarmaCars nouns. |
| Field pay rules (22) | Y | mig `0165_field_pay_class_rules_mode` (`field_default_hourly_cents`, `field_overtime_*`, `field_vacation_pay_bps`, `field_shift_max_hours`), `0881_r35t_clock_location` | Take as is; rename CarmaCars nouns. |
| Record a manual payment and void (22) | Y | mig `0044` (`app.record_manual_payment`, `app.void_manual_payment`, `manual_payments`), emails `owner_payment_recorded`, `owner_payment_reversed` | Take as is; rename CarmaCars nouns. |
| Cancellation refund tiers as settings (22) | Y | mig `0079` | Take as is; rename CarmaCars nouns. |
| Pay for add-ons online (no card on file) (22) | Y | mig `0079` | Take as is; rename CarmaCars nouns. |
| Shareholder's own car (22) | A | mig `0079` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Task rules and queues (26) | Y | mig `0020` (`task_rules`, `quick_replies`, `app.raise_task`, `app.complete_task`, `app.snooze_task`, `app.wake_tasks`, `app.escalate_task`, views `work_queue`, `va_*_queue`, `admin_queue`) | Take as is; rename CarmaCars nouns. |
| Guided To do prompts (26) | Y | mig `0078` | Take as is; rename CarmaCars nouns. |
| Staff assistant: model, tools and confirm flow (26) | Y | mig `0080`, `web/src/features/assistant/tools.ts`, `api/staff/assistant` | Take as is; rename CarmaCars nouns. |

### Rows in R3

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Usage-based degrade to saved copy (1) | Y | mig `1860_r35g3_seo_loop`, `l/edge/page-cache.ts` | Server-side counters only (no Cloudflare usage API) |
| Usage guard (3) | Y | mig `0080_usage_guard_assistant`, `0221_usage_alert_texts`, `0320_owner_todo_usage_noise`, `0323_usage_alerts_in_app`, `f/usage`, `wf/usage.yml`, `web/scripts/cf-usage.mjs`, `api/jobs/usage`, `/admin/settings/usage` | Ledger for AI, email, maps; arrives with AI features |
| Google Maps daily caps (3) | Y | mig `0113_maps_daily_cap`, `i/maps/{budget,address-book}.ts` | Only if Google Places is used for address autofill |
| Account merge (4) | Y | mig `0955_r35y_account_merge`, email `renter_accounts_merged` | Port `0955` and email `renter_accounts_merged` |
| Data retention purge (4) | A (ID images) | `api/jobs/purge`, mig `0071_coverage_proof`, `0121_retention_auto_services` | ID images purged 90 days after the rental ends unless a claim is open |
| SSRF guard on partner feeds/photos (5) | Y | `ch/11-11-r35-security-audit.md`, `s/drive-import.ts` | When any outside URL is fetched (photo import, feeds) |
| Phone sign-in by SMS code (6) | Y | mig `0091_phone_sign_in`, `s/auth-sms.ts`, `api/webhooks/auth-sms`, `sa/phone-auth.ts` | SMS code sent through the hub comms gateway on the shared line |
| Sign-in settings (6) | Y | `s/sign-in-settings.ts` | Port `s/sign-in-settings.ts` |
| OAuth server + MCP connector (6) | Y | `api/oauth/*`, `/oauth/authorize`, `api/mcp`, `f/api-access`, mig `0562_api_access`, `0732_connector_admin_actions`, `0810_r34o_book_now_connector`, `1156_r35g_connector_admin_ops`, `1873_r35gaps4_connector_claim_files` | Port `api/oauth/*`, `api/mcp`, `0562`, `0732`; tools named for this business |
| API keys (bearer) (6) | Y | mig `0562_api_access`, `sa/api-access.ts` | Port `0562`, `sa/api-access.ts` |
| Site search (header) (8) | Y | `f/search`, `api/search/{index,mine}`, mig `0561_site_search`, `/admin/search` | Port `f/search`, `api/search/{index,mine}`, `0561` |
| Email volume pacing (9) | Y | mig `0583_email_volume`, `ch/11-06-email-volume.md` | Port `0583` with campaigns |
| Inbound email (9) | Y | `infra/cloudflare/email-forwarder/worker.js`, `l/platform/inbound-email.ts`, `api/inbound/{ask,turo}` | Port `infra/cloudflare/email-forwarder/`, `l/platform/inbound-email.ts`, `api/inbound/ask` |
| Web push + native push (9) | Y | `f/push`, `l/push/{webpush,fcm}.ts`, `s/push.ts`, `api/jobs/push`, mig `0300_push_notifications`, `0463_customer_push_topics`, `0523_alert_prompts_app_links`, `scripts/deploy/vapid.sh` | Port `f/push`, `l/push/webpush.ts`, `0300`, `vapid.sh` |
| Customer push topics (9) | Y | mig `0463_customer_push_topics` | Port `0463` |
| Comeback emails (9) | Y | emails `renter_comeback_1w`, `renter_comeback_1m` | Port `renter_comeback_1w`, `renter_comeback_1m` |
| Site Call button (Twilio bridge) (10) | A | `s/twilio-call.ts`, `f/phone/twilio.ts`, `api/webhooks/twilio/[leg]`, mig `0970_r35z_roles_alerts`, `1880_r35_call_recordings` | Twilio bridge from the hub with the shared number as caller ID (SHARED_TODO) |
| Live chat (10) | Y | `f/chat`, `s/chat.ts`, `api/chat`, mig `0060_live_visitors_chat`, `0100_games3_chat_greeting`, `0370_live_chat_ai_autoclose`, email `renter_chat_transcript`, `staff_chat_waiting` | Port `f/chat`, `s/chat.ts`, `api/chat`, `0060`, `0370`, emails `renter_chat_transcript`, `staff_chat_waiting` |
| Meta messaging (Messenger, Instagram, WhatsApp) (10) | Y | `i/meta-messaging.ts`, `api/webhooks/meta`, mig `2110_r36x_auto_replies` | Port `i/meta-messaging.ts`, `api/webhooks/meta` |
| AI auto-replies on all channels (10) | A | `f/auto-reply/{faq.ts,AutoReplies.tsx}`, `s/auto-reply.ts`, `api/inbound/ask`, mig `2110_r36x_auto_replies`, `2515_r40_go_live_settings` | Port `f/auto-reply`, `s/auto-reply.ts`, `2110`; answers from this business's FAQ |
| LLM adapter (Workers AI) + fake (11) | Y | `i/llm/{workers-ai,fake,index}.ts` | Port `i/llm/*` |
| AI budget by feature (11) | Y | mig `0133_ai_budget_and_assistant_tools`, `i/ai/{guard,paused}.ts` | Port `0133`, `i/ai/{guard,paused}.ts` |
| Claude connector (MCP) (11) | Y | `api/mcp`, mig `0562`, `0732`, `0810`, `1156`, `1873` | With the OAuth server row |
| AI chat answers (11) | Y | `s/chat.ts`, mig `0370` | With live chat |
| AI auto-replies (11) | A | `s/auto-reply.ts` | With live chat |
| AI lead intent reading (11) | A (item, dates) | `s/intent-ai.ts`, mig `1506_r35c_lead_intent`, `1703_r35fix_intent_channels` | Port `s/intent-ai.ts`, `1506`, `1703` |
| Vision: document/permit/licence reading (11) | A (ID read) | `i/vision/{gemini,workers-ai}.ts`, `s/licence-read.ts`, `api/permit/read`, `api/vin/read`, `api/staff/vision`, mig `0290`, `0602`, `0042` | ID read for renters and listers |
| AI SEO writing queue (11) | Y | `web/scripts/seo-queue.mjs`, `wf/seo-queue.yml`, `s/seo-job.ts`, mig `1860_r35g3_seo_loop` | Port `seo-queue.mjs`, `s/seo-job.ts`, `1860` (run in the tick, not a scheduled workflow, spec D9) |
| One-click visitor actions (12) | A | mig `0086` | Port `0086` actions (invite to chat needs live chat) |
| Per-item interest (12) | A (listings) | mig `0086` | People looking now and most compared per listing |
| Live map (12) | A | `f/live-map`, `/admin/live-map`, `api/staff/live-map`, `web/scripts/live-map/`, mig `0242`, `0311`, `1064`, `1080` | Port `f/live-map`, `api/staff/live-map` Admin only, always dark, two-step sign-in (`0242`, `0243`, `0311`); the early GTA-only description is superseded. |
| Risk-style flags (existing) (12) | A (T&S risk) | `f/licence/LicenceChecks.tsx`, mig `2300`, `0230`, `0155`, `0040`, `0441` | One trust and safety risk panel per person (new): ID state, card checks, disputes, account age, duplicate listings |
| Search terms x places (programmatic) (13) | A (rent <item> <city>) | `f/places`, `/car-rental/[slug]/[place]`, mig `0095`, `0098`, `0115`, `0522`, `1102`, `2402` | `/rent/<item>/<city>` and `/rent/<category>/<city>`; synonyms 301 to the group |
| Places gazetteer pipeline (13) | Y | `web/scripts/places/{build,load}.mjs`, `wf/places.yml`, `/place-data`, mig `0095`, `0108` | Canada first |
| Region and scope switches (13) | Y | mig `2350_r37_seo_market`, `2402_r40_seo_scope`, `2403` | Port `2350`, `2402`, `2403` |
| Page families (13) | A (events rentals) | `f/{events,airports,rent-vs-own}`, `/events`, `/airport-car-rental`, `/body-shop`, `/detailing`, mig `2003`, `0121`, `0123` | Port `f/events` and `0121`/`2003` page family pattern |
| Longer pages from real data (13) | Y | mig `1100_r35m_seo_depth`, `2000_r36s_positive_copy_demand_steer` | Port `1100`, `2000` rules |
| Reviews on SEO pages (13) | Y | mig `2002_r36s_reviews_everywhere`, `web/src/components/Reviews.tsx` | Port `2002`, `Reviews.tsx`; `kit/seo` `reviews-ld.ts` only with real reviews |
| Writing kit (13) | Y | `f/kit`, `ch/10-24-writing-kit.md` | Port `f/kit` |
| SEO batches doc (13) | Y | `docs/seo-batches.md`, `seo/batches` | Port `docs/seo-batches.md` |
| Discount games (customer) (14) | A | `f/games`, `api/games`, mig `0069`, `0081`, `0100`, `0101`, `0170`, `0171`, `0172`, `0176`, `0353`, emails `renter_game_code*`, `/staff/game-leads` | Port `f/games`, `api/games`, `0069` to `0353`, emails `renter_game_code*`, `/staff/game-leads` Defaults per `0081`: first game after 1 car page or 15 seconds; the 14-day dismissed wait is gone (`game_dismiss_days` keeps the drawn prize 14 days). |
| Phone number box (gate) (14) | A | `f/phone-gate`, `api/phone-gate`, mig `0280`, `0490` | Port `f/phone-gate`, `0280`, `0490` |
| Exit intent (14) | Y | mig `0101` | Port `0101` |
| Greeting by name (14) | Y | mig `0324`, `ch/11-06-greeting-name.md` | Admin To do greeting name only (Settings > My profile stores `users.greeting_name`, mig `0324`); it is not a returning-visitor greeting (that is `0100`/`0060`, see Live chat). |
| PWA manifest + install (14) | Y | `app/manifest.webmanifest`, `app/app` | Port `app/manifest.webmanifest` |
| Email campaigns (15) | Y | `f/marketing-emails`, `/admin/marketing/emails`, `/staff/marketing/emails`, mig `2520`, `2521`, emails `marketing_weekly`, `marketing_new_vehicle` | Port `f/marketing-emails`, `2520`, `2521`, `marketing_weekly`, `marketing_new_vehicle` |
| Promo codes + expiry (15) | Y | mig `0161`, emails `renter_promo_expiry_*` | Port `0161`, `renter_promo_expiry_*` |
| My discounts (15) | Y | mig `2423`, `/account/rewards` | Port `2423`, `/account/rewards` |
| Reviews: requests (15) | Y | `f/reviews`, `api/jobs/reviews`, `/review/[token]`, mig `0146`, `1870`, emails `renter_review_*` | Port `f/reviews`, `api/jobs/reviews`, `/review/[token]`, `0146`, `1870`, `renter_review_*` |
| Reviews: Google sync + outside reviews (15) | Y | `s/reviews/google.ts`, `api/google/reviews/*`, `sa/outside-reviews.ts`, `api/review-photo`, mig `2002`, `/admin/reviews`, `/staff/reviews` | Port `s/reviews/google.ts`, `api/google/reviews/*`, `sa/outside-reviews.ts` |
| Review helper for staff (15) | Y | `sa/review-helper.ts`, `/staff/review-requests`, `/staff/review/[number]` | Port `sa/review-helper.ts`, `/staff/review-requests` |
| Event pages for marketing (15) | A | `/admin/marketing/events` | Port `/admin/marketing/events` |
| Unverified requests (16) | Y | mig `2300` | "Not bookable until your ID is verified" for categories that need it |
| Change requests and proposals (16) | A | `/account/bookings/[number]/change`, `s/portal/change.ts`, mig `0040`, `0502`, emails `renter_change_*` | Port `s/portal/change.ts`, `0040`, `0502`, `renter_change_*` |
| Edit dates, same rate (16) | Y | mig `1066`, `1200`, `2370` | Port `1066`, `1200`, `2370` |
| Extensions (16) | Y | `/account/bookings/[number]/extend`, mig `0480`, `0482`, `1201`, emails `renter_extension_*` | Renter extends; lister approves |
| Add-ons (16) | Y | `f/addons`, `/staff/addons`, `/account/bookings/[number]/addons/pay`, mig `0066`, `1109` | Lister extras (accessories, delivery, setup) |
| Wallet + calendar link (16) | Y | `f/wallet`, `s/wallet.ts`, `app/account/bookings/[number]/wallet`, mig `0215` | Port `f/wallet`, `s/wallet.ts`, `0215` |
| Deposit guard + review (17) | Y | `s/deposit-guard.ts`, `f/deposit-review`, `/admin/deposit-reviews`, mig `0155`, `1010`, `0187` | Hold kept until the return window closes; Support checks photos; Finance releases |
| Extra charges after the rental (17) | Y | mig `0542`, `0750`, `1402`, emails `renter_extra_charge`, `renter_final_statement` | Port `0542`, `0750`, `1402`, `renter_extra_charge`, `renter_final_statement` |
| ID/licence upload + read (19) | Y | `f/licence`, `s/licence-read.ts`, `sa/driver-licence.ts`, `/account/bookings/[number]/verify`, mig `0602` | Port `f/licence`, `s/licence-read.ts`, `0602` as ID read |
| Identity review queue (19) | Y | `/staff/verify/[number]`, mig `0162`, `0169`, `0780`, emails `renter_identity_*`, `staff_identity_review` | Port `/staff/verify/[number]`, `0162`, `0169`, `0780`, `renter_identity_*`, `staff_identity_review` |
| Additional drivers (19) | A (co-renter) | `s/portal/driver-links.ts`, email `renter_driver_link` | Co-renter verified on the same rental |
| Renter details completion (19) | Y | mig `0195`, `1110` | Port `0195`, `1110` |
| Handover (check-in/check-out) (20) | Y | `f/handover`, `/admin/bookings/[number]/handover/[job]`, `api/handover-photo`, `api/handover/dash-read`, mig `0130`, `0263`, `0545`, `0549`, `0740`, `0770`, `0910` | Pickup and return photos taken by both sides in the app Naming since `0740`: the pickup is the check-in and the return is the check-out. |
| Self check-in / checkout (20) | Y | `/account/bookings/[number]/{pickup/checkout/condition-report}`, `sa/self-handover.ts`, mig `0545`, `0844` | Renter self pickup and return with photos |
| Condition reports (20) | Y | `/admin/bookings/[number]/report`, emails `staff_return_findings`, `renter_damage_found` | Before and after photos, findings, damage found email |
| Returns and overdue (20) | Y | `f/returns`, `f/past-trips`, `/returned/[token]`, mig `0532`, `0480`, `0970`, `1063`, emails `renter_late_return_*`, `staff_late_return_alert` | Late return notices, late fee, escalation |
| Incidents and accidents (20) | Y | `/account/incident`, `/account/bookings/[number]/accident-card`, `f/accident-card`, `api/accident-media`, `/admin/incidents`, mig `0008`, `0912`, emails `renter_accident_instructions`, `renter_breakdown_help`, `owner_incident_*`, `staff_incident_reported` | Report an issue with media; lister told |
| Damage and claims (20) | Y | `/admin/damages`, mig `0008`, `1873` | Damage claims ledger and disputes (the trust and safety roadmap) |
| Similar items check (26) | Y | `/admin/similar-cars`, mig `0040`, `0041` | Duplicate listing detection |
| Usage guard + degrade (29) | Y (hub watchdog, business signatures) | mig `0080`, `1860` | With usage guard |
| Account merge (29) | Y (hub watchdog, business signatures) | mig `0955` | With account merge |
| Retention windows as settings (3) | Y | mig `0024_gap_fixes` (`housekeeping_hour`, `rate_limit_keep_hours`), `0060` (`visitor_events_keep_days`, `chat_keep_days`), `0118` (`visitor_sessions_keep_days`, `visitor_daily_keep_days`), `0085` (`phone_keep_months`), `0173` (`hiring_retention_months`), `0063` (`turo_email_keep_days`), `0585` (`hiring_ai_video_days`), `0022` (`form_submitted_keep_days`, `form_draft_days`), `api/jobs/purge` | Take as is; rename CarmaCars nouns. |
| Database size and usage thresholds (3) | Y | mig `0104_audit3_fixes`, `0095_local_seo_places`, `0097`, `0320`, `0324`, `0080` (`usage_alert_max_emails`), `0043` (`notify_cap_warn_bps`), `1860` (`usage_cached_pct`), `f/usage` | Take as is; rename CarmaCars nouns. |
| Google Maps SKU caps as settings (3) | Y | mig `0113_maps_daily_cap`, `2120_r36x_ca_addresses`, `l/forms/` | Take as is; rename CarmaCars nouns. |
| Usage guard ledger and per-service rules (0080 defaults) (3) | Y | mig `0080_usage_guard_assistant`, `.github/workflows/usage.yml` | Take as is; rename CarmaCars nouns. |
| Usage figures for a self-hosted server (3) | Y | mig `0194_self_hosted_usage_safeupdate` | Take as is; rename CarmaCars nouns. |
| Usage banners in money (3) | Y | mig `0320`, `0322`, `0323` (`app.usage_money`, `app.usage_quiet`), `f/usage/cloudflare.ts` (workersInvocationsAdaptive `cpuTimeUs`), `supabase/tests/99_owner_todo_usage_noise.sql`, `60_usage_guard_assistant.sql` | Take as is; rename CarmaCars nouns. |
| Email day limit wording from settings (3) | Y | mig `0869`, `0900`, `f/usage` (`cfEmailSentence`) | Take as is; rename CarmaCars nouns. |
| Sign-in method settings (6) | Y | mig `0091`, `0019` (`require_staff_two_step`), `s/sign-in-settings.ts`, `/admin/settings` | Take as is; rename CarmaCars nouns. |
| API access limits (6) | Y | mig `0562_api_access` (`api_access_enabled`, `api_calls_per_minute`), `0216` (`channel_feed_hourly_max`), `s/job-auth.ts`, `sa/api-access.ts`, `f/api-access` | Take as is; rename CarmaCars nouns. |
| Phone sign-in: hook, intent and linking rules (6) | Y | mig `0091_phone_sign_in`, `web/src/features/auth/sms-hook.ts`, `web/src/server/actions/phone-auth.ts` | Take as is; rename CarmaCars nouns. |
| Claude connector: previews then confirms (6) | Y | mig `0732`, `f/api-access/tools.ts`, `tests/e2e/mcp-connector.spec.ts` | Take as is; rename CarmaCars nouns. |
| Self-hosted fonts, no third-party requests (8) | Y | `web/src/app/fonts.ts`, `web/src/fonts/` | Take as is; rename CarmaCars nouns. |
| Emails carry no numbered-company name (9) | A | `emails/src/brand.mjs`, `emails/src/layout.mjs`, `emails/check.mjs`, mig `0023` (`notify_photo_base_url`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Email cap protects sign-in emails (9) | Y | mig `0043_email_cap` (`app.auth_emails_today`, `app.outbox_defer`, `app.email_usage`, `notify_class_limits`, `notify_cap_warn_bps`), `supabase/functions/send-outbox` | Take as is; rename CarmaCars nouns. |
| Statement and invoice emails with PDFs (9) | Y | mig `0032_pipeline_documents`, `0033_gap_close` (`app.statement_mail_due`, `app.statement_mail_release`, `app.outbox_file_refs`, `app.send_insurer_invoice_email`), `web/src/server/statement-mail.ts`, `/api/jobs/statements` | Take as is; rename CarmaCars nouns. |
| No typed days or amounts in emails (9) | Y | mig `0051` (`app.ntf_setting_words`), `supabase/seed/0051_gen_catalogue.mjs` | Take as is; rename CarmaCars nouns. |
| AI auto-reply settings (10) | Y | mig `2110_r36x_auto_replies` (`auto_reply_*`), `2515_r40_go_live_settings`, `2751_r43_auto_reply_after_staff`, `s/auto-reply.ts`, `f/auto-reply`, `api/webhooks/meta` | Take as is; rename CarmaCars nouns. |
| Live chat staff handling and settings (10) | Y | mig `0060` | Take as is; rename CarmaCars nouns. |
| AI feature switches and daily limits (11) | Y | mig `0133_ai_budget_and_assistant_tools` (`ai_assistant_reserve_bps`, `ai_background_bps`, `ai_release_hour`), `0370` (`ai_live_bps`), `0060`, `0061`, `0032`, `0042`, `0085`, `0290`, `0560`, `s/intent-ai.ts` | Take as is; rename CarmaCars nouns. |
| AI model choice as a setting (11) | Y | mig `0042` (`ai_vision_model`, `ai_vision_fallback_model`), `0060` (`chat_ai_model`), `0380` (`hiring_ai_transcribe_model`), `0990` (`listing_showroom_ai_model`), `2110` (`auto_reply_model`), `0080` (`assistant_claude_model`) | Take as is; rename CarmaCars nouns. |
| Vision model for notices and plates (11) | A | mig `0042` (`app.ai_vision_gate`, `app.ai_call_record`, `ai_vision_*`), `web/src/integrations/vision/`, `POST /api/staff/vision` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Live chat assistant: model, tools, guardrails, budget (11) | Y | mig `0060`, `web/src/features/chat/guardrails.ts`, `/api/chat` | Take as is; rename CarmaCars nouns. |
| Live chat assistant budget and cheaper replies (11) | Y | mig `0370`, `0371`, `s/chat.ts`, `f/chat/{reply-path,guardrails}.ts`, suites `99_live_chat_autoclose.sql`, `85_ai_budget_assistant_tools.sql` | Take as is; rename CarmaCars nouns. |
| Typed prices and price flags (12) | Y | mig `0058` | Take as is; rename CarmaCars nouns. |
| Live visitor staff view and one-click actions (12) | Y | mig `0086` (`app.ops86`, `/api/staff/live`) | Take as is; rename CarmaCars nouns. |
| Service synonyms: 'Also searched as' (13) | A (categories) | mig `2402_r40_seo_scope`, `2403`, `l/edge/`, `custom-worker.ts`, `ch/11-12-r40*` | Adapt: categories; rename CarmaCars nouns. |
| Comparison and 'renting vs owning' pages (13) | A (rent vs buy) | `app/rent-vs-own`, `f/rent-vs-own`, `f/seo`, mig `2003_r36s_page_families`, `1204`, `ch/11-11-r36-seo-growth.md` | Adapt: rent vs buy; rename CarmaCars nouns. |
| Region and demand steering (13) | A (listings) | mig `2000_r36s_positive_copy_demand_steer` (`fleet_demand_cap_bps`, `fleet_demand_cap_rank`, `fleet_demand_min_requests`), `0352` (`fleet_trending_weights`, `fleet_trending_days`, `fleet_hot_count`), `s/listing-sort.ts` | Adapt: listings; rename CarmaCars nouns. |
| Landing pages (places and uses) (13) | Y | mig `0061`, `0068_seo_speed`, `web/scripts/content/seo-content.json` | Take as is; rename CarmaCars nouns. |
| Place pages mechanics (13) | Y | mig `0095`, `web/src/features/places/` | Take as is; rename CarmaCars nouns. |
| Place request leads (13) | Y | mig `0095` | Take as is; rename CarmaCars nouns. |
| Extra rental search terms (13) | Y | mig `0098` | Take as is; rename CarmaCars nouns. |
| Arranged mechanical work on per-car pages (13) | Y | mig `0123` | Take as is; rename CarmaCars nouns. |
| Alternative searches (13) | A | mig `0522`, `0095` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Every page in search and sitemap lastmod (13) | Y | mig `1100`, `docs/runbooks/release.md`, `features/seo/lastmod.ts` | Take as is; rename CarmaCars nouns. |
| 01 Motors comparison pages (13) | Y | mig `1102`, `app.vpage_terms` | Take as is; rename CarmaCars nouns. |
| Turo-search landing pages (13) | Y | mig `2003` | Take as is; rename CarmaCars nouns. |
| SEO page families: events, airports, tracker, rent vs own, parking (13) | Y | mig `2003`, `2004`, `2001` | Take as is; rename CarmaCars nouns. |
| Discount game settings (14) | Y | mig `0069_discount_games` (`game_*`), `0081`, `0094`, `0172`, `0176`, `0353`, `f/games` | Take as is; rename CarmaCars nouns. |
| Phone-number box limits (14) | A (listing view) | mig `0280_phone_gate`, `0490_phone_gate_four_photos` (`phone_gate_*`), `sa/phone-gate.ts`, `api/phone-gate` | Adapt: listing view; rename CarmaCars nouns. |
| Contact-capture follow-up (14) | Y | mig `0090_contact_capture` (`capture_*`), `0320` (`capture_followup_days`), email `renter_continue_request` | Take as is; rename CarmaCars nouns. |
| Live chat settings (14) | Y | mig `0060` (`chat_*`), `0100` (`chat_greeting_topic_text`), `0370` (`chat_auto_close_minutes`), `2751_r43_auto_reply_after_staff` (`auto_reply_after_staff_minutes`) | Take as is; rename CarmaCars nouns. |
| Game prizes, draw and code rules (14) | A | mig `0069_discount_games` (`game_prizes`, `game_claims`, `game_plays`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| When the game shows and what it never does (14) | A | mig `0069`, `web/src/features/games/rules.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Game claim lead, task, emails, retention (14) | A | mig `0069`, `/admin/leads`, `/va/game-leads`, `/admin/settings/discount-games` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Game timing, re-show and booking-form offer rules (14) | A | mig `0081_games_timing_booking` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Card pack game, rare prizes and the prize table (14) | A | mig `0081` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Address lookup fills the parts in admin forms and abroad (14) | A | `address-parts.ts`, `api/address`, `api/address/place`, `address-autofill.spec.ts` (17 fields) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Saved game prize pops up once a visit (14) | A | mig `0176_games_repop_play_again`, `f/games/{rules,GameGate,GamePopup}`, `games.css` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Play again keeps the better prize (14) | A | mig `0176` (`app.game_start_core`, `app.game_prize_value`, `app.game_keep_better`, `app.server_game_claim` refuses a closed play `kept_other`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Discount game visit rules and Preview (14) | A | mig `0353`/`0100` settings, `f/games/rules.ts`, e2e `games-0100.spec.ts`, `games-preview.spec.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Canadian address database (14) | Y | mig `2120`, `integrations/maps/address-book.ts` | Take as is; rename CarmaCars nouns. |
| Marketing email schedule and volume (15) | Y | mig `2520_r41_marketing_everyone` (`marketing_weekly_dow`, `_hour`, `_cars`, `marketing_new_vehicle_enabled`, `marketing_auto_volume`, `marketing_transactional_reserve`), `2560`, `2570`, emails `marketing_weekly`, `marketing_new_vehicle`, `api/unsubscribe`, `/admin/marketing/emails` | Take as is; rename CarmaCars nouns. |
| Review programme settings (15) | Y | mig `0146_review_requests` (`review_*`), `0061` (`google_review_delay_days`), `1870_r35gaps4_review_preask`, emails `renter_review_ask`, `renter_review_reminder`, `renter_review_final`, `renter_review_preask`, `renter_trip_checkin`, `renter_google_review_request` | Take as is; rename CarmaCars nouns. |
| Google review request email (15) | Y | mig `0061`, email `renter_google_review_request` | Take as is; rename CarmaCars nouns. |
| Promo code end dates and reminders (15) | Y | mig `0161_promo_code_expiry` (`promo_reminders`, `app.promo_reminders_run`, `app.promo_code_problem`, `public.server_my_promo_codes`), suite `99_promo_expiry.sql` | Take as is; rename CarmaCars nouns. |
| Calendar link in the confirmation email and Apple Wallet pass (15) | Y | mig `0215_booking_calendar_wallet`, `f/wallet/pkpass.ts`, `f/portal/booking-ics.ts`, `api/booking-ics/[token]` | Take as is; rename CarmaCars nouns. |
| Buffer between trips and extension discounts (16) | A (rentals) | mig `0480_extend_offers` (`booking_buffer_minutes`, `extension_short_discount_bps`, `extension_discount_bps`, `extension_auto_approve`, `vehicles.extension_offers`), `0481`, `1201_r35h_extension_all_in` | Adapt: rentals; rename CarmaCars nouns. |
| Renter cancel, extend and change rules (as built) (16) | A | mig `0019` (`app.cancel_booking`, `app.request_extension`, `app.apply_booking_change`, `booking_change_requests`), `0020` task triggers | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Staff-proposed booking change and amendment (16) | A | mig `0040_operations_gaps` (`app.propose_booking_change`, `app.job_booking_changes`, `app.open_booking_amendment`, `app.sign_booking_amendment`, `app.attach_signed_amendment`), `web/src/features/agreement/amendment.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Earlier requests attach on verified email (16) | Y | mig `0040` (`app.account_email_verified`, `account_links`) | Take as is; rename CarmaCars nouns. |
| Add a rental by hand (rules) (16) | Y | mig `0046`, `0049` (`/admin/bookings/new`, `/va/.../new`) | Take as is; rename CarmaCars nouns. |
| Add-ons catalogue (rules) (16) | Y | mig `0066_add_ons` (`addons`, `app.addons_resolve`, `booking_addons`, `booking_line_items.booking_addon_id`) | Take as is; rename CarmaCars nouns. |
| Add-ons on a booking and money (16) | Y | mig `0066` | Take as is; rename CarmaCars nouns. |
| Requests and offers queue and All bookings rows (16) | A | mig `0332`, `0333`, `f/bookings-now/{parts,RequestsQueue,BookingRows}.tsx`, `app.booking_cards` (`ops_read booking_cards`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Duplicate expired requests are archived (16) | Y | mig `0780` | Take as is; rename CarmaCars nouns. |
| Filter chips and Requests numbers (16) | Y | `ListFilters`, `chipHref`, mig `0741` | Take as is; rename CarmaCars nouns. |
| Replaced by / Replaces notes (16) | Y | mig `0810` | Take as is; rename CarmaCars nouns. |
| Add-ons not returned (17) | A (rented gear) | mig `1108_r35x_invoices_unreturned` (`unreturned_*`, `app.agreement_extra`), `f/deposit-review` | Adapt: rented gear; rename CarmaCars nouns. |
| Deposit release reminders without a release date (17) | Y | mig `0187_portal_emails_deposits` (`app.job_deposits_due`) | Take as is; rename CarmaCars nouns. |
| Charge the renter and deposit reasons (17) | Y | mig `0750`, `f/booking-page/BookingPage.tsx`, `f/money/charge-reasons` | Take as is; rename CarmaCars nouns. |
| Licence read checks (19) | Y | mig `0602_licence_reader`, `0130`, `f/licence`, `s/licence-read.ts`, `sa/driver-licence.ts`, `ch/11-07-licence-reader.md` | Take as is; rename CarmaCars nouns. |
| Renter profile changes after verification (19) | Y | mig `1110_r35x_renter_dob`, `1302_r35a_secondary_contact`, `s/self-profile.ts` | Take as is; rename CarmaCars nouns. |
| Staff upload a renter's documents (19) | Y | mig `0183` | Take as is; rename CarmaCars nouns. |
| Upload choices: camera or photo library (19) | Y | `StaffDocUpload`, `r32-b` | Take as is; rename CarmaCars nouns. |
| Identity review count = what is approved (19) | Y | mig `0780`, `99_r33l_admin_fixes.sql` | Take as is; rename CarmaCars nouns. |
| What we still need from you (renter checklist) (19) | Y | mig `1203`, `features/portal/StillNeeded.tsx` | Take as is; rename CarmaCars nouns. |
| Close ended trips and past trips (20) | Y | mig `1063_r35k_ended_trips_money`, `0330` (`booking_close_ended`), `0770`, `f/past-trips` | Take as is; rename CarmaCars nouns. |
| Two-person deposit review (20) | Y | mig `1010_r35rr_deposit_review` (`deposit_review_required`, `deposit_review_sweep_days`, `deposit_review_toll_url`, `deposit_review_ticket_places`, `deposit_review_ticket_checks`), `f/deposit-review` | Take as is; rename CarmaCars nouns. |
| Late-return chase (20) | Y | mig `0430_booking_moments` (`notify_late_first_minutes`, `notify_not_back_minutes`), `0970_r35z_roles_alerts` (`late_chase_grace_minutes`, `late_chase_at_place_km`), `0532`, emails `renter_late_return_first`, `renter_late_return_final`, `staff_late_return_alert` | Take as is; rename CarmaCars nouns. |
| Operations timers (20) | Y | mig `0020_operations` (`incident_report_hours`, `handover_schedule_hours`, `take_deposit_lead_minutes`, `job_acknowledge_lead_minutes`, `late_admin_minutes`, `early_return_minutes`, `provisional_watch_days`, `turo_expiry_notice_days`, `plate_renewal_notice_days`, `opening_hours`), `0046` (`partner_insurance_warn_days`) | Take as is; rename CarmaCars nouns. |
| Verification timers (20) | Y | mig `0019_booking_app` (`verification_due_hours_before_pickup`, `verification_review_hours`), `0071_coverage_proof` (`coverage_proof_max_pages`), `2300_r37_unverified_requests` | Take as is; rename CarmaCars nouns. |
| Condition report engine and photo list (20) | Y | mig `0020_operations` (`required_shots`, `app.save_condition_report`, `app.required_shots_for`, `app.condition_report_problems`, `app.condition_report_actor`, `app.complete_condition_report`) | Take as is; rename CarmaCars nouns. |
| Handover completion rules (20) | Y | mig `0020` (`app.complete_handover`, `app.block_handover`, `app.record_deposit_taken`, `app.record_deposit_declined`) | Take as is; rename CarmaCars nouns. |
| Return completion, late damage and findings (20) | Y | mig `0020` (`app.complete_return`, `app.submit_return_findings`, `app.record_late_damage`, `app.report_damage_to_renter`) | Take as is; rename CarmaCars nouns. |
| Incident first-response steps (20) | Y | mig `0020` (`incident_steps`, `app.open_incident`, `app.complete_incident_step`) | Take as is; rename CarmaCars nouns. |
| Toll and damage matching confidence (20) | A | mig `0021` (`app.match_toll_candidates`, `app.run_toll_match`, `app.confirm_toll_match`, `app.bulk_confirm_toll_matches`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Damage intake, match and bill (20) | A | mig `0021` (`damage_intakes`, `app.log_damage`, `app.confirm_damage_match`, `app.bill_damage`, views `toll_work_queue`, `toll_work_queue_summary`, `damage_work_queue`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Late-return panel, re-shoot and daily checks (20) | Y | mig `0033` (`app.late_panel`, `app.late_action`, `app.photo_review`, `app.request_reshoot`, `app.daily_check_form`, `app.save_daily_check`) | Take as is; rename CarmaCars nouns. |
| Listing row made when a car is added (20) | Y | mig `0079` | Take as is; rename CarmaCars nouns. |
| Insurer confirmed (handover blocker) (20) | Y | mig `0078_guided_actions` | Take as is; rename CarmaCars nouns. |
| Odometer readings and km a day (20) | A | mig `0089` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Record the pickup or return now, photos later (20) | Y | mig `0195_record_now_renter_details_vlf` (`app.handover_record_now`, `app.handover_details_complete`), door `ops_do handover_record_now`, `f/handover/{HandoverPanel,panel}.ts(x)`, `f/field/Checklist.tsx` | Take as is; rename CarmaCars nouns. |
| Car registration card and plate/safety renewals (20) | A | mig `0237_vehicle_registration`, `f/vehicles/Registration.tsx`, `s/actions/vehicle-registration.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Handover essentials as hard gates and reminders (20) | Y | mig `0263_handover_essentials` | Take as is; rename CarmaCars nouns. |
| One-screen handover and renter photos (20) | Y | mig `0545`, `0549`, `f/handover` | Take as is; rename CarmaCars nouns. |
| Returned in one tap (20) | Y | `f/handover/{ReturnedButton.tsx,returned.ts}`, mig `0195`, `99_r32_booking_flows.sql` | Take as is; rename CarmaCars nouns. |
| Admin override of a pickup or return (20) | A | mig `0770`, `0771`, `f/handover/{HandoverOverride.tsx,override.ts}`, door `handover_blockers`, `handover_override`, `override_decide`, `99_r33k_overrides_book_now.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Accident card per booking and Report an accident (20) | Y | mig `0910`, `0912`, `public.server_accident_card`, door `ops_read accident_card` | Take as is; rename CarmaCars nouns. |

### Rows in R4

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Audits as records (2) | Y | `docs/audit/`, mig `0034_audit_fixes`, `0035_launch_audit`, `0079_audit_fixes`, `0104_audit3_fixes` | Security and launch audit as a doc, fixes as a migration |
| CPU and storage trimming (3) | Y | mig `0076_cpu_and_storage`, `docs/sql/2026-10-21-audit-compaction.sql` | Audit-log compaction once volume exists |
| Security audit release (5) | Y | mig `1600_r35sec_hardening`, `ch/11-11-r35-security-audit.md` | Run the `1600_r35sec_hardening` checklist against this repo |
| Native app links (6) | Y | `api/app-links/{apple,android}` | Ships in R1A with the apps |
| Partner portal (no sign-in key link) (7) | A | `/partners/portal/[id]/[key]`, `app/partner-widget/[partner]`, `app/partner-feed/[partner]`, `s/referral/portal.ts` | Influencers and local shops by keyed link |
| Guide/guides links in emails (9) | A | mig `0681_licence_link_emails` | Port `0681` pattern |
| Staff assistant (floating) (11) | A | `f/assistant`, `s/assistant.ts`, `api/staff/assistant`, mig `0080`, `0133`, `0810` | Port `f/assistant`, `s/assistant.ts`; change cards for this business's actions |
| AI image editing (11) | Y (listing photos) | `i/photos/{gemini,cloudflare,local}.ts`, mig `0990`, `2100`, `2200`, `2400`, `2690` | Listing photo quality gates and cover choice |
| AI social video (11) | Y | `f/social/video.ts`, `api/social/video`, mig `2210` | Port `f/social/video.ts`, `2210` |
| AI guide rewrite (11) | Y | `api/jobs/guide-rewrite` | With guides |
| Sales work modes (12) | A | mig `0174`, `1106`, `1107`, `/staff/sales-start` | Port `0174`, `1106`, `1107` |
| Sales brings in suppliers (12) | A (listers) | mig `0340`, `0342`, `/staff/owner-leads` | Staff add lister leads |
| Sales leaderboard and KPI scorecards (what exists) (12) | Y | see section 20 | Sales leaderboard from the sales dashboard only; no staff points, badges or challenges (not wanted). |
| Vehicle catalogue pages (13) | A (category x item pages) | `/cars/[slug]/[...rest]`, `/t/[...seg]`, `/buy/[[...seg]]`, `/rent-vs-own/*`, `/makes`, `web/scripts/catalog/`, `wf/catalog.yml`, mig `0097`, `0123`, `0520` | Category x item pages from listings |
| SEO data loads (13) | A | `web/scripts/{seo-data,seo-import}.mjs`, `web/scripts/seo-photos/`, `wf/seo-data.yml`, `seo-import.yml`, `seo-photos.yml`, mig `0149`, `2001` | Port `seo-data.mjs`, `seo-import.mjs` pattern with this business's data |
| Languages (18) (13) | Y | `/[lang]/*`, `f/i18n`, `web/scripts/seo-i18n.mjs`, `wf/seo-i18n.yml`, mig `2004`, `2302` | Arabic and English first (right-to-left layout), then others where listings exist |
| Earnings calculator (14) | Y | mig `0354`, `/list-your-car` | What an item can earn a month, for listers |
| Referral/partner links (14) | Y | `app/r/[code]`, `app/p/[code]/[slug]` | Port `app/r/[code]`, `app/p/[code]/[slug]` |
| Guides on the public site (14) | Y | `/guides`, `/guides/[slug]` | Port `/guides`, `/guides/[slug]` with `kit/guides` |
| Social scheduler (15) | Y | `f/social/SocialQueue.tsx`, `/admin/marketing/social`, `/admin/settings/meta-publishing`, `i/meta.ts`, mig `2220` | Port `f/social/SocialQueue.tsx`, `2220`, `i/meta.ts` |
| Short social video (15) | Y | `f/social/ShortVideo.tsx`, mig `2210` | Port `f/social/ShortVideo.tsx` |
| Marketing photo scenes (15) | Y | `f/marketing-photos`, `s/marketing-photos.ts`, `api/marketing-photos/[vehicle]`, mig `1053`, `2100` | Port `f/marketing-photos`, `s/marketing-photos.ts` |
| Advertising automation (15) | A | `f/ads`, `s/ads.ts`, `api/jobs/ads`, `/admin/marketing/ads`, `/admin/marketing/recruit`, mig `0167`, email `owner_recruit_outreach` | Port `f/ads`, `s/ads.ts`, `0167` |
| Marketplace/directory sign-ups (15) | A | `/admin/marketing/listings` | Port `/admin/marketing/listings` |
| Supplier pipeline (recruitment) (15) | A (listers) | `f/owner-pipeline`, `/admin/marketing/owner-pipeline`, mig `0217`, `0344` | Every prospective lister one lead with follow-ups |
| Rewards (loyalty) (15) | A | `f/rewards`, `sa/rewards.ts`, `/admin/settings/rewards`, `app/account/rewards/follow/[platform]`, mig `0214`, `1305`, `2421`, email `renter_rewards_expiring` | Port `f/rewards`, `sa/rewards.ts`, `0214`, `1305`, `2421` |
| Calendar sync (iCal) (16) | Y | `supabase/functions/calendar-sync`, `/admin/calendar-sync`, `api/ical/[token]`, mig `0062`, email `staff_calendar_feed_failing`, `staff_calendar_conflict` | Listers who also list elsewhere sync availability (tick job, spec D2) |
| Change the item (16) | A | mig `0910`, `1500` | Swap to another listing of the same lister |
| Lead-time pricing (16) | Y | mig `0360` | Per-listing setting |
| Price limits for dynamic pricing (16) | Y | mig `1205` | Lister min and max that promos respect |
| Long rentals + monthly (16) | Y | mig `0139`, `0148`, `0331` | Weekly and monthly rates |
| Delivery priced by distance (16) | Y | `f/delivery`, `l/delivery.ts`, mig `1403`, `1701` | Lister offers delivery: base + per km |
| Supplier agreement set (18) | A (lister terms) | `f/owner-agreement(s)`, `docs/source/v2_*.md`, `web/scripts/gen-owner-agreements.mjs`, mig `0205`, `0640`, emails `owner_agreement_*`, `owner_cosigner_sign` | Lister terms (platform fee, payouts, conduct) |
| Daily checks (20) | Y | `/staff/checks`, mig `0006` | Support daily checklist |
| Supplier handoffs (20) | Y | mig `0546` | Item handed back to its lister with photos |
| Vehicle disable (20) | A | emails `renter_vehicle_disabled`, `staff_disable_approval_needed` | Pause a listing with approval and tell affected renters |
| Onboarding checklist (21) | Y | `f/onboarding`, `s/onboarding.ts`, mig `0022`, `0821`, `0823`, email `owner_onboarding_steps` | Port `f/onboarding`, `s/onboarding.ts`, `0821`, `0823` |
| Supplier added alone, draft items (21) | Y | mig `0264` | Staff add a lister without an application |
| Supplier terms per item (21) | Y | `f/terms`, mig `0067`, `0135`, `0820` | Port `f/terms`, `0067`, `0135`, `0820` |
| Supplier visibility rules (21) | A | mig `0156`, `0791`, `2371`, `2480`, `2610` | Pattern of `0156`, `2480` |
| Listing photo studio (21) | Y | `f/listing/{worker,showroom,flyer,Cover,plate-auto-view,photo-sort}.ts*`, `s/{listing-photos,car-photos}.ts`, `api/listing/{cutout,plate,upload}`, mig `0566`, `0567`, `0568`, `0660`, `0700`, `0990`, `1050`, `1054`, `1056`, `2200`, `2372`, `2400`, `2440`, `2450`, `2530` | Cover choice, cut-out, enhance, quality gates |
| Drive photo import (21) | Y | `s/drive-import.ts`, `api/jobs/drive-import`, `/admin/vehicles/import-photos`, mig `0760` | Port `s/drive-import.ts`, `0760` |
| Supplier statements (22) | Y | `s/statement-mail.ts`, `/owner/statements`, `/admin/statements`, `api/jobs/statements`, mig `0007`, `0039`, `0281`, `1155`, `1702`, emails `owner_statement_ready`, `staff_statements_ready_for_approval` | Monthly lister statement PDF |
| Company monthly statement (22) | Y | `/admin/reports`, `/admin/money`, mig `0037`, `docs/source/owner_billing_spec.md` | Port `/admin/reports`, `/admin/money` |
| Expenses (22) | Y | `/admin/expenses` | Port `/admin/expenses` |
| Partner invoices (22) | A | `f/partner-invoices`, `api/partner-invoice/[token]`, `api/staff/partner-invoice`, mig `0547`, email `partner_invoice` | Port `f/partner-invoices`, `0547`, `partner_invoice` |
| Referral partners (24) | A (influencers) | `f/referral`, `f/referral-agreement`, `/admin/referral-partners`, `app/admin/referral-partners/[id]/flyer`, `/partners/body-shops`, `/partners/tow-trucks`, mig `0164`, `2361`, `2424` | Port `f/referral`, `f/referral-agreement`, `0164`, `2361`, `2424` |
| Academy (25) | Y | `f/academy`, `s/academy.ts`, `/admin/academy`, `/staff/academy`, `api/academy/video`, mig `0207`, `0208`, `0731`, `0802`, `0840`, `0842`, `2301`, `2151` | Core academy at the hub; this business writes its brand path content |
| Role KPIs + scorecards (25) | A | `f/kpis`, `/admin/kpis`, `/staff/scorecard`, `/admin/staff/[id]/scorecard`, mig `1504` | Port `f/kpis`, `1504` with this business's KPIs |
| Commissions (25) | A | `/admin/money/commissions`, `/staff/my-sales`, mig `0058`, `0059`, `0340`, `1109`, `2330`, emails `staff_commission_*` | Port `/admin/money/commissions`, `0058`, `0059`, `2330` |
| "Stuck?" help (26) | Y | `f/help`, `api/help`, mig `0510` | Port `f/help`, `0510` |
| User guides that update themselves (26) | Y | `f/guides`, `s/guides.ts`, `docs/guides/{content,src,pdf,portal-facts.md}`, `web/scripts/{guide-*,guides-pdf,seed-guides,portal-facts}.mjs`, `wf/guides.yml`, `guides-pdf.yml`, `api/jobs/guide-*`, `app/guide-pdf/[portal]`, `/admin/settings/guides`, mig `0044`, `0049`, `0050`, `0055`, `0059`, `0168` | Port `f/guides`, `s/guides.ts`, guide scripts; `kit/guides` renderer |
| Calendar feed recovery (29) | Y (hub watchdog, business signatures) | mig `0062` | With calendar sync |
| Short social video details and post scheduler (11) | Y | mig `2210`, `2220` | Take as is; rename CarmaCars nouns. |
| Returning customer goes to their last salesperson (12) | A (lists) | mig `1152_r35g_leads_open_list`, `2750_r43_sales_chat_ownership` (`bookings.sales_staff_id`), `0177` (`request_claim_minutes` 20, `request_sales_after_minutes` 15) | Adapt: lists; rename CarmaCars nouns. |
| Who a booking is credited to (sales credit) (12) | Y | mig `0057_sales_tracking`, `0058_staff_commissions` (`app.sales_reassign`, `app.ops58`) | Take as is; rename CarmaCars nouns. |
| Staff commission rules (mechanics) (12) | Y | mig `0058_staff_commissions` (`staff_commissions`, `app.commission_retier`, `staff_profiles.commission_bps`), `/admin/money/commissions` | Take as is; rename CarmaCars nouns. |
| Sales remote duties, touches and availability (12) | A | mig `0174_sales_work_modes` (`sales_touches`, `sales_availability`, `app.swm_*`), `f/sales/{RemoteDuties,AvailabilityForm,SalesModesAdmin}.tsx` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sales work mode rules and locked months (12) | A | mig `0174` (`app.swm_rate`, `app.swm_snapshot`, `app.commission_retier`, `app.sales_month_progress`, `app.job_commission_month`), `/va/my-sales` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sales bring in car owners and earn a requested commission (12) | A | mig `0340`, `0341`, `f/sales/SalesOwners.tsx`, `s/actions/sales-owners.ts`, `va_read sales_owners`, `va_do sales_owner_invite`/`sales_owner_commission_request`, `admin_do owner_recruit_decide`, job `carmacars-owner-recruit` (hourly) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Sales see only their own owner leads (12) | A | mig `0342` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Vehicle pages data sources and trims (13) | Y | mig `0097` (first written as 0092) | Take as is; rename CarmaCars nouns. |
| Vehicle page tree, tiers and switches (13) | Y | mig `0097`, `web/src/features/vehicles/` | Take as is; rename CarmaCars nouns. |
| Partner car titles, gearbox/colour case, trim address (13) | Y | mig `0104` | Take as is; rename CarmaCars nouns. |
| Languages: how they are built (13) | Y | mig `2004` | Take as is; rename CarmaCars nouns. |
| Address lookup gives the parts (14) | A | mig `0130`, `maps/google.test.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Social video and post settings (15) | Y | mig `2210_r36b_social_video` (`social_video_*`), `2220`, `0167` (`ads_rate_change_bps`, `ads_social_drafts_enabled`), `f/social` | Take as is; rename CarmaCars nouns. |
| Photo scenes for marketing copies (15) | A (listings) | mig `1053_r35s2_marketing_scenes` (`marketing_scenes`, `vehicle_marketing_photos`, `listing_jobs` kind `marketing_photo`), `api/marketing-photos/[vehicle]`, `s/marketing-photos.ts` | Adapt: listings; rename CarmaCars nouns. |
| Owner recruitment pipeline follow-ups (15) | Y | mig `0217_owner_pipeline`, `f/owner-pipeline`, `/admin/marketing/owner-pipeline`, `/staff/owner-pipeline`, suite `99_owner_pipeline.sql` | Take as is; rename CarmaCars nouns. |
| Renter rewards (CarmaCars Rewards) (15) | A | mig `0214_rewards`, email `renter_rewards_expiring`, `/account/rewards`, `f/rewards`, `s/actions/rewards.ts`, suite `99_rewards.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Booking change windows (16) | Y | mig `0040_operations_gaps` (`booking_change_accept_hours`, `booking_change_reminder_hours`, `booking_change_lead_hours`, `booking_driver_link_hours`), `0066` (`addon_portal_cutoff_hours`), `0046` (`manual_rental_past_max_days`), `0139` (`staff_max_rental_days`) | Take as is; rename CarmaCars nouns. |
| Long rental settings (16) | A (long rentals) | mig `0139_long_rentals` (`long_rental_*`, `staff_may_edit_*`), `1066_r35k_same_rate_fixed_plan`, `0331`, `0148` | Adapt: long rentals; rename CarmaCars nouns. |
| Lead-time pricing tiers (16) | Y | mig `0360_lead_time_pricing` (`lead_time_enabled`, `lead_time_tiers`, `lead_time_insurer`), `0361` (`partner_discount_bps`), `2370_r38_short_notice_waiver` | Take as is; rename CarmaCars nouns. |
| Calendar sync settings (16) | Y | mig `0062` (`calendar_sync_enabled`, `calendar_sync_minutes`, `calendar_feed_alert_failures`), edge `calendar-sync`, `api/ical`, emails `staff_calendar_conflict`, `staff_calendar_feed_failing` | Take as is; rename CarmaCars nouns. |
| Reviews (submission rules) (16) | Y | mig `0016` (`reviews`, `app.submit_review`, `app.public_reviews`, `app.guard_review`) | Take as is; rename CarmaCars nouns. |
| Swap revenue follows the car (segments) (16) | A | mig `0025_owner_answers` (`app.booking_segments`, `app.booking_line_allocation`, `app.segment_overage_km`, `app.cut`, `booking_vehicle_swaps.to_*`, `booking_splits.segment_*`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Move a confirmed booking to another owner's car (16) | A | mig `0025` (`app.booking_before_write`, `app.preview_booking_change`, `app.vehicle_free_locked`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Coverage sold through the company: pricing order (16) | A | mig `0025` (`coverage_prices`, `app.coverage_term`, `app.set_coverage_price`, `app.guard_booking_override`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| iCal import rules (platform trips block the car) (16) | Y | mig `0062` (`app.calendar_feed_apply`), `ical.ts`, `sync-run.ts`, `/admin/calendar-sync`, `/va/calendar-sync` | Take as is; rename CarmaCars nouns. |
| iCal export per platform (16) | Y | mig `0062`, `api/ical/[token]` | Take as is; rename CarmaCars nouns. |
| Recovery email rules (consent, stops, quiet) (16) | Y | mig `0062` (`recovery_emails`, `app.job_booking_recovery`) | Take as is; rename CarmaCars nouns. |
| Payment plans (pay every) (16) | Y | mig `0330` | Take as is; rename CarmaCars nouns. |
| Prepare checklist per pickup and delivery (20) | A (handover items) | mig `1107_r35x_prepare_progress`, `1109_r35x_addon_commission`, `1106_r35x_sales_get_ready`, `f/booking-page` | Adapt: handover items; rename CarmaCars nouns. |
| Vehicle moves log (20) | Y | mig `0020` (`vehicle_moves`, `app.start_vehicle_move`, `app.end_vehicle_move`) | Take as is; rename CarmaCars nouns. |
| Mid-rental vehicle swap (20) | A | mig `0020` (`app.swap_vehicle`, `app.booking_km_driven`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner witnessed Forms C and D (20) | A | mig `0040` (`app.owner_witnessed_forms`), `scripts/gen-owner-agreements.mjs` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| One rate card form and what each rate means (20) | Y | mig `0064_rates_form_sample_delete` | Take as is; rename CarmaCars nouns. |
| Rentals before the listing is finished (20) | Y | mig `0064` | Take as is; rename CarmaCars nouns. |
| Public car code (20) | Y | mig `0079`, `0087` | Take as is; rename CarmaCars nouns. |
| Standard settings on every car added (20) | Y | mig `0087`, `0079` | Take as is; rename CarmaCars nouns. |
| Owner statement rules (21) | A (listers) | mig `1155_r35g_owner_statement_periods` (`statement_cutoff_day` 7), `1702_r35fix_not_collected`, `2371_r38_owner_revenue_switch`, `2480_r40_owner_revenue_hidden_off_calendar`, `1830_r35g_owner_fee_privacy` (`app.owner_redact`), `0156`, `0791`, `owner_hide_insurance_only` | Adapt: listers; rename CarmaCars nouns. |
| Terms grid and upfront invoice (21) | A | mig `0022` (`app.standard_terms`, `app.set_vehicle_terms`, `app.approve_vehicle_terms`, `app.apply_vehicle_terms`, `app.issue_upfront_invoices`, `app.give_fee_change_notice`, `app.propose_schedule_change`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Tracker fees only once trackers exist (21) | A | mig `0029` (`vehicles.tracker_install_pending`, `owner_invoices.kind`, `app.issue_tracker_install_invoice`, `app.record_tracker_installed`, `app.generate_owner_invoice`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Retire and delete a car (21) | Y | mig `0046` | Take as is; rename CarmaCars nouns. |
| Staff home address (required) (21) | Y | mig `0059` (`app.staff_home_address_save`, `home_address_save`), `/va/profile` | Take as is; rename CarmaCars nouns. |
| Owner terms precedence and re-sign (21) | Y | mig `0067_owner_terms_invoices` (wrapped functions suffix `_pre_ot`) | Take as is; rename CarmaCars nouns. |
| Approve: "Terms and first invoice" step (21) | Y | mig `0067` | Take as is; rename CarmaCars nouns. |
| Why a car is not on the site yet (21) | Y | mig `0065` | Take as is; rename CarmaCars nouns. |
| First and last month invoice only by Admin choice (21) | A | mig `0077_owner_signing_light` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Class inference rules (21) | Y | mig `0082`, `0165` | Take as is; rename CarmaCars nouns. |
| Flat monthly payment per car (21) | A (lister flat fee) | mig `0196_flat_monthly_owner_pay`, `owner_statement_vehicles.flat_payment_cents`, `owner_statements.flat_payment_cents`, suite `99_flat_monthly_owner_pay.sql` | Adapt: lister flat fee; rename CarmaCars nouns. |
| Raise a car's fees before signing needs a reason (21) | Y | `f/owner-billing/CarTerms.tsx`, `app.car_terms_change` | Take as is; rename CarmaCars nouns. |
| Listing steps, photo removal, interior windows (21) | A | mig `0521`, `f/listing/window-check.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Import listing photos from a Google Drive link (21) | A | mig `0760`, `0761`, `f/drive-import/*`, `s/drive-import.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Framing and plate-box fixes, reframe button (21) | Y | mig `0660`, `f/listing/{subject-frame,plate-cover}.ts`, `99_studio_framing_plates.sql` | Take as is; rename CarmaCars nouns. |
| Government forms made by themselves (21) | Y | mig `0822`, `f/onboarding/GovernmentForms.tsx`, `99_r34p_onboarding.sql` | Take as is; rename CarmaCars nouns. |
| Car terms follow the current owner (21) | Y | mig `0820` | Take as is; rename CarmaCars nouns. |
| Government forms editable by staff (21) | Y | mig `0870`, `0872`, `f/official-forms` | Take as is; rename CarmaCars nouns. |
| Showroom photo scene, providers and limits (21) | Y | mig `0990`, `1030`, `f/listing/showroom.ts`, `Showroom.tsx`, `1050`, `1054` | Take as is; rename CarmaCars nouns. |
| Photos made in the Worker, not the image service (21) | Y | mig `1050`, `f/listing/worker.ts`, `i/photos/local.ts` | Take as is; rename CarmaCars nouns. |
| CARMA plate in place of the plate cover (21) | Y | mig `1056`, `f/listing/plate-art.ts`, `plate-photo.ts` | Take as is; rename CarmaCars nouns. |
| Make the missing angle (21) | Y | mig `2200` | Take as is; rename CarmaCars nouns. |
| Listing's first photo: plain, model or flyer (21) | Y | mig `2100` | Take as is; rename CarmaCars nouns. |
| Toll and ticket handling windows (22) | Y | mig `0021_tolls_statements` (`toll_*`), `0042` (`toll_read_min_confidence`, `toll_read_auto_charge`, `toll_read_max_pages`), emails `staff_toll_ticket_logged`, `staff_toll_ticket_unmatched`, `renter_named_to_authority`, `owner_toll_ticket` | Take as is; rename CarmaCars nouns. |
| Check-out statement, deposit settlement and closing (22) | Y | mig `0020` (`app.issue_booking_statement`, `app.settle_deposit`, `app.post_rental_payment_result`, `renter_statement_number_seq`, `deposit_holdback_days`, `statement_interest_days`) | Take as is; rename CarmaCars nouns. |
| Later owner revenue and statement reissue (22) | A | mig `0021` (`app.sync_later_owner_revenue`, `app.reissue_owner_statement`, `app.issue_owner_statement`, `app.record_owner_payout`, `app.owner_statement_breakdown`, `owner_credits`, `owner_statements.version`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Company statement draft job, expenses, chart of accounts, exports (22) | Y | mig `0021` (`company_expenses`, `company_expense_categories`, `gl_accounts`, `gl_account_map`, `app.company_statement_csv`, `app.owner_statement_csv`, `app.company_ledger_csv`, `app.job_company_statement_draft`) | Take as is; rename CarmaCars nouns. |
| Test owners and test-notice routing (22) | Y | mig `0037`, `0038` (`owners.is_test`) | Take as is; rename CarmaCars nouns. |
| Company statement sections and PDFs (22) | Y | mig `0037` (`company_statements.sections`, `app.outbox_attachments`), `/admin/reports` | Take as is; rename CarmaCars nouns. |
| Staff commissions in the owner statement (22) | A | mig `0058`, `docs/source/v2_enrollment.md`, `va_agreement.md`, `field_staff_agreement.md` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Card forms opened log (22) | Y | mig `0079` | Take as is; rename CarmaCars nouns. |
| Company model forecast engine and actuals job (22) | A | mig `0420`, `0421`, `f/finance-model/engine.ts`, `l/xlsx.ts`, `l/zip.ts`, `/admin/money/model`, suite `99_investor_model.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Company statement cash tie for an owner invoice on a not-yet-enrolled car (22) | A | mig `0281`, Admin company statements | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner-brought-in commission accrual (22) | A | mig `0340`, `app.booking_staff_commission_cents`, `f/sales/Commissions.tsx`, `/admin/money/commissions` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Referral partner sign-up, link and attribution (24) | A | mig `0164_referral_partners` (`referral_partners`, `app.resolve_referrer`, `public.server_referral_partner_signup`), `/admin/referral-partners/<id>/flyer` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Referral partner kickback ledger (24) | A | mig `0164`, `referral_partner_payouts`, Admin tabs Partners / Kickbacks / Payments made | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| RentalCoverage affiliate link (24) | A | mig `0164`, `/go/coverage`, Admin > Settings > RentalCoverage affiliate | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Referral links between owners (24) | Y | mig `0543`, `0640`, `docs/source/v2_referral_override.md` | Take as is; rename CarmaCars nouns. |
| Role KPI targets (25) | Y | mig `1504_r35c_role_kpis` (`kpi_*`, `app.role_kpis`, `kpi_board`, `staff_scorecard`), `0057`, `f/kpis`, `f/va/Scorecard.tsx` | Take as is; rename CarmaCars nouns. |
| Academy quiz rules (25) | Y | mig `1154_r35g_approval_academy_rebooking` (`academy_read_wpm`, `academy_fail_cooldown_minutes`, `academy_attempts_per_day`, `academy_rapid_seconds`), `0207_academy` (`academy_gate`, `academy_pass_bps`), `2251_no_academy_grace`, `f/academy` | Take as is; rename CarmaCars nouns. |
| Sales remote tiers and first-reply targets (25) | A | mig `0058_staff_commissions` (`staff_commission_bps`, `sales_tier_*`), `0174` (`sales_remote_*`), `0177`, `f/sales` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Academy gate: Welcome page, waivers, guide-driven review (25) | Y | mig `0802`, `0840`, `0842`, `f/academy/{gate.ts,GateCard.tsx}`, `supabase/seed/academy/r34.mjs` | Take as is; rename CarmaCars nouns. |
| 'Stuck?' help thresholds (26) | Y | mig `0510_marketing_team_and_stuck_help` (`stuck_help_on`, `stuck_idle_minutes`, `stuck_errors`), `f/help` | Take as is; rename CarmaCars nouns. |
| In-portal guides (data, access, PDF) (26) | Y | mig `0044_guides_manual_records` (`guides`, `guide_sections`, `guide_reads`, `guide_pdfs`, `app.guide_publish`), `web/src/features/guides/markdown.ts`, `web/scripts/guides-pdf.mjs`, `/<portal>/guide`, `/guide-pdf/<portal>` | Take as is; rename CarmaCars nouns. |
| CI minutes policy (26) | Y | `.github/workflows/ci.yml`, `verify.yml`, `docs/ci-minutes.md`, mig `0044` | Take as is; rename CarmaCars nouns. |
| Guide screenshot upkeep (0049) (26) | Y | mig `0048`, `0049`, `0050`, `web/scripts/guide-upkeep.mjs` | Take as is; rename CarmaCars nouns. |
| Guide upkeep retry ladder and queue clearing (26) | Y | mig `0059_guides_auto_sales_commission_only` (`app.guide_auto_update`), `web/scripts/guide-upkeep.mjs` | Take as is; rename CarmaCars nouns. |

### Rows in R5

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Channel API for distribution partners (6) | A (aggregators) | `api/channel/v1/[...path]`, `f/channel`, `docs/channel-api.md`, mig `2304_r37_channel_api` | Aggregators read listings and availability |
| Field (crew) portal (7) | A (inspectors/couriers) | `web/src/app/staff/field/*`, `f/field`, `f/field-portal`, mig `0159_field_portal_design`, `0930_r35x_field_work` | Inspectors or couriers, only if the owner adds them |
| Investor portal (7) | A | `web/src/app/investor/*`, `f/investor`, mig `0031_staff_investor_portals`, `0150_owner_investor_portal_design` | Off by default |
| AI car value estimate (11) | A (item value for deposit) | `f/car-value`, `api/jobs/car-values`, mig `1202` | Item value used to set the deposit |
| Partner CRM sync (12) | A | `f/partner-crm`, `i/crm`, `api/jobs/partner-crm`, mig `0147` | Only if a partner asks for it |
| Investor search traction (13) | A | mig `1507` | With investor portal |
| Affiliate coverage link (14) | A (protection affiliate) | `app/go/coverage`, `/admin/settings/coverage-affiliate` | Protection affiliate link |
| Facebook Marketplace kits (15) | A | `f/marketplace`, `s/marketplace-zip.ts`, `/admin/marketing/marketplace`, `/staff/marketplace`, mig `0410`, `0510`, `docs/runbooks/marketplace.md` | Post kits for listings |
| Listing channels (15) | A (aggregators) | `/admin/marketing/channels`, `api/feeds/[token]`, mig `0216` | Feeds to aggregators |
| Investor video (15) | A | `web/scripts/investor-video/`, `wf/investor-video.yml`, `docs/investor-video/` | Only with the investor portal |
| Coverage choice + card coverage (17) | A (protection plan) | `f/coverage`, `f/protection`, `/credit-card-rental-coverage`, mig `0071`, `0131`, `0203`, `0890`, `1400`, `1401`, `2540`, `2541`, `2673` | Protection plan for renters, if a partner insurer is signed (OPEN_QUESTIONS) |
| RentalCover quotes (17) | A | `s/rentalcover.ts`, `i/rentalcover`, mig `1202` | Third-party protection quotes pattern |
| Incident card (printable + digital) (18) | A (item care card) | `f/incident-cards`, `app/incident`, `/admin/vehicles/incident-cards`, mig `0813`, `1150` | Item care card with QR |
| Field jobs (20) | A (inspections) | `f/field`, `/admin/field-jobs`, `/staff/field/jobs/[id]`, mig `0006`, `0020`, `0880`, `1051`, emails `staff_field_job_*` | Inspections or courier jobs, only if staff do them |
| Field help and referrals (20) | A | `/staff/field/{help,referrals,sales}` | Only with field staff |
| Tolls, tickets, fines (20) | A (fines on items) | `f/tolls`, `/admin/tolls/*`, `api/staff/toll-read/[id]/file`, mig `0009`, `0021`, `0042`, emails `owner_toll_ticket`, `staff_toll_ticket_*`, `renter_named_to_authority` | Fines on items matched to who had it |
| Maintenance tracker (20) | A | `f/maintenance`, `/admin/maintenance`, mig `0089`, `2740` | Lister service history for equipment |
| Fleet supplier route (21) | A (rental shops) | mig `0710` | Port `0710` |
| Partner rental companies (21) | A | `f/partner`, `/admin/partners`, mig `0093`, `0105`, `0361` | Port `f/partner`, `0093`, `0105`, `0361` |
| Move item to another owner (21) | Y | mig `0240` (guides), `0820` | Port `0820` |
| Owner exit, buyout, mode change (21) | Y | mig `0002`, emails `owner_exit_*`, `owner_mode_change_notice`, `staff_exit_notice_received` | Port `0002`, `owner_exit_*` |
| Profit extras for supplier (21) | A | `f/profit-extras`, mig `0581` | Port `f/profit-extras`, `0581` |
| Owner referral links (21) | Y | mig `0543`, `/owner/referral-agreement/[id]` | Port `0543` |
| Turo/marketplace import (21) | A | `f/turo`, `/staff/turo`, `scripts/turo-gmail.gs`, `api/inbound/turo`, `api/jobs/turo-rematch`, mig `0063`, `0088` | Pattern only: import a lister's listings from another site |
| Supplier fee invoices (22) | A | `f/owner-billing`, `/owner/invoices`, `/admin/invoices`, mig `0007`, `0067`, `0077`, `0874`, emails `owner_invoice_*`, `owner_fee_invoice`, `owner_in_arrears` | Only if listers pay subscription fees |
| Automatic monthly debit (PAD) (22) | A | `supabase/functions/owner-debit`, `/admin/debits`, mig `0037`, `0038`, `0056`, `0204`, `0584`, `0871`, emails `owner_debit_*`, `owner_pad_confirmed`, `staff_owner_debit_*` | Only with lister fees |
| Kickbacks and repair costs in profit (22) | A | `/admin/money/kickbacks`, `api/staff/profit-extras`, mig `0581` | Port `/admin/money/kickbacks`, `0581` |
| Finance model sheets (22) | A | `f/finance-model`, `s/finance-model.ts`, `/admin/money/model`, `app/admin/money/model/excel`, mig `0420` | Port `f/finance-model`, `0420` |
| Investor register + contracts (23) | A | `/admin/investors`, mig `0010`, `0210`, `docs/source/v2_investment.md`, emails `investor_*` | Off by default |
| Investor deck (23) | A | `f/deck`, `/investor/deck`, `/admin/investors/deck`, mig `0083`, `0851` | Off by default |
| Live model sheets (23) | A | `f/investor-model`, `s/investor-model.ts`, `/investor/model`, mig `0420`, `1850` | Off by default |
| Investor statements + docs + signing (23) | Y | `/investor/statements`, `/investor/sign`, `app/investor/statements/year/[year]` | Off by default |
| Investor updates (23) | Y | `/investor/updates`, mig `0580` | Off by default |
| Partner widget and feed (24) | Y | `app/partner-widget/[partner]`, `app/partner-feed/[partner]`, `s/partner-feed.ts` | Port `app/partner-widget/[partner]`, `app/partner-feed/[partner]` |
| Channel partners (distribution) (24) | A | `f/channel`, `/admin/settings/partners` | Port `f/channel`, `/admin/settings/partners` |
| Store app (Capacitor) (27) | A | `apps/carmacars/`, `wf/apps.yml`, `docs/apps/`, `l/native/`, mig `0390` | Capacitor shell; ships in R1A (Apps release), not R5 |
| Field staff manifest (27) | A | `app/staff/field/manifest.webmanifest`, `web/scripts/gen-field-icons.mjs` | Only with field staff |
| Camera + barcode in browser (27) | A | `f/vin`, `l/native/camera.ts`, mig `0560` | Camera capture for listing photos |
| Missed debit recovery (29) | Y (hub watchdog, business signatures) | mig `0871` | With automatic debit |
| Assistant portal limits (6) | Y | mig `0031` (`app.va_list`, `app.va_read`, `app.va_do`, `app.va_guard_booking_edit`, `app.investor_do`, `staff_blocked_terms`, `task_rules approve_refund`/`investor_request`) | Take as is; rename CarmaCars nouns. |
| Finance works the Partners section (6) | Y | mig `1061` | Take as is; rename CarmaCars nouns. |
| Portal homes: next thing first (7) | Y | `f/portal/now.ts` (`NowPanel`), `f/portal-nav/tabs.test.ts`, `ch/2026-11-06-portals-revamp.md` | Take as is; rename CarmaCars nouns. |
| Marketplace posting settings (15) | A (listings) | mig `0410_marketplace_kits` (`marketplace_posts_per_day`, `marketplace_renew_days`, `marketplace_location`), `0510` (`marketplace_max_live_per_car`, `marketplace_listing_days`), `1053`, `ch/11-06-marketplace-kits.md` | Adapt: listings; rename CarmaCars nouns. |
| Card picked from a searchable list, with a coverage check (17) | Y | mig `1400`, `0131`, `app.card_product_check` | Take as is; rename CarmaCars nouns. |
| Change protection (staff and renter) and the coverage order (17) | Y | mig `2540`, `2541`, `app.protection_block` | Take as is; rename CarmaCars nouns. |
| Maintenance settings (20) | A (listed gear) | mig `0089_maintenance_tracker` (`maint_*`), `2740_r43_owner_km`, `f/maintenance` | Adapt: listed gear; rename CarmaCars nouns. |
| Calendar functions (preview and apply change) (20) | Y | mig `0020` (`app.calendar_preview_change`, `app.calendar_apply_change`, `app.vehicle_calendar`, `app.master_calendar` re-created) | Take as is; rename CarmaCars nouns. |
| Toll intake, validation and duplicates (20) | A | mig `0021_tolls_statements` (`app.log_toll_ticket`, `app.import_toll_batch`, `app.toll_intake_row`, `toll_import_profiles`, `vehicle_transponders`, `vehicle_plate_history`, `app.resolve_toll_vehicle`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Toll charge, bill-to-owner and settle (20) | A | mig `0021` (`app.charge_toll_ticket`, `app.charge_after_rental`, `app.bill_toll_to_owner`, `app.mark_toll_company_paid`, `app.record_toll_authority_payment`, `app.dispute_toll_ticket`, `app.name_renter_to_authority`, `app.close_toll_ticket`, `app.job_toll_watch`, cron `carmacars-toll-watch`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Cleaning block after each trip (20) | Y | mig `0040_operations_gaps` (`app.sync_turnaround_block`, `app.remove_turnaround_block`) | Take as is; rename CarmaCars nouns. |
| Toll notice reading and review (20) | A | mig `0042_tolls_plates_forms` (`toll_notice_reads`, `toll_notice_read_lines`, `app.toll_read_save`, `app.toll_read_confirm`, `app.toll_read_line_import`), `web/src/features/tolls/parse.ts`, `/admin/tolls/read`, `/va/tolls/read` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Toll reading profiles (20) | A | mig `0042` (`app.toll_profile_upsert`, `/admin/tolls/profiles`, `/va/tolls/profiles`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Deleting sample cars with requests, stale requests (20) | Y | mig `0064` | Take as is; rename CarmaCars nouns. |
| Maintenance items, intervals and tires (20) | A | mig `0089_maintenance_tracker` (`app.addon_applies`, `app.addons_for_car`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Recording a service and billing it (20) | A | mig `0089` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Maintenance reminders and blocks (20) | A | mig `0089`, `web/src/features/maintenance/` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Insurer gate on handovers is a setting (20) | Y | mig `0683`, `99_handover_policy_switch.sql` | Take as is; rename CarmaCars nouns. |
| Owner dashboard live data (21) | Y | mig `2522_r41_live_updates`, `2740_r43_owner_km`, `1304`, `f/owner` | Take as is; rename CarmaCars nouns. |
| Marketplace-trip email import settings (21) | A (other marketplaces) | mig `0063_turo_email_quiet_alerts` (`turo_email_enabled`, `turo_email_address`, `turo_email_forwarders`, `turo_email_ai`, `turo_email_keep_days`), `s/turo-ai.ts`, `f/turo`, `api/jobs/turo-rematch` | Adapt: other marketplaces; rename CarmaCars nouns. |
| Owner portal data rules (21) | Y | mig `0022` (`app.owner_portal_vehicles`, `owner_portal_bookings`, `owner_portal_money`, `owner_portal_documents`, `app.owner_book_own_vehicle`) | Take as is; rename CarmaCars nouns. |
| Owner on-screen agreement signing (21) | A | mig `0029_owner_portal` (`app.owner_open_agreements`, `app.owner_sign_agreements`, `app.attach_owner_signed_copy`, `app.admin_issue_upfront_invoices`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner invoice payment and offline payments (21) | A | mig `0029` (`app.record_owner_invoice_payment`, `app.record_owner_offline_payment`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Applications inbox (21) | A | mig `0053`/`0054`, `/admin/applications` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Vehicle supply types (21) | A | mig `0046_supply_manual_rentals`, `0049` (`vehicles.supply_type`, `app.vehicle_terms`, `partner_commission_bps`, `partner_insurance_warn_days`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Simple signing packages (21) | Y | mig `0049_simple_signing_guide_upkeep` (`signing_packages`, `signing_package_documents`), `web/src/features/person-agreements/model.ts` | Take as is; rename CarmaCars nouns. |
| Sales role is commission only (21) | A | mig `0059`, `docs/source/va_agreement.md`, `va_hiring_package.md` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Add a car for an owner (staff entry) (21) | Y | mig `0067` | Take as is; rename CarmaCars nouns. |
| Owner account without a car (21) | Y | mig `0087` (section 6) | Take as is; rename CarmaCars nouns. |
| Owner agreements preview before approval (21) | A | mig `0192_owner_preview_form_fixes` (`public.server_owner_agreement_preview_facts`), `f/owner-agreement/preview`, `/owner/sign` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Flat-rate owner agreement set (21) | A | mig `0205_flat_rate_owner_agreements`, suite `99_flat_rate_owner_agreements.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner fees taken from the revenue statement (21) | A | mig `0204_owner_fees_from_statement`, suite `99_owner_fees_from_statement.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner invoice "How it's paid" (deduct from payouts) (21) | A | mig `0238_owner_charges_from_payouts`, suite `99_release_23.sql` section 12 | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owners sign each government form on screen (21) | Y | mig `1000`, `app.onboarding_checklist` | Take as is; rename CarmaCars nouns. |
| Owner debit schedule (22) | A (listers) | mig `0037_owner_debit` (`owner_debit_*`, `owner_statement_email_day`, `company_statement_email_day`), `0021` (`company_statement_draft_days_before_payout`), `0067` (`owner_invoice_due_days`), `0018` (`notify_statements_reminder_day`, `notify_statements_reminder_time`), `0022` (`fee_change_notice_days`), `0900` (`owner_void_hold_minutes`, `owner_void_next_day_hour`), edge `owner-debit` | Adapt: listers; rename CarmaCars nouns. |
| Post-rental charge assessment (22) | Y | mig `0020` (`app.assess_check_in`, `app.return_findings`, `app.set_assessed_line`, `fee_types`) | Take as is; rename CarmaCars nouns. |
| Rates and fees admin functions (22) | A | mig `0020` (`app.set_rate_card`, `app.set_vehicle_fee_override`, `app.booking_fee_term`, `app.snapshot_booking_fee_terms`, `app.preview_bulk_rate_change`, `app.apply_bulk_rate_change`) | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner debit mechanics (22) | A | mig `0037_owner_debit` (`owner_debit_enabled`, `billing_day` 15, `owner_debit_notice_days` 10, `owner_debit_retry_gap_days`, `owner_debit_run_hour` 6, `app.job_owner_debit_notices`, `app.owner_debit_claim`, `app.owner_debit_result`, `app.owner_debit_fail`, `app.owner_mandate_inactive`), edge `owner-debit`, crons `carmacars-owner-debit`, `carmacars-owner-debit-notices`, `/admin/debits` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Late fee and debit-return rules in settings (22) | A | mig `0051_legal_texts_fixes`, `0056`, `0037`, `web/src/integrations/payments/stripe.ts`, `supabase/functions/owner-debit/run.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| PAD confirmation email (22) | A | mig `0051` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Owner invoice lifecycle (draft, issue, void, credit note) (22) | A | mig `0067`, `/admin/invoices` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Commission base: what comes off on refunds (22) | Y | mig `0079` audit fixes | Take as is; rename CarmaCars nouns. |
| Owner debit preview, hold and setup link (22) | Y | mig `0584`, ops_read `owner_debit_preview`, action `owner_debit_setup_link`, `tests/e2e/debit.spec.ts` | Take as is; rename CarmaCars nouns. |
| Already paid outside the platform (22) | Y | mig `0780`, `record_manual_payment` | Take as is; rename CarmaCars nouns. |
| No HST on the owner Insurance Fee or Registration Fee (22) | Y | mig `0873`, `0874`, `1105` | Take as is; rename CarmaCars nouns. |
| Investor deck: access, settings and figures (23) | A | mig `0083`, `web/src/features/deck/Deck.tsx`, `features.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Investor deck slides, return calculator, print (23) | A | `web/src/features/deck/returns.ts`, `web/scripts/deck-shots.mjs` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Deck: how we make money slide (23) | A | mig `0094`, `web/src/features/deck/features.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Investor Live sheets (23) | A | mig `0420`, `0421_live_model_guides`, `/investor/model`, `f/investor-model/calc.ts`, suite `99_investor_model.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Add an investor (23) | A | mig `0210_investor_create`, `f/admin/AddInvestor.tsx`, suite `99_investor_create.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Partner-rate basis: pricing, tiers and payout split (24) | A | mig `0093_partner_fleet`, `0105`, `web/src/features/partner/agreement.ts` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Partner fleet import and no-year cars (24) | A | mig `0093` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |
| Partner fleet on our own pricing (listed rates, discount, kickback) (24) | A | mig `0361`, `0362`, `f/partner/agreement.ts`, `f/rates/lead-time.ts`, suite `99_lead_time_partner_pricing.sql` | Adapt: this business's nouns, fields and rules; rename CarmaCars nouns. |

### Provided by the Almash hub (this repo only wires the contract)

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Self-heal that learns (3) | Y | `wf/self-heal.yml`, `.github/self-heal/{heal.mjs,runbook.json}`, `l/self-heal/decide.ts`, `docs/runbook-outage.md` | One runbook at the hub; this business adds its signature names to `.github/self-heal/runbook.json` equivalent at the hub |
| Phone line check (3) | Y | `wf/quo-check.yml` | The hub owns the Quo line |
| Two-step sign-in (TOTP) (6) | Y | `/two-step`, `/two-step/setup`, `l/auth/totp.ts`, `ch/10-21-passwords-cookies-health.md` | Staff 2FA at the hub (aal2 in the SSO assertion); customer TOTP optional later |
| Phone without SMS (abroad) (6) | Y | mig `0843_hotfix_contact_phone` | Staff phones live at the hub |
| Staff quiet hours + focus mode (9) | Y | mig `0466_staff_alerts_features`, `1872_r35gaps4_staff_quiet_texts_emails` | Per-person quiet hours live with the staff record at the hub; business tags urgency |
| Quo webhook intake (10) | A (shared line) | `api/webhooks/quo`, `f/phone/webhook.ts`, mig `0085_quo_phone`, `0270`, `0535` | Quo webhooks land at the hub (spec 9); this business receives forwarded events and exposes `/internal/v1/customers/lookup?phone=` |
| Caller pop-up (incoming call) (10) | A (shared line) | `f/caller/{CallerPopup.tsx,model.ts,caller.css}`, `api/staff/phone`, mig `0800_r34n_caller_popup`, `0970_r35z_roles_alerts`, `ch/11-08-r34-caller-popup.md`, e2e `caller-popup.spec.ts` | Pop-up lives at the hub; this business supplies its record card (open items, balance) through `customers/lookup` |
| Pop-up behaviour (10) | Y | `f/caller/CallerPopup.tsx`, `ch/11-12-r43-call-helper.md` | Hub `CallPopup.tsx` |
| After-call summary (10) | A (shared line) | mig `0085_quo_phone`, `1880_r35_call_recordings`, `s/twilio-call.ts`, `i/transcribe`, `api/staff/phone/recording` | Quo summary at the hub; this business shows it on the person timeline |
| Texts inbox (Texts and calls) (10) | A (shared line) | `f/phone/{PhoneInbox,InboxTabs,PhoneTimeline}.tsx`, `/admin/messages`, `/staff/messages`, mig `0085`, `0500_consolidation` | One thread per number at the hub; this business links to it |
| Quo contacts sync (10) | A | `f/phone/quo-contacts.ts`, `api/jobs/phone`, mig `0190_quo_contacts_visitor_names` | Contacts sync runs at the hub |
| Caller's own mobile (10) | Y | `f/phone/my-number.ts`, mig `2460_r40_caller_mobile`, `2461_r40_calls_guides` | Staff mobile at the hub |
| Call transcription + summaries (11) | Y | `i/transcribe/workers-ai.ts`, mig `1880` | Quo transcripts at the hub |
| AI interview scoring (11) | Y | `s/interviews.ts`, `api/careers/interview/[token]`, mig `0380`, `0585`, `2590`, `2672`, `2680`, `2695` | One hiring hub |
| Staff agreements auto (18) | Y | `f/person-agreements`, `s/staff-agreement-auto.ts`, `web/scripts/gen-person-agreements.mjs`, mig `1060`, `2470`, `docs/source/va_agreement.md` | Staff agreements belong to the hub hiring flow |
| Field shifts and picker (20) | Y | `f/staff-schedule`, `/staff/field/shifts`, mig `0931`, `1770`, `2250` | Schedules and shifts at the hub (group staff); business reads on-duty list |
| Clock in/out with location (20) | Y | `f/staff-clock`, mig `0881`, `1061` | Clock at the hub Location is asked only of field staff; customer service, Fleet and Finance clock in without it (`1061`). |
| Field pay and spending (20) | A | `f/field-pay`, `s/field-finance.ts`, `/admin/money/field-pay`, `/staff/field-spending`, mig `0151`, `0165` | Group payroll at the hub; field spending per business in R4 |
| Careers site + applications (25) | Y | `/careers`, `/careers/[slug]/apply`, `f/careers`, `s/careers.ts`, mig `0173`, `0179`, `0180`, `0219`, `1067`, `docs/source/va_hiring_package.md` | One hiring hub (`hub/src/lib/hiring`); this site links to it |
| Scoring and stages (25) | Y | `/admin/hiring`, `sa/hiring.ts`, mig `0173`, `0226`, emails `applicant_*` | Hub hiring |
| Interview booking (25) | Y | `/careers/book/[token]`, `/careers/book/[token]/confirm`, mig `0179`, `0189`, `0199`, `0211`, `0229`, `1068`, `2590` | Hub hiring |
| Google Meet interviews (25) | Y | `f/meet`, `s/meet/google.ts`, `api/google/calendar/*`, `api/jobs/meet`, mig `2303` | Hub hiring |
| AI interviews (25) | Y | `/careers/interview/[token]`, `s/interviews.ts`, `api/jobs/interviews`, mig `0380`, `0585`, `2590`, `2672`, `2680`, `2695`, `ch/11-06-interview-microphone.md` | Hub hiring |
| One-step Hire (25) | Y | `s/hire.ts`, `s/invite.ts`, mig `0730`, `0970` | Hub hire creates the membership; `POST /staff/sync` reaches this business |
| Staff onboarding gate (25) | Y | `f/staff-onboarding`, `/staff/welcome`, `sa/welcome.ts`, mig `1060`, `1151`, `1154`, `2251`, `2373`, `2470`, email `staff_agreement_reminder` | Gate at the hub before any membership is active |
| Townhall (25) | Y | `f/townhall`, `/admin/townhall`, `/staff/townhall`, `api/townhall-ics`, `api/townhall-join`, mig `1062`, `1068`, `1505`, `2590` | Group townhall with a slide per brand from `/internal/v1/changes` |
| Schedules (25) | Y | `f/staff-schedule`, `/admin/schedules`, `/staff/schedule`, mig `1502`, `2250` | At the hub; `/internal/v1/staff` reports `on_shift` |
| Clock, breaks, inactivity (25) | Y | `f/staff-clock`, `/admin/timesheet`, `/staff/timesheet`, `/staff/hours`, mig `1061`, `1800`, email `staff_inactivity_warning` | At the hub |
| Payroll (25) | Y | `f/payroll`, `/staff/payroll`, `sa/staff-pay.ts`, mig `0931`, `1503`, email `staff_pay_statement` | Group payroll |
| Sales leaderboard and KPI scorecards (25) | Y | `f/sales-leads/SalesDashboard.tsx`, `f/kpis` | Sales leaderboard from the sales dashboard only; no staff points, badges or challenges (not wanted). |
| Team group messages (25) | Y | email `staff_team_group` | `staff_team_group` from the hub |
| Staff list and per-person pages (25) | Y | `/admin/staff`, `/admin/staff/[id]/sales` | Hub Staff page; this business serves `/internal/v1/staff` |
| Who has not signed (25) | Y | `f/manual` | Hub hiring |
| Self-heal runbook signatures (29) | Y (hub watchdog, business signatures) | `.github/self-heal/{runbook.json,heal.mjs}`, `l/self-heal/decide.ts`, `wf/self-heal.yml` | Add this business's signatures to the hub runbook |
| Text quiet hours end on the Toronto clock (9) | Y | mig `0282_text_quiet_end_clock` | Provided by the hub; this business only wires the contract. |
| Call recording via the Twilio bridge (10) | A (shared line) | mig `1880_r35_call_recordings` (`phone_twilio_record`, `phone_twilio_delete_recording`), `s/twilio-call.ts`, `api/webhooks/twilio` | Provided by the hub; this business only wires the contract. |
| Quo webhook mechanics, STOP words, AI limits (10) | Y | mig `0085_quo_phone`, `web/src/features/phone/`, `scripts/deploy/quo.mjs` | Provided by the hub; this business only wires the contract. |
| Quo webhook duration rounding (10) | Y | `api/webhooks/quo`, `ch/2026-10-27-quo-whole-seconds` | Provided by the hub; this business only wires the contract. |
| Call from the site needs the caller's mobile (10) | Y | mig `2460`, `2461`, `QuoButtons.tsx` | Provided by the hub; this business only wires the contract. |
| Field checklists by job kind (20) | Y | mig `0033_gap_close` (`app.field_checklist`, `field_jobs.checklist`, `app.field_job_checklist`, `app.field_complete_job`) | Provided by the hub; this business only wires the contract. |
| Field job window and report (20) | Y | mig `0031`, `0033` (`app.field_read`, `app.field_do`, `app.field_report`, `field_job_details`) | Provided by the hub; this business only wires the contract. |
| Field portal: one Today list (20) | Y | mig `0930`, `0931`, `0932`, `f/field-portal/model.ts`, `99_r35x_field_portal.sql` | Provided by the hub; this business only wires the contract. |
| Fleet collects payments (20) | Y | mig `0970`, `1040`, `/staff/fleet/calls` | Provided by the hub; this business only wires the contract. |
| Staff schedules and duty board (25) | Y | mig `1502_r35c_staff_schedules` (`staff_schedules`, `app.staff_day_status`, `staff_late_grace_minutes`), `1061` (`va_clock_starts`, `va_clock_days`), `/admin/schedules`, `/staff/schedule`, alert `staff_clock_reminder` | Provided by the hub; this business only wires the contract. |
| Breaks and idle rules (25) | Y | mig `1800_r35d_breaks_idle` (`va_breaks_paid`, `va_break_reminder_minutes`, `va_idle_alert_minutes`, `va_idle_followup_minutes`, `va_idle_nudge_minutes`, `va_idle_call_grace_minutes`, `va_idle_townhall_grace_minutes`, `kpi_idle_minutes_week`), `f/staff-clock/ActivityBeat.tsx` | Provided by the hub; this business only wires the contract. |
| Townhall details (25) | Y | mig `1062_r35k_townhall` (`townhall_weekday`, `townhall_time`, `townhall_minutes`, `townhall_call_url`, `townhall_finance_to_staff`), `1068`, `1505_r35c_townhall_deck` (`townhall_stories`, `townhall_social`, `townhall_attendance`, `app.townhall_lockouts`), `2590`, `api/townhall-join`, `api/townhall-ics` | Provided by the hub; this business only wires the contract. |
| Staff onboarding approvals (25) | Y | mig `1060_r35k_staff_onboarding`, `1151_r35g_staff_onboarding_gate`, `1154`, `2680`, `f/staff-onboarding/{Approvals,Pipeline}.tsx`, settings `whatsapp_sales_group_url`, `whatsapp_team_group_url`, `staff_onboarding_gate` | Provided by the hub; this business only wires the contract. |
| Hiring rules and AI interview settings (25) | Y | mig `0380_ai_interviews` (`hiring_ai_*`), `0585` (`hiring_ai_answer_seconds`, `hiring_ai_retakes`, `hiring_ai_video_days`), `1060` (`hiring_refer_va_to_sales`, `hiring_auto_hire_sales`, `hiring_ai_all_roles`), `1067` (`in_person_area_km`), `2590` (`hiring_ai_auto_decide`, `hiring_ai_harder`), `2680`, `2695`, `0173` (`hiring_sms_reminders`, `hiring_apply_hourly_limit`) | Provided by the hub; this business only wires the contract. |
| Hiring roles, screening and booking (25) | Y | mig `0173_careers_hiring` (`app.hiring_score`, `app.hiring_screen`, `public.server_hiring_apply`, `public.hiring_role_public`), `f/careers`, suite `99_careers_hiring.sql` | Provided by the hub; this business only wires the contract. |
| Interview days and slots (25) | Y | mig `0173`, `0181_no_evening_reminder` | Provided by the hub; this business only wires the contract. |
| Interview rubric and ranking (25) | Y | mig `0173`, `/admin/hiring`, `sa/hiring.ts` | Provided by the hub; this business only wires the contract. |
| Applicant privacy (25) | Y | mig `0173` | Provided by the hub; this business only wires the contract. |
| Remote assistant screening and firm rate (25) | Y | mig `0179_va_screening`, `0180_va_firm_rate`, `hiring_roles` | Provided by the hub; this business only wires the contract. |
| Interview reminder as a text only (25) | Y | mig `0199_interview_reminder_text_only` | Provided by the hub; this business only wires the contract. |
| Interview slots follow the Toronto clock (25) | Y | mig `0189_interview_slots_dst` | Provided by the hub; this business only wires the contract. |
| Application pay-mismatch note (25) | Y | `f/careers` | Provided by the hub; this business only wires the contract. |
| Hiring calls table and Previous/Next call (25) | Y | `/admin/hiring` | Provided by the hub; this business only wires the contract. |
| No interview invitation without an open call time (25) | Y | mig `0211_hiring_waiting_for_day`, email `applicant_new_times`, suite `99_hiring_waiting_for_day.sql` | Provided by the hub; this business only wires the contract. |
| Interview mode follows the role; remote calls confirmed (25) | Y | mig `0229_hiring_call_confirm`, `f/careers/ConfirmCall.tsx`, `/careers/book/[token]/confirm`, `s/actions/careers.ts` (`confirmCall`), emails `applicant_confirm`, `applicant_unconfirmed` | Provided by the hub; this business only wires the contract. |
| Hiring decisions and "Emails to send" (25) | Y | mig `0226_hiring_decisions`, `f/careers/decisions.ts`, suite `99_release_23.sql` section 4 | Provided by the hub; this business only wires the contract. |
| Remote applicants go to the AI interview (25) | Y | mig `0535`, `99_r27b_remote_to_ai.sql`, email `applicant_ai_interview_sorry` | Provided by the hub; this business only wires the contract. |
| AI interview for remote roles: flow, questions, follow-ups, privacy (25) | Y | mig `0380`, `0381`, `s/interviews.ts`, `f/careers/{Interview.tsx,ai-interview.ts,admin/AiInterview.tsx}`, `api/jobs/interviews`, email `applicant_ai_interview` | Provided by the hub; this business only wires the contract. |
| Staff pay details (25) | Y | mig `0730`, `f/staff/pay-details` | Provided by the hub; this business only wires the contract. |
| Staff agreement gate and team groups (25) | Y | mig `1060`, `staff-agreement-auto.ts` | Provided by the hub; this business only wires the contract. |
| Staff onboarding gate: academy, agreement, WhatsApp, in order (25) | Y | mig `1151`, `app.staff_fully_onboarded` | Provided by the hub; this business only wires the contract. |
| Applicant location checks (25) | Y | mig `1067` | Provided by the hub; this business only wires the contract. |
| Field applicant live calls (25) | Y | mig `1068` | Provided by the hub; this business only wires the contract. |
| Welcome says what the agreement waits for (25) | Y | mig `2470` | Provided by the hub; this business only wires the contract. |
| Hiring pipeline and onboarding approval in sight (25) | Y | `r43-ux`, `features/staff-onboarding/Pipeline.tsx` | Provided by the hub; this business only wires the contract. |

### Provided by almash `infra/` (copy the template, nothing to build)

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Self-hosted Supabase on a VPS (1) | Y | `infra/vps/` (`bootstrap.sh`, `cloud-init.yaml`, `supabase/docker-compose.yml`, `bin/`), mig `0194_self_hosted_usage_safeupdate` | Slim set from `infra/compose/biz` (auth, rest, storage); no Kong, no Edge runtime (spec D2) |
| VPS provisioning, copy and cutover (1) | Y | `wf/vps-provision.yml`, `vps-copy.yml`, `vps-cutover.yml`, `infra/vps/CUTOVER.md`, `infra/vps/scripts/{copy,cutover,sequences.sql,filter-data.py}` | `almash db create <slug>` and spec 12 cutovers A and B replace these workflows; port only `filter-data.py` ideas if old data is filtered |
| VPS operations workflow (1) | Y | `wf/vps-ops.yml`, `infra/vps/scripts/{backend.sh,make-env.sh,jwt-keys.mjs,auth-env.mjs}` | `infra/bin/almash` named operations; no per-business ops workflow |
| Encrypted secrets in the repo (1) | Y | `scripts/secrets/sops-init.sh`, `docs/runbooks/sops-secrets.md`, `infra/vps/bin/secret` | Secrets live in `/opt/almash/env/<slug>.env` and GitHub environment `production` (spec 10.2) |
| Encrypted nightly backup + restore test (3) | Y | `wf/backup.yml`, `scripts/backup/{backup,restore-test,prune-reports,keep}.sh`, `docs/backups.md` | `infra/systemd/almash-backup.*` covers every database |
| WAL archiving + point-in-time restore test (3) | Y | `wf/vps-backup.yml`, `infra/vps/bin/{walg,walg-base,wal-push,wal-archive,walg-restore-test,backup-configure}`, `infra/vps/systemd/*`, `ch/10-30-backup-wal-size.md` | wal-g timers in `infra/systemd` |
| Storage (files) backup (3) | Y | `infra/vps/bin/storage-backup`, `systemd/carmacars-storage-backup.*`, `infra/vps/scripts/backup-retention.sh` | `almash-files-backup.*` covers `data/storage/<slug>` |
| VPS health probe (3) | Y | `wf/vps-health.yml`, `infra/vps/health/`, `infra/vps/bin/health-local` | `almash-health.timer` |
| Outage runbook (3) | Y | `docs/runbook-outage.md` | `docs/runbooks/` in the almash repo; add a business section |
| VPS health (5 min) (29) | Y (hub watchdog, business signatures) | `wf/vps-health.yml`, `infra/vps/health/` | Server timer |
| Backups restore-tested (29) | Y (hub watchdog, business signatures) | `wf/backup.yml`, `wf/vps-backup.yml` | Server timers |
| Worker failures report and report pruning (3) | Y | `web/scripts/cf-errors.mjs`, `scripts/backup/prune-reports.sh`, mig `0076` | Covered by the almash `infra/` template; nothing to build here. |
| Nightly backup retention (3) | Y | `wf/vps-backup.yml`, `infra/vps/scripts/backup-retention.sh apply`, `scripts/backup/keep.sh`, `scripts/deploy/email-templates-sql.mjs`, `app.seo_snapshot_refresh`, `ch/2026-11-06-owner-todo-usage-noise.md` | Covered by the almash `infra/` template; nothing to build here. |

### Not built (reason given)

| Inventory row (section) | Mark | CarmaCars files to open | What to build or change here |
|---|---|---|---|
| Cloudflare Worker target (OpenNext) (1) | Y | `web/custom-worker.ts`, `web/wrangler.jsonc`, `web/open-next.config.ts`, `scripts/deploy/{cloudflare.sh,wrangler-config.mjs,keep-assets.mjs,open-next/}` | Spec D1: Node standalone in Docker only |
| Dual hosting switch (1) | Y | `l/platform/runtime.ts`, `docs/hosting/off-cloudflare.md` | Spec D1: one hosting target, no `HOSTING_TARGET` |
| Worker rollback, tail and logs (1) | Y | `wf/worker-rollback.yml`, `worker-tail.yml`, `cf-logs.yml`, `web/scripts/{cf-errors,cf-traffic,cf-analytics}.mjs` | Rollback is `ci.yml` workflow_dispatch `rollback` (previous image) |
| Owner's own trip (16) | Y | mig `1301` | n/a: a lister blocks dates instead |
| GPS tracker dashboard (20) | A | `f/tracking`, `f/tracker-product`, `s/tracker.ts`, `api/tracker/ingest`, `/admin/vehicles/tracking`, `web/scripts/tracker-sim.mjs`, mig `0400`, `0239` | Not built: no trackers on listed items |
| Edge copy of public pages (rules) (1) | Y | mig `0076` (`public.server_jobs_due()`), `web/src/lib/edge/*`, `wrangler.jsonc` | Spec D1: Node standalone in Docker only; Cloudflare Worker feature |
| Worker size guard (1) | Y | `web/scripts/worker-size.mjs`, `.github/workflows/ci.yml` | Spec D1: Node standalone in Docker only; Cloudflare Worker feature |
| Kept assets across deploys (1) | Y | `scripts/deploy/keep-assets.mjs`, `l/chunk-guard.ts`, `tests/e2e/calendar-widths.spec.ts` | Spec D1: Node standalone in Docker only; Cloudflare Worker feature |

## SEO pages (programmatic)

Owner request (2026-11-13): a very large number of search pages, built the way CarmaCars builds its place and vehicle pages. Full design in `SEO_PAGES.md` (this folder) and `docs/handoff/SEO_STRATEGY.md` in the Almash repo. Addressable URLs: 5,658,623,000 (5.66 billion); launch sitemap: 20,260 URLs; the indexed set grows only through the quality gate. This section places the work in releases; it adds to the release sections above and wins where they disagree (for example a row above marked "not needed": the writing kit quality gates and the programmatic page counts are needed).

| Release | SEO pages work (families by ID from SEO_PAGES.md) |
|---|---|
| R1 | AJ2 category x place for Ontario (the plan's "pages per category and per city"), inventory gate, place set, sitemaps, IndexNow, cache, Search Console |
| R2 | AJ1 item x place (gated) |
| R4 | AJ3, AJ4, AJ6 earn pages, Arabic versions (the plan's "programmatic pages") |
| R5 | AJ5, AJ7, AJ8, neighbourhood level, other provinces by stage rule |

Rows this brings into the first family's release (inventory section 13, if not already placed there): Search terms x places (programmatic), Places gazetteer pipeline (from `@almash/kit/places`), Region and scope switches, Place pages mechanics, Writing kit and Writing kit quality gates, Longer pages from real data, Sitemaps at scale, IndexNow + crawl speed, IndexNow and sitemap limits, Search Console API, Search growth loop settings, Index coverage tracking, Service synonyms: 'Also searched as', Programmatic page counts and sitemap limits, Search scope Full/Core and the crawler CPU guard, Edge page cache + last-good copy (as the Node + Cloudflare translation in SEO_PAGES.md section 2).

Acceptance added to that release: every item of SEO_PAGES.md section 5, starting with: `/rent/camping/<a GTA municipality>` with 3 or more live camping listings in range answers 200 with the listing count, cheapest and median daily price, distances and next free dates, at least 8 page-specific facts, Breadcrumb + ItemList + FAQPage JSON-LD.


## Owner requirements queue (Nov 28)

This repo has no docs/owner/requirements.md; its backlog is this build plan, so the entry sits here. Queue it into the next release.

### Port the CarmaCars Nov 28 hotfixes
- Status: ported Nov 28 except the design kit guard (waits for CarmaCars to merge it); struck items carry their reason
- Proof: see the checklist lines below
- Test: src/lib/sitemap-guard.test.ts, src/app/portal-css.test.ts, scripts/scripts.test.mjs, db/tests/02_security.sql
- Asked: Nov 28 14:01
- Owner: "Apply every single one of these changes to the Almash builds as well, and make sure you haven't left any changes hanging."
- Source: carmacars/carmacars, commits on origin/r50-hotfix2 since 2026-11-28T00:00 Toronto and branch origin/hotfix-design (REQ-139 to REQ-164 in its docs/owner/requirements.md). The CarmaCars repo is read-only here. Owner, Nov 28 18:52: "For the Almash builds, just copy the relevant code. Don't build from scratch." So copy each item's CarmaCars code (and its tests) and adapt only what must differ here: names, branding, the business's words and data. No CarmaCars name or car wording stays in anything a user sees.
- Checklist (each: CarmaCars commit, what, why):
  - [~] 411ae7e7 settings cache: STRUCK. app.setting() reads the table directly (db/migrations/0007_settings_catalogue.sql:14), no cached settings row and no program_settings columns, so the cache clear and its migration check have no counterpart (re-checked on the rebuilt app Nov 28).
  - [x] 411ae7e7 mask SQL values in logs. Proof: scripts/mask-sql-errors.sed, scripts/migrate.sh:8 (psql errors pass through it). Test: scripts/scripts.test.mjs 'sql errors in deploy and CI logs' (passes on the rebuilt app).
  - [~] ddfd7354 raise_task: STRUCK. No app.raise_task or one-open-task-per-key index in db/migrations (grep, rebuilt app); the only open-row indexes are rent_offer_one_open and claim_one_open, so there is no To do race.
  - [~] ddfd7354 live refresh on an error panel: STRUCK. The error panel (src/app/error.tsx:6, src/lib/client-error/recover.ts) reloads at most once a minute per tab, and Live refreshes every interval only while the tab is visible and nobody types (src/features/staff/Live.tsx:10-12), so nothing hammers a failing page.
  - [~] ddfd7354 deploy SES line: STRUCK. Deploy is the Almash server's forced command (.github/workflows/ci.yml:56), whose script lives in the platform repo; no deploy line here names Cloudflare or Resend as the sender. Goes to the platform repo list.
  - [x] ee7f4cfc sitemap fails with a reason. Proof: src/lib/sitemap-guard.ts, src/app/sitemap.xml/route.ts:4,13 (guarded: 503, Retry-After, x-ajar-reason, logged). Test: src/lib/sitemap-guard.test.ts. One sitemap route here, so no hub queries to trim.
  - [x] b7ac4b3f phone menu and tiles. Tiles done: src/app/ajar.css:133 (Today tiles 3 a row on a phone, lone last tile full width). Account part STRUCK: Sign out is a visible button in the staff bar (src/features/staff/ui.tsx:25) and a visible button on /account (src/app/(site)/account/(skeleton)/page.tsx:29), no hidden account panel. Test: src/app/portal-css.test.ts.
  - [~] 14892176 top bar direct buttons: STRUCK. The staff top bar (src/features/staff/ui.tsx:25) has no Alerts or Account icons hiding pages; every portal page is a link in the side menu (src/features/staff/PortalMenu.tsx, ui.tsx:28).
  - [ ] 2ed6b22f design kit guard: OPEN, waiting. Still only on CarmaCars origin/hotfix-design (git branch -r --contains, Nov 28), not on r50-hotfix2; port it when it merges.
  - [x] 7d669f9e and 088cdae2 usage notices and Cloudflare wording: no usage banners, alerts or digests here to change. Wording check on the rebuilt app: no Worker, Cloudflare Email or Resend-limit text in src, emails, scripts, infra or .github (only service-worker code, src/features/site/InstallApp.tsx:12, and the hosting note src/content/deck-updates.json:62, 'no Cloudflare Workers'). Test: GAP (YAGNI).
  - [x] 34c6e64d pg_temp last. Proof: db/tests/02_security.sql:21 asserts every SECURITY DEFINER function in public and app ends its search_path with pg_temp and names failures. Test: that assertion (needs a database; not run in this session, no Postgres server here).
  - [~] 86471cf3 academy quiz: STRUCK. The rebuilt academy (src/app/staff/academy/[slug]/page.tsx, src/features/learn) has no per-question no-AI note and no 'tries left' text (grep).
  - [x] 40f1160f process: hotfixes, no new release number. Proof: CLAUDE.md:33 (rule 11). Test: not testable, a written rule.
- Not applicable here: insurer rentals, referral credits, partner e-sign, car/field-shift items (REQ-158 Admin without field work), WhatsApp group names, ads facts, CarmaCars-only branding. Items 'cache', 'pg' and 'race' apply only where this repo has the matching function or setting; if not, strike them with the reason.
- Done when: every box above is ticked with a Proof (file and line) and a Test, or struck out with a one-line reason, the change is on the default branch, and CarmaCars items that were still pending (kit guard, usage notices) are re-checked against CarmaCars once they ship.
