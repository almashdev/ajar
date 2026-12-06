# CarmaCars port log

Each time CarmaCars ships, the fixes that belong to the shared platform are ported here and this log says through which CarmaCars commit. Read it first the next time: port only what CarmaCars changed after the commit below.

**Ported through CarmaCars origin/r50-hotfix2 `d0b957ff` (2026-12-04, rounds 5 and 6, see below).** Earlier: **Ported through CarmaCars `carmacars/carmacars` origin/r50-int `f363f2ab` and origin/r51-booking `a3aa34c9` (2026-11-24): release 50 (hotfix 3650, 3700 to 3820) and release 51 booking (3900). Not yet: origin/r51-guide (`eb44daf1`, Guide me, 3950).** Before this: `ac859ff3` (hotfix 3420, 3430, release 49), then release 48 (`docs/changes/*r48*`, `docs/almash-port/progress.md`).

## 2026-12-04 port, rounds 5 and 6 (kit 0.2.0, self-healing, CarmaCars r50-hotfix2 to Dec 4)

**Round 5 copied the CleanGuys port of CarmaCars release 50 (`f4df37d3`, 4701, 4800, 4801, 5051, 5052, 5063); round 6 read CarmaCars origin/r50-hotfix2 to `d0b957ff` (Nov 28 evening to Dec 4), 2026-12-04.** The kit is re-vendored whole from the almash repo main (kit 0.2.0, `packages/kit/VENDORED_FROM`), replacing 0.1.7 and its local patches. `docs-master-spec` is merged (REQ-001 to REQ-023).

| Item | Here |
|---|---|
| Kit 0.2.0 re-vendored (REQ-003) | done: one copy of the almash repo main, no local patch left |
| Site errors, one To do per error (4701, 5052) | done: migration `0088_r5_self_heal.sql`, `src/instrumentation.ts` (server errors). Browser crashes: no browser error endpoint here (`error.tsx` recovers in place) |
| Self-healing: engine on the tick, Admin > Self-healing, heal agent (4800, 4801; REQ-010) | done: same migration, kit `tickWithHeal` in `src/server/jobs/tick.ts`, `/admin/self-healing` (door, audited); card jobs count as money |
| The Admin's quiet inbox, daily summary, Emails to you (5051, 5063) | done: same migration (`api_notify` keeps the code as the outbox template), `admin_digest` email in the Ajar theme, Admin > Settings |
| REQ-180 no email, text or push to test accounts | not needed: `notification_outbox_guard` is here since kit 0.1.2 (migration 0019) |
| REQ-181, REQ-182 owner names never public (build check) | done: kit 0.2.1 vendored (SEO audit fails a page or sitemap naming an owner), emails/check.mjs checks every template |
| REQ-178 one-tap new terms at sign-in | done before: Admin > Terms notices publishes a notice each member or staff member sees once as a one-button pop-up, logged with a count |
| REQ-166 one Not opened, one Passed to you per request | n/a: no unopened-alert escalation here |
| REQ-148, REQ-167 sitemaps from stored rows, live pages only, failing file named | done before in part: only live listings, places and pairs that pass the inventory gate (no empty landing pages), failing file named (`src/lib/sitemap-guard.ts`). Stored rows: not needed at this size (one parallel read set, cached 10 minutes) |
| REQ-151, REQ-152 design kit guard, one place per job in menus | kit lead (kit check first) |
| REQ-541 deploy fails when Admin alerts cannot send; resignation emails the Admin | kit lead (kit and deploy step) |
| REQ-542 Visitors and live map read failures kept in site errors | done by round 5: `/staff/visitors` does not catch its reads, so a failure reaches `onRequestError` and the site errors |
| REQ-165 refused Google sign-ins in site errors | n/a: no Google sign-in (members by emailed link, staff by the hub) |
| REQ-667, REQ-612, REQ-680 crawlers never get the Busy 503; off-market pages 410 | n/a: no Busy 503 gate (only the sitemap's own 503 on a failed read) |
| REQ-118 signed PDFs for every completed agreement | done before: the tick makes the signed copy of the rental terms and emails both sides (`signed_copies`) |
| REQ-186, REQ-671 drawn e-signatures with full name, place and ID check; signing can always finish | queued for its own pass: the rental terms are signed by typed name today (nothing to get stuck on a phone pad); a drawn pad, place and the ID name check against Ajar's ID checks is a new feature (CarmaCars `cf122abc`, `ab761556`, `f7ceb063`, `ba7d1b3f`, about 26 files) |
| REQ-154 narrated academy videos; REQ-707 late Quo delivery | kit lead |
| Checks | DB suite 1236 assertions, 0 failed; unit tests 114 pass; email check (157 templates), types, lint, text and copy checks and migration guard pass (Postgres 16, local) |

## 2026-11-25 port, round 4 (academy visuals and jokes, calendar invites, calls, townhall slides, check-ins, lister steps)

**Round 4 ported CarmaCars origin/r50-int `adb3c5c2` (4000 to 4002, 4201, 4510 to 4513, 4600, 4620, 5000, 5010, 5011) and the owner's joke rule of 2026-11-24, 2026-11-25.** The kit (vendored from the almash repo, kit 0.1.8, `packages/kit/VENDORED_FROM`) now has the academy visuals (`learn/visuals.tsx`, `learn/icons.ts`, the See it check, pictures of 150 KB or less), the joke rule in `learn/content.ts` (optional, written for its own question, never shared, under 90 characters), `steps/` (the step pipeline words) and `sql/checkins.sql.tmpl` and `sql/steps.sql.tmpl`.

| Item | Here |
|---|---|
| Academy: a See it visual in every section (4201) | done: every section (8) ends with a See it lesson: a simple SVG flow, Do and Do not pairs and an icon list, each with alt text, in Ajar colours through the portal tokens. No annotated screen yet: those need webp captures of the running build (150 KB or less, checked by `learn check`). |
| Academy jokes per question (owner rule 2026-11-24) | done: the shared pool is gone; 8 of 40 questions have a light wrong answer written for that question (none on money, refunds, trust and safety or privacy). |
| Monthly check-ins for long rentals (4000 to 4002) | done: migration `0086_checkins_lister_steps.sql` (kit `sql/checkins.sql.tmpl`): a rental of 28 days or more gets a check-in about every 30 days; the renter picks a time on the rental page; the lister looks the item over with them (in person or on a video call), adds two photos or more and answers the checklist; a No or damage gives Trust and safety a To do. Emails in the Ajar theme (renter reminder, follow-up and booked; lister booked and today). Photos are served only to both sides and staff. Staff `/staff/checkins` (Support, Trust and safety; Admin settings). Guides: member, staff. |
| Lister step pipeline (4510 to 4513) | done: the same migration (kit `sql/steps.sql.tmpl`): one pipeline per listing (lister profile, profile approved, listing details, photos, sent for review, live), the lister emailed on their turn, To dos for Trust and safety, Support called in on a stall. Board `/staff/onboarding` (call scripts, nudge once a day, Admin override), the lister's track on the listing page. Guides: member, staff. |
| Calendar invites by email (5000) | n/a here: the weekly staff meeting runs in the hub for all Almash staff and the hub emails each of this build's staff the invite (.ics, updates, cancels); interview invites come from hub Hiring. |
| In-site calls (5010, 5011) | n/a here: in the hub, behind the kit's provider seam, off until the shared Almash LiveKit is configured. |
| Townhall deck slides (4600, 4620) | n/a here: no townhall in this build; the hub's weekly meeting deck covers every business. |
| Admin connector read tools | n/a: no connector in this build. |
| Checks | DB suite on a fresh database: 1217 assertions, 0 failed (the pinned gateway, door and marker counts updated; the marker pin was already one behind after round 3); types regenerated; `tsc` and eslint on the changed files clean; emails check passed (156 templates); unit tests 110 passed; `learn check` passed; content migrations `0085` (academy) and `0087` (guides). |

## 2026-11-24 port, round 3 (Report a bug, Guide me)

| Item | Here |
|---|---|
| Report a bug (base feature, above pop-ups, left-edge tab) | done: `0082_bug_reports_guide_me.sql` (kit `sql/bug-report.sql.tmpl`, new reports in the hub inbox: `app.internal_approvals` kind `bug_report`, approve = triaged, decline = won't fix), the button in the staff header (`features/guide-me/Help.tsx`, copied above any open pop-up, left-edge tab under 48rem), `/api/bug-report` (pictures in kit storage, `bug-reports/<id>/`), `/staff/bug-reports` (Admins triage, staff see their own). |
| Guide me (engine, button, preference, runs, step files) | done: kit `sql/guide-me.sql.tmpl` in 0082, `/api/guide-me` (staff, or `?as=member`), the coach in the staff header and on the member's account page, six step files with their `data-guide` anchors (`Form` and `Do` take a `guide` name for their button), checked by `src/features/guide-me/flows.test.ts`; `docs/guide-me-coverage.md`. |
| Checks | DB suite on a fresh database: 1186 assertions, 0 failed; types regenerated. |

## 2026-11-25 port, round 3 (investor portal, academy, sweeps, photo renders)

**Round 3 ported CarmaCars origin/r50-investor-docs `609d10db` (4300, 4301), origin/main `424b8e28` (300 ms), `243ac107` (disabled hints) and `a810549a` (4200: academy jokes), 2026-11-25.** The kit (vendored, `packages/kit/VENDORED_FROM`) now has `investor/` with `sql/investor-portal.sql.tmpl` and its SQL test, the academy joke check in `learn/content.ts`, and `disabledHint` on the `ui/Act.tsx` button.

| Item | Here |
|---|---|
| Investor portal: Documents library and What's new for investors (4300, 4301) | done: migration `0081_investor_portal.sql` (kit `sql/investor-portal.sql.tmpl`), `/investor` (sign-in by a one-time emailed link, dashboard, **Documents**, **Updates**), Admin > **Investors** (documents and people), emails in Ajar branding (sign-in link, invitation, New document / New version once per version to every active investor), portal notices, PDFs (under 20 MB, read from their bytes) through 5-minute signed links, decks as https links, versions kept, hide and show. What's new for investors from `src/content/deck-updates.json` with the deny list (no sister business, vendor, cost or build talk). The ready documents (`investor-docs/EJAR/`) are not committed (the repo is public and there is no safe local seed path): an Admin uploads them in the Documents section after deploy. |
| Monthly check-in visits for long rentals (4000 to 4002) | pending: needs its own pass. The reference build (4000 to 4002: a 575-line migration, four emails, the renter, staff and field screens, guides) is for month-long car rentals; here it becomes a monthly check-in visit on a rental of 28 days or more (the lister or Trust and Safety books it, the renter picks a time, condition photos and a note, reminder and follow-up emails), designed per the definition of done. |
| Academy: one joke option per question (4200) | done: every quiz question has one funny wrong option (`joke`, its index; `learn check` refuses a question without one), content migration `0083_learn_content.sql`. |
| Academy: a visual (See it lesson) in every section (4201) | pending: needs screenshots of the live screens (a running build); the scenes already take an image. |
| Admin connector read tools (3870, 3871) | n/a: no Admin connector in this build. |
| Every disabled button has a hint (site-wide) | done: every disabled button in `src` says why (one moment while it works, or what to do first); the kit `Act` button takes `disabledHint`. Left to the helper doing them: the card pages, Report a bug and Guide me. The prize games keep their own state. |
| Every animation at or under 300 ms (site-wide) | done: every UI transition and animation at or under 300 ms, line draws included; ambient loops (spinners, skeleton shimmer, marquees) and the prize games keep their own timing. |
| EJAR photo pipeline (renders, gate, retries) | done: `0084_photo_renders.sql` (the kit template, queued on every listing photo upload, the media route serves a passed render and the real photo until then), the tick job `photo_renders` with the Gemini image model behind the daily cap (no key: nothing claimed or spent), the gate, three tries then flagged, Staff > Listings > **Photo renders** (Make again, Use the real photo). Owner step: `GEMINI_API_KEY` in the server env. |

## 2026-11-24 port, round 2 (the rest of release 50)

**Round 2 ported through CarmaCars origin/main `376600b3` (`424b8e28`: the production card provider is Helcim) and origin/r50-investor-docs `609d10db` (read, not ported yet), 2026-11-24.**

The kit (vendored, `packages/kit/VENDORED_FROM`) now has: Helcim as the only card processor (`cardProvider` never returns Stripe; production unset means helcim, off until its keys exist; no Stripe origin in the CSP or the payment permission), `queueManualPayouts` with `sql/manual-payout.sql.tmpl` (a payout due becomes an Admin To do; marking it done records it sent by hand), `bug-report/` with `sql/bug-report.sql.tmpl` (button, form, page capture, redacted logs, server checks, the Admin inbox, the hub inbox kind `bug_report`, the copy above every pop-up and the left-edge tab under 48rem), `guide-me/` with `sql/guide-me.sql.tmpl` (engine, coach, link, step file check, preference and run tracking for staff and every portal's people), and `photos/` with `sql/photo-render.sql.tmpl` (render chain, gate, three tries, timeouts counted, spend cap, flags; the real photo stays until a render passes).

| Item | Here |
|---|---|
| Helcim everywhere, nothing on Stripe | done: `features/pay/HelcimCard.tsx` replaces the Stripe card (rental, cart and purchase pages), no Stripe key in `integrations/payments`, no Stripe origin in `src/proxy.ts` or the app's allowed pages; with no Helcim keys cards are off and the e-Transfer steps show. The old `/api/webhooks/stripe` takes only the fake processor's test events. |
| Connect payouts become manual e-Transfer Admin To dos | done: listers' payouts are sent by e-Transfer from an Admin To do (`0080_manual_payouts.sql`, `server/jobs/tick.ts`, also while cards are off); My payouts says so and no longer offers a payout account. |
| Report a bug (base feature, above pop-ups, left-edge tab) | pending: the kit module and its SQL are vendored; the button in the staff and account frames, `/api/bug-report` (kit storage), the Admin inbox page and the bridge row in `app.internal_approvals` are the next pass. |
| Guide me (engine, button, preference, runs, step files) | pending: the kit engine is vendored; EJAR's step files (lister, renter, staff) and their `data-guide` anchors are the next pass (`docs/guide-me-coverage.md`). |
| Photo processing pipeline (renders, gate, retries, flags) | pending: the kit pipeline is vendored; next: a migration with `sql/photo-render.sql.tmpl`, queueing on `listing_photo` insert, `app.api_media_access` serving the passed render, the tick job with the image model behind the spend cap, and the flags on the staff photo page. |
| EJAR lister agreement | pending: needs the owner's text. |
| Monthly check-in visits (r50 4000) | pending: next pass, adapted where this build has the feature. |
| Academy: one joke answer per question, a visual in every section (4201) | pending: next pass, adapted where this build has the feature. |
| Admin connector read tools (comms, recordings, ID checks, invoices with HST, signed photo links, payer matching) | pending: next pass, adapted where this build has the feature. |
| Investor portal: Documents library and What's new for investors (r50-investor-docs 4300, 4301) | pending: the branch was pushed during this round; it needs its own pass (an investor portal where none exists). |
| Gallery counts renders toward the phone gate | pending: next pass, adapted where this build has the feature. |
| Every disabled button has a hint; animations at or under 300 ms (site-wide sweep) | pending: the site-wide sweep (every page) is the next pass; the screens changed here have their hints. |

## 2026-11-24 port (release 50, release 51 booking)

The kit (platform repo `almash-rebuild`, vendored here, patch note in `packages/kit/VENDORED_FROM`) carries the shared parts: `payments/provider.ts` (`cardProvider`, `cardSetupFromEnv`, `offPayments`, `CardsOffError`), `payments/helcim*.ts` (the Helcim adapter, API client, fake, confirm and webhook handlers, HelcimPay.js browser helper; unit tests in `helcim.test.ts`), `payments/etransfer.ts` (the e-Transfer steps), `sql/helcim.sql.tmpl` (the Helcim store, SQL test `08_helcim.sql`), Helcim in `security/csp.ts`, `runPayouts` leaving payouts queued when the processor has no Connect, `ui/BugOverPopup.tsx` with `ui/bug-overlay.ts`, and the approval kinds `reimbursement` (money, decided in the portal) and `booking_request` in `internal/bridge.ts`. The hub's Admin inbox and its morning and end-of-day digests take any approval kind a business sends (`hub.approval.kind`, digests group by kind), and the inbox labels the two new ones.

| Item | Here |
|---|---|
| Card processor seam (Helcim, Stripe, off, fake; e-Transfer when off) | done: `integrations/payments` on `cardSetupFromEnv` with Helcim wired (migration `0079_r50_port.sql`: the Helcim store, `etransfer_email`), confirm and webhook routes, the card window, the e-Transfer steps on rental, cart and purchase pay pages (`features/pay/ETransferPay.tsx`), the Stripe webhook guard, CSP. Lister payouts stay on Stripe Connect and stay queued under Helcim or with cards off. |
| Field and staff expenses: whose money paid | n/a: no staff expense uploads. |
| Photos: one studio look, processed renders on hero and home, no heavy decoding in a request | skipped: listing photos have no processing pipeline yet (the photo studio of R4 is not switched on: `photo_standard` is 0); showing only processed photos now would hide every listing photo. |
| Sign before transfer, owner documents prefilled | skipped: listers keep their items and sign Ajar's rental terms before every rental already; there is no lister agreement to sign first. It needs the lister agreement text from the owner. |
| Book instantly or Request to book | done: `RentForm` offers Book instantly or Request to book on instant listings; `rental_create` keeps the choice and why an instant ask went as a request (`rent_request.book_choice`, `book_choice_note`); staff see Asked to book instantly. Requests are answered by the lister, so nothing goes to the hub inbox. |
| Report a bug clickable above every pop-up | skipped: this build has no Report a bug button yet (the reference bug report, release 37, was not ported here); the kit component is ready to mount beside it when it is. |
| Guide me (r51-guide) | skipped: r51-guide was not ported in this pass. It needs its own release: the coach engine and component go into the kit first, then each business writes step files for its own key workflows and puts the step anchors on its live screens. |

## 2026-11-24 port (hotfix 3420, 3430, R49)

- CSP and Stripe domains: Stripe.js frames on `*.js.stripe.com`, Link on `link.com`, and the Permissions-Policy payment grant, in the vendored kit `security/csp.ts` (the `/pay/` pages use it with `stripe: true`). A kit patch note is in `packages/kit/VENDORED_FROM`; the same change goes upstream in the platform repo.
- Squish and wrap: No change: its tile grids are `auto-fit` and already stack on a 320px phone.
- Portal gates before streaming (a `loading.tsx` must not turn a redirect or a 404 into a 200): checked, already in place from the November HTTP status rule (portal layouts gate sign-in above the boundary; no `loading.tsx` above a public page that can 404 or redirect). The investor gate (R49) has no counterpart here.
- Security definer `search_path` ending in `pg_temp`: migration `db/migrations/0077_definer_search_path.sql` and its DB test (`docs/changes/0077_definer_search_path.md`).
- Types: `src/lib/db/types.ts` regenerated from the migrated schema after the new migration (the schema marker is in it); regenerate it with every migration.
- Date fields are native inputs, so the portalled-date-picker and typed-day fixes do not apply.
- Skipped, CarmaCars-only: offers and their hold and pay rules, deposits on cars, fleet and tolls, field jobs, gift cards (3600), the renter e-Transfer wording, RBC specifics, the Cloudflare Worker upload path (BR-3), the connector tools (`stripe_find_payments`, `etransfer_check`) and the CarmaCars notification map (`scripts/notification-map.json`).
- Not ported yet, needs its own release (per-business design: the roles that report and decide, the payable it settles, the screens, emails and notices, the guides): the **Renter sent an e-Transfer / Check e-Transfer** report flow (3610) and the **Finance dashboard with bank import and matching** (3480). The kit's `app.manual_payment_record` (finance and admin limits) and `payment_unlinked_resolve` (linking a processor payment that no reference knows) already exist in every build that has the kit payments template.

## 2026-12-06 crawler watch (CarmaCars REQ-785, kit 0.4.11)

Kit 0.4.11 re-vendored; migration 0096 (`docs/changes/0096_crawl_watch.md`): per-minute counts of what verified Googlebot and Bingbot met, incidents with fixes, and the Admin card. The count is the server heal agent's (Caddy log), not in-process as in CarmaCars, because Almash apps run Next's standalone server.
