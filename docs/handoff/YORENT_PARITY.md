# Yo!Rent feature parity for Ajar

Owner decision (2026-11-13): the owner paid for the Yo!Rent rental marketplace and wants Ajar to have every feature Yo!Rent advertises publicly. **Features only: never copy Yo!Rent's code, text, images or design.** Source: the public features page at yo-rent.com (read 2026-11-13); this list is written from it in our own words. Anything the page does not list (reviews, messaging) is added because a marketplace needs it.

How to use: each line is a checklist item. "Covered" names the CarmaCars inventory rows (`docs/spec/carmacars-inventory.md`, row name, section, and the Ajar release the row already sits in, from `BUILD_PLAN.md`) and the port rule of CLAUDE.md applies (open the files cited in the BUILD_PLAN row table). "New build" names a `YP-nn` item: its one-line spec is below and its testable acceptance criteria are in `BUILD_PLAN.md` under the release it lands in. A release is not done while a parity item assigned to it is unchecked.

Release rule: marketplace essentials land in R1 and R2 (vendor accounts, listings, calendar, deposits, e-sign, commission per category, payouts and withdrawal rules, basic reviews, messaging, search with map); trust tools in R3; the rest (subscriptions, master catalog, surge, RFQ, reports, instalments, then promoted listings, multi-currency, rent plus sell) in R4 and R5.

## Checklist


### Rental management

- [x] Booking calendar with availability and rental dates; prevents double bookings: Covered by Calendar (Admin/staff) (16) [R2]; Availability, public calendar and master calendar (16) [R2]; Double-booking clash check and feed failure (16) [R2]; Placeholders and conflicting dates (16) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Rental invoicing, automated and synced to accounting (Xero): Covered by Customer invoices (22) [R2]; Statement and invoice emails with PDFs (9) [R3] + New build YP-39 (R5). Note: invoices and PDFs exist. Built in R3 (0053, 2026-11-15); owner change the same day: Ajar keeps its own double-entry books instead of pushing to Xero (0058), with CSV and PDF exports for the accountant.
- [x] Document verification collected at checkout; only verified orders processed: Covered by ID/licence upload + read (19) [R3]; Licence and selfie requirements (16) [R2]; Unverified requests (16) [R3]. Built in R3 (0062, 2026-11-15): ID and selfie checked before payment, 90-day image removal, one-minute logged View.
- [x] Rental security: online security deposits and damage reimbursement: Covered by Deposit holds (17) [R2]; Deposit guard + review (17) [R3]; Damage and claims (20) [R3]; Extra charges after the rental (17) [R3]. Built in R3 (0041, 2026-11-15): claims from the deposit hold.
- [x] Rental add-ons (customisable, hourly to monthly pricing): Covered by Add-ons (16) [R3] + New build YP-08 (R2). Note: add-ons exist; hourly pricing needs YP-08. Built in R3 (0064, 2026-11-15): add-ons per rental, hour, day, week or month, inside the rental price.
- [x] Product inspection: custom pre- and post-rental condition checklists: Covered by Condition reports (20) [R3]; Handover (check-out/check-in) (20) [R3]; Condition report engine and photo list (20) [R3] + New build YP-20 (R3). YP-20 built in R3 (0041, 2026-11-15).
- [x] Rental buffer period (returned items held for maintenance, synced to inventory): Covered by Turnaround and cleaning blocks (16) [R2]; One turnaround between trips (16) [R2]. Built in R3 (0064, 2026-11-15): turnaround days after each return.
- [x] Late returns management (custom late periods, recovery of lost opportunity cost): Covered by Late return is a staff choice (16) [R2]; Late-return chase (20) [R3]; Late-return panel, re-shoot and daily checks (20) [R3]; Extra charges after the rental (17) [R3]. Built in R3 (0041, 2026-11-15).
- [x] Late cancellations management (recover processing costs): Covered by Cancellation tiers + non-refundable (16) [R2]; Cancellation refund tiers as settings (22) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Overdue returns tracking with real-time alerts: Covered by Returns and overdue (20) [R3]; Late-return chase (20) [R3]; In-app alerts bell (9) [R1]. Built in R3 (0041, 2026-11-15).
- [x] Rental agreement management with store-level terms and e-sign at checkout: Covered by In-house e-signature everywhere (18) [R2]; Agreement generation, versions, wording per booking (18) [R2]; Supplier agreement set (18) [R4] + New build YP-15 (R2). Built in R3 (0064, 2026-11-15): lister terms for all items on My store, signed with the agreement.

### User and vendor management

- [x] User management dashboard (profiles, transactions, removing fraudulent accounts): Covered by Whole person on the lead (12) [R2]; Person signals timeline (12) [R2]; Risk-style flags (existing) (12) [R3]; Role matrix (7) [R1]; Account deletion (5) [R2]. Built in R3 (0066, 2026-11-16): risk panel with flags and timeline, risk queue, one-step fraud removal.
- [x] Commission rate settings per product category: Covered by Booking split (22) [R2]; Rates and fees admin functions (22) [R5]; Owner fee privacy (5) [R2] + New build YP-06 (R2). Built in R3 (0066, 2026-11-16): defaults, minimums, tax rates, fee preview and change history on Fees.
- [x] Custom vendor registration page (configurable fields): Covered by Supplier application (21) [R1] + New build YP-01 (R1). Built in R1 and R2 (checked 2026-11-15).
- [x] Vendor subscriptions (subscription packages): New build YP-23, built in R3 (0037, 2026-11-15).
- [x] Admin can sign in to a vendor profile to help with onboarding: Covered by View-as (read-only) (5) [R2] + New build YP-16 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Minimum withdrawal interval for vendors: Covered by Payouts (22) [R2] + New build YP-07 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Minimum withdrawal balance for vendors: Covered by Payouts (22) [R2] + New build YP-07 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Vendor email verification: Covered by One confirmation email per sign-up (6) [R1] + New build YP-02 (R1). Built in R1 and R2 (checked 2026-11-15).
- [x] Admin approval of listings and vendor profiles (can be turned off): Covered by Listing pipeline (21) [R1]; Approvals (26) [R2] + New build YP-02 (R1). Built in R1 and R2 (checked 2026-11-15).
- [x] Maximum vendor registration attempts (anti-spam): Covered by Public sign-in code limits (5) [R1]; Turnstile on forms (5) [R1]; Rate limits (5) [R1]. Built in R1 and R2 (checked 2026-11-15).
- [x] GDPR / privacy data requests: Covered by Account deletion (5) [R2]; Consents ("saved as you type") (5) [R1]; Data retention purge (4) [R3] + New build YP-19 (R3). ID images now join the retention purge (0062, 90 days after review).
- [x] Sub-admin accounts with granular read/write permissions: Covered by Role matrix (7) [R1]; Approval and money-limit guards (5) [R2] + New build YP-18 (R3). YP-18 built in R3 (0039, 2026-11-15).

### Checkout and pricing

- [x] Holiday module: non-operating days at shop or product level, billing adjusted: Covered by Calendar blocking switch (16) [R2] + New build YP-09 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Dynamic prices per duration (hourly, daily, weekly, monthly), auto-calculated gaps: Covered by Pricing: rate cards + overrides (16) [R2]; Lead-time pricing (16) [R4] + New build YP-08 (R2). Built in R3 (0064, 2026-11-15): price per month and the month, week, day ladder.
- [x] Tiered pricing across durations: Covered by Pricing: rate cards + overrides (16) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Flexible payment: upfront or instalments for rentals over a month: Covered by Long rentals + monthly (16) [R4]; Balance overdue chase (17) [R2] + New build YP-31 (R4). Built in R3 (0045, 2026-11-15).
- [x] Distance-based delivery and shipping costs: Covered by Delivery priced by distance (16) [R4]; Delivery fee rules and airports (16) [R2] + New build YP-40 (R5). Note: delivery by distance exists; carrier shipping profiles are YP-40. Built in R3 (0054, 2026-11-15).
- [x] Rent plus sell: sale-only listings and clearance: New build YP-36 (R5). Built in R3 (0049, 2026-11-15).
- [x] Request for quote: negotiation and stored quotes for complex or bulk orders: Covered by One offer per request (16) [R2] + New build YP-25, built in R3 (0043, 2026-11-15).
- [x] Custom checkout steps (add, remove, reorder): New build YP-38 (R5). Built in R3 (0047, 2026-11-15).
- [x] Cash on delivery: Covered by Manual payments (cash, e-Transfer) (17) [R2] + New build YP-32 (R4). Built in R3 (0045, 2026-11-15): cash at pickup.
- [x] Tax management with custom tax categories per product: Covered by Tax rules (16) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Multi-cart checkout across vendors: New build YP-37 (R5). Built in R3 (0051, 2026-11-15): accepted rentals from any lister paid in one checkout.
- [x] Multi-currency: New build YP-35 (R5). Built in R3 (0047, 2026-11-15).
- [x] eWallet for returns, refunds, reimbursements and vendor payouts: Covered by Refunds and disputes (17) [R2]; Issue an approved refund (17) [R2]; Payouts (22) [R2] + New build YP-07 (R2), YP-33 (R4). Note: vendor side is YP-07, renter side is YP-33. Built in R3 (0045, 2026-11-15).
- [x] Price surge module for seasonal demand: Covered by Lead-time pricing (16) [R4]; Price limits for dynamic pricing (16) [R4] + New build YP-26, built in R3 (0043, 2026-11-15).
- [x] Many payment gateways, payment hold and deductions: Covered by Stripe payments (17) [R2]; Deposit holds (17) [R2]; Integration adapters with fakes (1) [R1]. Note: Stripe is the one gateway (Almash rule: one Stripe account per business); holds and deductions are covered; another gateway is an adapter with a fake if the owner asks. Built in R1 and R2 (checked 2026-11-15).

### Inventory and order management

- [x] SKU management with barcode / QR scanning: Covered by Camera + barcode in browser (27) [R5]; VIN by barcode or photo (21) [R1] + New build YP-21 (R3). YP-21 built in R3 (0041, 2026-11-15): codes, QR labels, browser camera scan.
- [x] Single-page product listing form: Covered by Add items (VIN first, VIN list, permit photo, Drive import) (21) [R1] + New build YP-03 (R1). Built in R1 and R2 (checked 2026-11-15).
- [x] Master catalog maintained by admin; vendors list from it; request a new product: New build YP-24, built in R3 (0043, 2026-11-15).
- [x] File attachments on listings (manuals, guides, size charts): New build YP-11 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Order history (orders, payments, fulfilment, returns, refunds): Covered by Bookings > Now (16) [R2]; Stripe payments (17) [R2]; Bookings search (8) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Inventory management: stock alerts, pending returns, inventory reports, offline order sync: Covered by Returns and overdue (20) [R3]; Calendar sync (iCal) (16) [R4] + New build YP-10 (R2), YP-30 (R4). Built in R3 (0067, 2026-11-16): iCal feed per listing and outside calendars read every hour.
- [x] Shipping profiles per product: New build YP-40 (R5). Built in R3 (0054, 2026-11-15).
- [x] Unavailability management: offline rentals synced with online inventory: Covered by Manual rentals + rentals in progress (16) [R2]; Calendar sync (iCal) (16) [R4]; Calendar blocking switch (16) [R2]. Built in R3 (0067, 2026-11-16): bookings elsewhere block the calendar through iCal.
- [x] Custom stock-level alerts: New build YP-10 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Sales order return window: New build YP-36 (R5). Built in R3 (0049, 2026-11-15).
- [x] Order and payment notifications: Covered by Notification catalogue (9) [R1]. Built in R1 and R2 (checked 2026-11-15).

### Search and filtering

- [x] Advanced search by category, price, location, dates and features: Covered by Catalogue listing + filters (14) [R1]; Quote and availability search (16) [R2] + New build YP-12 (R2), YP-13 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Admin-set category filters: New build YP-12 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Product comparison (up to 4): New build YP-27, built in R3 (0043, 2026-11-15).
- [x] Map view for sellers and products: Covered by Google Maps daily caps (3) [R3]; Address autofill (8) [R1] + New build YP-13 (R2). Built in R3 (0067, 2026-11-16): listers on the map, daily map count against the cap on Site health.
- [x] Grid and list views: Covered by Catalogue listing + filters (14) [R1] + New build YP-04 (R1). Built in R1 and R2 (checked 2026-11-15).
- [x] Location-based sorting: New build YP-13 (R2). Built in R1 and R2 (checked 2026-11-15).

### SEO and content

- [x] Homepage personalisation: New build YP-41 (R5). Built in R3 (0056, 2026-11-15).
- [x] Blog: Covered by Guides on the public site (14) [R4] + New build YP-17 (R2). Built in R3 (0067, 2026-11-16): each guide topic on its own page, blog RSS feed.
- [x] Curated collections: New build YP-28, built in R3 (0043, 2026-11-15).
- [x] Header and footer navigation management: New build YP-17 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] FAQ management: New build YP-17 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Custom content pages: Covered by Legal texts managed in DB (5) [R1] + New build YP-17 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Meta titles, descriptions and URLs: Covered by SEO foundation (13) [R1] + New build YP-17 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] Structured data (schema): Covered by SEO foundation (13) [R1]. Built in R1 and R2 (checked 2026-11-15).
- [x] Social links: Covered by Site facts (14) [R1]. Built in R1 and R2 (checked 2026-11-15).
- [x] One-click sitemap refresh: Covered by SEO admin page (13) [R1]; IndexNow + crawl speed (13) [R1]. Built in R1 and R2 (checked 2026-11-15).
- [x] Image alt tags: Covered by SEO audits (13) [R1] + New build YP-03 (R1). Built in R1 and R2 (checked 2026-11-15).
- [x] Page speed limits (third-party requests, CSS weight, image size): Covered by CI pipeline (2) [R1]. Note: the speed budgets in CLAUDE.md and the Lighthouse step in CI. Built in R1 and R2 (checked 2026-11-15).

### Marketing and promotions

- [x] Abandoned cart alerts: Covered by Recovery emails (abandoned steps) (16) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Discounts and promotions (duration, bulk, flat, percentage, reward points): Covered by Promo codes + expiry (15) [R3]; My discounts (15) [R3]; Rewards (loyalty) (15) [R4]; Promo codes (rules) (16) [R2]. Built in R3 (0069, 2026-11-16): codes with rules paid by Ajar and booked in the ledger, My discounts, reward points to wallet credit.
- [x] Homepage slider and banners: New build YP-28, built in R3 (0043, 2026-11-15).
- [x] Featured products (optional vendor charge): New build YP-29, built in R3 (0035, 2026-11-15).
- [x] Admin-set product recommendations: New build YP-28, built in R3 (0043, 2026-11-15).
- [x] Pay-per-click promoted listings (CPC, budgets, impression and click tracking): New build YP-34, built in R3 (0035, 2026-11-15).
- [x] Rental duration discounts and bulk order discounts: Covered by Pricing: rate cards + overrides (16) [R2]; Promo codes (rules) (16) [R2]. Built in R1 and R2 (checked 2026-11-15).
- [x] Custom email templates: Covered by Hand-built email templates (9) [R1]. Built in R1 and R2 (checked 2026-11-15).

### Performance and analytics

- [x] Product performance reports: New build YP-30 (R4). Built in R3 (0045, 2026-11-15).
- [x] Inventory reports: New build YP-30 (R4). Built in R3 (0045, 2026-11-15).
- [x] Vendor reports: Covered by Role KPIs + scorecards (25) [R4] + New build YP-30 (R4). Built in R3 (0045, 2026-11-15).
- [x] User reports: New build YP-30 (R4). Built in R3 (0045, 2026-11-15).
- [x] Sales reports: Covered by Company monthly statement (22) [R4] + New build YP-30 (R4). Built in R3 (0045, 2026-11-15).

### Marketplace essentials the page does not detail

- [x] Vendor accounts (one account, lister and renter): Covered by Supplier application (21) [R1] + New build YP-01 (R1), YP-05 (R2). Note: plan R1. Built in R1 and R2 (checked 2026-11-15).
- [x] Reviews and ratings: Covered by Reviews: requests (15) [R3]; Reviews (submission rules) (16) [R4] + New build YP-14 (R2). Note: basic reviews R2, two-way in R3. Two-way reviews built in R3 (0041, 2026-11-15).
- [x] Renter and lister messaging with contact masking: Already in the plan. Note: already a new item in BUILD_PLAN R2 ("renter and lister messaging with contact masking"). Built in R1 and R2 (checked 2026-11-15).
- [x] Mobile app / installable site: Covered by PWA manifest + install (14) [R3]; Native app links (6) [R4]. Built in R3 (0069, 2026-11-16): manifest, install button, service worker with an offline page.
- [x] B2B rental (company accounts): New build YP-42 (R5). Built in R3 (0060, 2026-11-15): company profile with tax number, team roles, shared list, one monthly invoice on net terms with a credit limit.
- [x] Single-vendor store: New build YP-05 (R2). Built in R1 and R2 (checked 2026-11-15).
- [x] White-label store for a rental business owner: free on `<handle>.ajar.rent`, own domain on a monthly plan (owner, 2026-11-15). Built in R3 (0036).
- [x] Industries (equipment, vehicles, party and event, adventure and sports): Already in the plan. Note: categories are data (OPEN_QUESTIONS 1): add equipment hire, vehicles and trailers, boats and watercraft, party and event, adventure and sports as settings rows with their attributes (YP-12); no code per industry. Built in R3 (0069, 2026-11-16): equipment hire, vehicles and trailers, boats and watercraft, adventure and sports, with filters.

## New builds (spec, release, acceptance in BUILD_PLAN.md)

| ID | New build | Release | One-line spec |
|---|---|---|---|
| YP-01 | Configurable vendor registration page | R1 | Admin chooses which fields "Become a lister" asks (business name, phone, tax number, categories, bio, ID) per lister type, as a settings list; answers stored on the lister profile. |
| YP-02 | Verification and approval switches | R1 | Settings: require a verified email before a listing can be saved as published; require Admin approval of new lister profiles; require Admin approval of new listings (each on or off, per category). Default: email verified required, profile approval on, listing approval off once the lister has 1 approved listing. |
| YP-03 | Single-page listing form | R1 | Quick add is one page with sections (basics, photos, price, availability, rules, pickup area), autosave as a draft, a missing-fields list beside Publish, and an alt-text field per photo that defaults to the title plus the photo order. |
| YP-04 | Grid and list views, sort options | R1 | The listing pages offer grid or list (remembered in the browser) and sort by newest, price low to high and high to low. |
| YP-05 | Vendor shop page | R2 | A public page per lister (`/shop/<name>`): logo, banner, bio, area, response time, listings, reviews and a map pin of the area; the lister edits it from their account. Single-vendor store mode is one lister with the site hidden behind it (off by default). |
| YP-06 | Commission per category | R2 | A commission table: percent per category with an optional per-lister override and a minimum; applied at payout on the rental subtotal; renter fee stays separate; the lister sees their own rate, the renter never sees it. |
| YP-07 | Payout rules and vendor balance | R2 | Settings: minimum withdrawal balance and minimum days between withdrawals. A lister balance ledger shows pending (before the return window), available, withdrawn; the lister requests a withdrawal (or automatic payout is on); Finance sees the queue. |
| YP-08 | Hourly rentals and time slots | R2 | A listing may rent by the hour: slot length and opening hours per weekday, hourly rate beside the daily rate, booking picks a start time and hours, the calendar shows slots; mixing hourly and daily on one listing is a setting. |
| YP-09 | Closed days (holiday module) | R2 | Lister or Admin marks non-operating days (a date, a range or a weekly day) for a shop or a listing; pickups and returns cannot fall on them and the rental charge skips them when the setting says so. |
| YP-10 | Units per listing and stock alerts | R2 | A listing may have a quantity of identical units; availability is the count of free units per date; a low-units alert notifies the lister at a threshold they set. |
| YP-11 | Listing attachments | R2 | A lister attaches PDFs or images (manual, guide, size chart) to a listing; shown as downloads on the listing page; size and type checked from the bytes. |
| YP-12 | Category attributes and filters | R2 | Admin defines attributes per category (text, number, choice, yes or no) with "use as filter"; they appear in the listing form and as filters in search. |
| YP-13 | Search with map and distance sorting | R2 | A search page with a map beside the list: pins for the area of each listing (never the exact address), the list follows the map bounds, sort by distance from a typed place or the browser location; Maps SKUs under the daily caps. |
| YP-14 | Reviews on completed rentals | R2 | After a rental closes, the renter can rate (1 to 5) and write about the listing and lister; the lister can reply once; reviews show on the listing and shop page with markup only for real reviews. Two-way publish-after-both rules arrive in R3. |
| YP-15 | Lister rental terms | R2 | A lister writes their own rental terms (text blocks from a template, e.g. cancellation notes, usage rules, damage rules); the renter signs the platform terms plus those on the one signing page. |
| YP-16 | Admin acts as a lister (audited) | R2 | Admin (not other staff) opens a lister's account in act-as mode to help with onboarding: a banner shows who is acting, every change is audited with the admin as actor, and money, payout and password settings are read-only in this mode. |
| YP-17 | Admin content pages, blog, FAQ and navigation | R2 | Admin edits custom pages, blog posts, FAQ entries and the header and footer links in the database (title, slug, body in simple blocks, meta title and description, publish date, social image); pages are in the sitemap and pass the SEO audit. |
| YP-18 | Granular staff permissions | R3 | Per-person overrides on top of the role matrix: for each admin area (listings, rentals, payments, users, content, settings) none, read or write; the database checks them, the menu hides what is not allowed. |
| YP-19 | Privacy requests (export and delete) | R3 | A person asks for a copy of their data or deletion; Admin queue with a 30-day timer; export is a signed-link ZIP of their records; deletion follows Account deletion and the retention rules and keeps legally required money records. |
| YP-20 | Inspection checklists per category | R3 | Admin or lister defines before-rental and after-rental checklists per category (items to tick, photos required or not); handover uses the listing's checklist; differences between before and after feed claims. |
| YP-21 | Item code and QR label | R3 | Each listing unit gets a code and a printable QR label that opens the handover for that unit when scanned in the browser camera. |
| YP-22 | Wishlist | R3 | Renters save listings; lists on their account; counts feed reports; price or availability change on a saved listing can notify them (opt-in). |
| YP-23 | Lister subscriptions | R4 | Packages (free, plus, pro) with a monthly price, a listing limit, a commission discount and featured slots; Stripe subscription billing; lapse downgrades gently (listings kept, extras paused). |
| YP-24 | Master catalog and new-item requests | R4 | Admin keeps master items (name, category, specs, stock photos, default price band); a lister creates a listing from a master item (specs and photos prefilled) or requests a new master item; Admin approves into the catalog. |
| YP-25 | Request for quote | R4 | A renter asks listers for a quote on a bulk or complex need (items, dates, quantity, delivery); listers reply with a price; the renter compares and accepts one, which becomes a normal rental; quotes are stored and expire. |
| YP-26 | Surge pricing rules | R4 | Seasonal rules per category or listing: date range (or weekday) and a percent uplift or discount; shown to the renter as the final price; a cap and floor apply (ported price limits). |
| YP-27 | Compare up to 4 listings | R4 | A compare tray holds up to 4 listings and shows price, deposit, specs and rating side by side; the 5th is refused. |
| YP-28 | Collections, homepage slider and recommendations | R4 | Admin curates collections (a titled list of listings with a page) and a homepage slider of collections or banners; Admin-set recommendations per listing ("also consider"). |
| YP-29 | Featured listings | R4 | Admin or a lister (when the setting allows a fee) marks a listing featured for a period; featured listings sort first in their category and carry a label; an optional charge is paid by the lister. |
| YP-30 | Marketplace reports | R4 | Admin reports with XLSX export: listing performance (top, non-performing, most refunded, most saved), inventory, lister performance (orders, rating, cancellations, refunds), user (new and returning, orders, wallet balance) and sales (totals, top sellers). |
| YP-31 | Instalments for long rentals | R4 | For rentals over a month, the renter pays upfront or in scheduled instalments (monthly) with the deposit held separately; a failed instalment starts the balance-overdue chase. |
| YP-32 | Pay at pickup | R4 | A listing may allow paying the rental in cash at pickup; the lister confirms receipt in the app; the platform fee is settled from the lister's next payouts; the deposit rule stays. |
| YP-33 | Renter wallet credit | R4 | A renter wallet holds credit from refunds (renter chooses card or wallet), promo gifts and reimbursements; credit is spent at checkout before the card; a ledger shows every movement. |
| YP-34 | Promoted listings (pay per click) | R5 | Listers fund a budget and set a cost per click; promoted listings appear in marked slots in search and category pages; impressions and clicks are counted server-side and bots are filtered; spend stops at the budget. |
| YP-35 | Multi-currency | R5 | Listings priced in the lister's currency from a list; renters see the price in their currency using a stored daily rate; charges happen in the listing currency; reports show the base currency. |
| YP-36 | Rent plus sell | R5 | A listing may be for sale (or both): sale price, quantity, clearance flag, buy checkout with a return window; stock reduces on sale; sale-only listings skip the calendar. |
| YP-37 | Multi-cart checkout across listers | R5 | A cart holds rentals from several listers and pays once; the payment is split to each lister at payout; each rental keeps its own terms, deposit and cancellation. |
| YP-38 | Custom checkout steps | R5 | Admin adds, removes and reorders optional checkout steps (extra info, add-ons, documents, notes) within the fixed required steps (sign and pay). |
| YP-39 | Accounting | R5 | Owner change 2026-11-15: an in-house double-entry ledger (0058) posts every money event; reports, GST/HST return, month close and CSV/PDF exports. No external push. |
| YP-40 | Shipping profiles | R5 | For items that can be shipped, a shipping profile per listing or category: flat fee, per-weight table or carrier rate, with a lead time; the renter picks pickup, delivery or shipping. |
| YP-41 | Homepage personalisation | R5 | Homepage rails by the visitor's recent views, saved listings and nearby listings, with a safe default for new visitors; no third-party trackers. |
| YP-42 | Business accounts | R5 | A renter account may be a company: company details, several users, invoices on net terms (setting) with a credit limit, and a statement. |

Counts: R1 4, R2 13, R3 5, R4 11, R5 9; total 42 new builds across 87 checklist lines.

Owner, 2026-11-15: every row is built now, whatever its release label; nothing waits for R4 or R5. Rows ticked above
were built in R3 parts 1 to 5; the rest are next, in the order of this file.

## Rules for this file

- Features only. Do not copy Yo!Rent's code, wording, images, layout or design; write Ajar's own text and design (CLAUDE.md, "The name" and the brand kit).
- If Yo!Rent adds a feature to its public page later, add a line here, map it, and queue it into the next release.
- When a release ships, tick its lines here in the same commit as `docs/KNOWLEDGE_BASE.md`.
