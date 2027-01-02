# Owner requirements (Ajar): standing rules

Every item below is a standing rule from the owner for Ajar. It stays in force until the owner removes or changes it. Each item has an ID (REQ-###), a status (done, in progress, not started), the owner's own words (short quote, or recorded wording where the exact words were not kept), the date first asked, the rule, a Proof line, a Test line and a "Done when" line. Rules for every Almash business are also in almashdev/almash docs/owner/requirements.md. Created Dec 4, 2026 from the chat, memory and the queue doc.

How to use this file:
- Read it before any work in this repo.
- Add any new owner instruction here BEFORE work on it starts, with his words, the date and a Done when line. Update status, Proof and Test in the same commit as the work.
- Every helper brief quotes the relevant items verbatim. Commit messages name the REQ ids.
- "done" needs a Proof and a Test; `Test: GAP` records a missing test.

## 1. Ajar

### REQ-001 Port the CarmaCars Nov 28 hotfixes
- Status: done except the design kit guard (waits on the reference platform: it is not on its main branch yet)
- Proof: the checklist below, each item with its file and line (re-checked on the code Dec 20, platform REQ-033)
- Test: src/app/portal-css.test.ts ('Today tiles', 'live refresh waits while the error panel is shown'), src/lib/sitemap-guard.test.ts, scripts/scripts.test.mjs ('sql errors in deploy and CI logs'), db/tests/02_security.sql:21
- Asked: Nov 28 14:01
- Owner: "Apply every single one of these changes to the Almash builds as well, and make sure you haven't left any changes hanging."
- Rule: Each applicable reference platform Nov 28 hotfix is built here by copying its code, or struck with a one-line reason (platform REQ-033).
- Checklist (each: source commit, what, proof or reason):
  - [~] 411ae7e7 settings cache: STRUCK. app.setting() reads the settings table directly (db/migrations/0007_settings_catalogue.sql:14); no cached settings row and no program_settings columns to clear.
  - [x] 411ae7e7 mask SQL values in logs. Proof: scripts/mask-sql-errors.sed, scripts/migrate.sh:8 (deploy and CI migrations), scripts/test-db.sh:9 (the database suite, added Dec 20). Test: scripts/scripts.test.mjs:34 'sql errors in deploy and CI logs'.
  - [~] ddfd7354 raise_task race: STRUCK. No shared raise function here; tick jobs run one after another (kit src/platform/tick.ts:18) and the server timer never starts a tick while one runs, so two jobs never raise the same To do at once. Crash To dos carry no subject (db/migrations/0088_r5_self_heal.sql:94), so parallel crash reports never meet todo_subject_open (db/migrations/0008_accounts.sql:7).
  - [x] ddfd7354 live refresh on an error panel. Proof: src/features/staff/Live.tsx:13 (no refresh while [data-testid="error-panel"] is shown), src/lib/client-error/Recover.tsx:22 (the panel carries it; src/app/error.tsx:7 uses it). Test: src/app/portal-css.test.ts:12.
  - [~] ddfd7354 deploy SES line: STRUCK here. Deploy is the platform's forced command (.github/workflows/ci.yml:61); the SES line is in the platform repo (infra/lib/deploy.sh:181).
  - [x] ee7f4cfc sitemap fails with a reason. Proof: src/lib/sitemap-guard.ts:13 (503, Retry-After, x-ajar-reason, logged), src/app/sitemap.xml/route.ts:11, src/app/sitemap-files/[kind]/[file]/route.ts:9. Test: src/lib/sitemap-guard.test.ts:12.
  - [x] b7ac4b3f phone tiles 3 a row. Proof: the kit's today head (three tiles a row on a phone) and src/app/ajar.css (four go two by two, no lone tile). Test: src/app/portal-css.test.ts:5. Account menu part STRUCK: Sign out is a visible button in the staff bar (src/features/staff/ui.tsx:26).
  - [~] 14892176 top bar direct buttons: STRUCK. The staff top bar (src/features/staff/ui.tsx:26) has no Alerts or Account icons hiding pages; every page is a link in the side menu (src/features/staff/ui.tsx:29).
  - [ ] 2ed6b22f design kit guard: OPEN, waiting. Only on the reference platform's hotfix-design branch, not on its main branch (Dec 20: the commit is not in the main history); port when it merges.
  - [x] 7d669f9e and 088cdae2 usage notices and Cloudflare wording: no usage banners or digests name a provider here. Wording check: no Worker, Cloudflare Email or Resend-limit text in src, emails, scripts, infra or .github (only service-worker code and src/content/deck-updates.json:76 'no Cloudflare Workers'). Test: GAP (a grep, no code).
  - [x] 34c6e64d pg_temp last. Proof: db/tests/02_security.sql:21 and db/tests/99_definer_search_path.sql:4 (every definer function in app and public, failures named). Test: those assertions in the database suite.
  - [~] 86471cf3 academy quiz: STRUCK. src/app/staff/academy and src/features/learn have no per-question no-AI note and no 'tries left' text (grep).
  - [x] 40f1160f process: hotfixes, no new release number. Proof: CLAUDE.md:33 (rule 11). Test: not testable, a written rule.
- Not applicable here: insurer rentals, referral credits, partner e-sign, car or field-shift items, WhatsApp group names, ads facts, reference-only branding.
- Done when: the Nov 28 checklist has every item built with a Proof and Test, or struck; the design kit guard is ported once it reaches the reference platform's main branch.

### REQ-002 One infrastructure like CarmaCars; OpenClaw removed
- Status: in progress
- Proof: docs/hosting
- Test: GAP
- Asked: Nov 28 19:33, 19:39
- Owner: "I won't be using vercel. I'm switching to the same infra as carmacars. Cloudflare and ovh and amazon ses and resend and quo and whatever else I'm forgetting. No supabase or vercel" / "Openclaw is no longer being used."
- Rule: This app runs on the Almash OVH server behind Cloudflare, with SES for email and Resend for marketing only; no Vercel, no Supabase cloud, nothing for OpenClaw.
- Asked (added, recorded Dec 4 from the chat audit): Nov 12 to Nov 14
- Owner (Dec 4 audit): "Don’t use vercel anymore. Switch to the same set up as carmacars." / "Idk vercel, we’re using the same infrastructure as carmacars remember" / "Ur gonna need to do that as well as do all the switches from vercel to cloudflare" / "I was sharing one backend for all of my websites previously ... I own all those businesses with no other business partners, so they can kind of have some commingling."
- Added Rule (Dec 4 audit): Infrastructure: OVH server, Cloudflare DNS, SES, Quo; no Vercel. All brands deploy to the Almash OVH server (one server, a database per business), with DNS on Cloudflare, email on Amazon SES and phones on Quo. No Vercel projects or deploys; every domain's DNS moves from Vercel to Cloudflare, done by Claude in the Almash Chrome.
- Done when: the app answers from the Almash server through Cloudflare and no Vercel, Supabase cloud or OpenClaw config remains.
- Added Done when (Dec 4 audit): no repo has a Vercel deploy hook; every domain's records point at the OVH server in Cloudflare.

### REQ-003 Every CarmaCars upgrade and fix is ported here by copying the code
- Status: in progress
- Proof: docs/almash-port (ledger); the Nov 28 port is the item above; rounds 5 and 6 (CarmaCars r50-hotfix2 to d0b957ff, Dec 4) in docs/almash-port/carmacars-port-log.md
- Test: GAP
- Asked: Nov 20 10:52, Nov 26, Nov 28 18:52
- Owner: "all of this gets done across ALL businesses" / "For the Almash builds, just copy the relevant code. Don't build from scratch."
- Rule: Every CarmaCars upgrade and fix (releases and hotfixes) is ported to Ajar by copying the CarmaCars code and its tests, changing only names, branding, words and data. Only the parts that fit Ajar (see the brand port map, platform repo almashdev/almash REQ-002). No CarmaCars name, data or car wording reaches a user here. The porting work is done, not only written up.
- Asked (added, recorded Dec 4 from the chat audit): Nov 12 and Nov 13
- Owner (Dec 4 audit): "I want you to use what you built with Karma Cars to make everything better and to implement all the cool features that we've done with Karma Cars that are relevant to each business, and not just copy Karma Cars" / "Signals, leads. Just the building and layout of different pages. Usability. Speed. Security. The structure with the server and stuff. And way more." / "Yes, using the code from carmacars is 100% okay." / "It should include all of the processes from start to finish that we have implemented with karmacars.ca, such as the emails, SEO, Search Console, server, sign-ins, notifications, reviews, portals ... the self-healing stuff, the lead stuff, the games. The phone number stuff for salespeople. The integration with the phone software."
- Added Rule (Dec 4 audit): Port CarmaCars features into every build, adapted, by copying code. Each build gets every relevant CarmaCars feature, copied from the CarmaCars code and adapted to the business (not a car rental clone). "Games" means public prize games for leads, not staff games. Keep a feature catalog per business.
- Done when: the latest CarmaCars release and every hotfix since have a ledger line in docs/almash-port, each built here with its tests or struck with a one-line reason.
- Added Done when (Dec 4 audit): each repo has a catalog with each CarmaCars feature marked ported or not relevant, and the ported ones pass tests.

### REQ-004 SEO pages built from the CarmaCars SEO spec as the template
- Status: not started
- Proof: docs/handoff/SEO_PAGES.md (plan before Nov 30; to be redone against the template)
- Test: GAP
- Asked: Nov 30 (after the usage reset); earlier: "billions" of pages for every Almash site
- Owner: (recorded wording, Nov 30) give every Almash business its own SEO page multipliers and per-page information, as thorough as the CarmaCars spec, using it as the base template; figure out the relevant multipliers and info for each business
- Rule: Ajar gets programmatic SEO pages with its own multipliers (item category and item x place (GTA first) x rental length, plus how-to and rent-vs-buy pages) and per-page data sections as deep as the CarmaCars vehicle page spec: every service and synonym, every place in the enabled regions, real cited data only, charts and icons, a human-written paragraph on why each section matters, every offering of the business on every page, the design kit look. Bloat pages outside the market are not built. The exact number of pages to submit is reported before submission. SEO, AEO and GEO (FAQ blocks, llms.txt, schema) on every page.
- Asked (added, recorded Dec 4 from the chat audit): Nov 13, Nov 15 and Nov 30
- Owner (Dec 4 audit): "Make sure the SEO is really good across all of the Almash websites, even the almash one itself." / "Make a fuck ton of seo pages for each Almash page, like billions" / "make sure every single seo page and every notification is setup for all of the other pages" / "make sure every single Almash build has a relevant multiplier for the SEO pages for all sorts of different features and information built in for each build. ... Use what I gave you as a base template and add in as many multipliers just the same way that I did but for each other business."
- Added Rule (Dec 4 audit): SEO: very thorough pages and multipliers per business. Each business gets the CarmaCars SEO system (multipliers, page sections as thorough as the CarmaCars vehicle page spec, sitemaps, Search Console) and the full notification set.
- Done when: docs/handoff/SEO_PAGES.md lists the multipliers and sections mapped to the CarmaCars template, the pages are live and indexable with real data, the sitemaps are submitted in Search Console, and the exact page count was reported to the owner.
- Added Done when (Dec 4 audit): each repo lists its multipliers and page sections, pages exist, and a notification registry exists.

### REQ-005 An app launched on the App Store and Google Play, ranking high
- Status: not started
- Proof: apps/ (store shell, if present); docs/apps
- Test: GAP
- Asked: Nov 13, Nov 28 21:33, Dec 4
- Owner: "Don't forget that we want to launch apps for everything." (Nov 28) / "make sure we rank high on the app store when we launch." / "Yeah, you're supposed to launch that ... And you're supposed to be launching it for each Almash business." (Dec 4)
- Rule: Ajar ships a real iOS and Android app (copied from the CarmaCars store app, not written from scratch, not a bare web wrapper), published under Almash Corp as seller (owner Nov 29: "for Almash builds it's Almash"), with a full store listing (keywords, screenshots, review plan) built to rank high at launch. Push, deep links, camera and account deletion included.
- Asked (added, recorded Dec 4 from the chat audit): Nov 13
- Owner (Dec 4 audit): "Also all are going to be apps"
- Added Rule (Dec 4 audit): Every build is also an app. Each business ships an app as well as a website.
- Done when: the Ajar app is live on the App Store and Google Play with a full listing and opens every portal of the business.
- Added Done when (Dec 4 audit): each repo has an app build.

### REQ-006 Live, with every part of the setup working
- Status: in progress
- Proof: docs/handoff/GO_LIVE.md, docs/handoff/OWNER_STEPS.md
- Test: GAP
- Asked: Nov 24, Nov 28 19:39, Nov 30, Dec 1
- Owner: "Get everything live and get me to the final clicks for everything" (Nov 28) / "Work as fast as possible ... all Almash builds live and functional" (Nov 24)
- Rule: Ajar is live with the full Almash setup checklist (queue doc section 8): domain on Cloudflare (WAF, caching, crawler settings); the Almash server with CI, deploy and backups; subdomains; own database from migrations in GitHub; the server's own AI for chat and auto-replies (Gemini only for image generation); Google Workspace mailbox and aliases; Amazon SES with DKIM, SPF and DMARC (Resend for marketing only); the shared Almash Quo line through the hub; the payment provider; Google Search Console and Bing; analytics with bot filtering and the visitor map. Every owner step is taken to his last click in the Almash Chrome profile.
- Asked (added, recorded Dec 4 from the chat audit): Nov 30
- Owner (Dec 4 audit): "There's a lot you have to do for the Almash builds once they go live ... like Google Search Console setup and doing the QUO setup and the Amazon SES. And Cloudflare and the server. And the Google Workspace emails. And the aliases. And if Supabase is needed, then that too. And Gemini, if that's necessary. And putting an AI into the server for Almash. And the subdomain stuff. And the payment processor."
- Added Rule (Dec 4 audit): Setup checklist when each build goes live. Each build has a go-live checklist covering every item named, done by Claude up to the owner's final clicks.
- Asked (added, recorded Dec 4 from the chat audit): Dec 1
- Owner (Dec 4 audit): "bring every single Almash build live. and every component of them too. All integrations, all connections, and full tests."
- Added Rule (Dec 4 audit): Bring every Almash build live, fully tested. After the CarmaCars work (owner, Nov 29: "do carmacars for now and then we'll do almash builds later once theyre live"), every build goes live with all integrations and full tests.
- Done when: the site answers from the Almash server through Cloudflare, every checklist item is checked live, full tests pass, and the laptop list shows only the final clicks.
- Added Done when (Dec 4 audit): each repo's checklist is complete with proof per item.
- Added Done when (Dec 4 audit): each site is live and its full test suite passes.

### REQ-007 Own branding everywhere; the owner's name never public
- Status: done in code
- Proof: email theme in emails/ (if present); public repo hygiene in CLAUDE.md
- Test: tests/lint/owner-rules.test.mjs (source), tests/e2e/run.mjs (the SEO audit over the running pages), emails/check.mjs (every email)
- Asked: Nov 20, Nov 29 04:11
- Owner: "It shouldn't be anywhere public at all. That's unacceptable." (owner name, Nov 29) / every email for a business is written in that business's own branding
- Rule: Every page and every email (transactional, marketing, staff, partner, hiring) is in Ajar's own branding, logo shown cleanly on every device (BIMI, Apple Branded Mail). The owner's name appears on no public page, structured data, sitemap, PDF or public repo.
- Done when: a check fails the build when the owner's name reaches a public page, and every email template renders in this brand's theme only.

### REQ-008 Shared staff tools from CarmaCars: central inbox, hottest leads first, PDF signing, tips, call helper
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 15, Nov 24, Nov 30, Dec 1
- Owner: "Same inbox in every Almash build." (Dec 1) / leads hottest first, "Same for every Almash build." (Nov 30) / PDF filler and signing, "Same tool in every Almash build." (Nov 30) / tips "on CarmaCars and across all Almash builds" (Nov 15)
- Rule: Ajar gets, copied from CarmaCars: one central inbox per staff portal for every channel (DMs, comments, email, texts, live chat, calls, voicemail), filtered by role; leads sorted by a heat score with the reason shown; the PDF filler that finds fields and collects e-signatures with a certificate; tips; the call helper pop-up with scripts, notes and signals; lead-capture prize games; townhall and interviews inside the site.
- Done when: each tool works in this build for a test person in every staff role it applies to.

### REQ-009 Growth: Growth operator role, backlinks, ChatGPT profile, social content calendar, holiday promos
- Status: in progress: holiday codes planned ahead are built (0136); the backlink tracker and the Growth role are in the hub; social accounts and the ChatGPT profile wait for the owner
- Proof: src/lib/holidays-ahead.ts, /staff/promos
- Test: db/tests/99_z136_risk_referrals.sql, src/lib/holidays-ahead.test.ts
- Asked: Nov 18, Nov 20, Nov 29, Nov 30, Dec 2
- Owner: "This will have to get done across all businesses." (backlinks, Nov 30) / Growth operator: "Roll it out to every Almash business" (Nov 30) / "an auto-generated CONTENT CALENDAR per business, approved by staff before anything goes live" (Nov 20)
- Rule: Ajar gets a Growth operator portal (marketing, ads, SEO, backlinks, promos, campaigns, reviews), a repeatable backlink and listings tracker, a claimed ChatGPT business profile checked weekly, a monthly social content calendar per channel that staff approve before anything posts, and promos scheduled ahead of every holiday and event.
- Asked (added, recorded Dec 4 from the chat audit): Nov 16, Nov 17 and Nov 19
- Owner (Dec 4 audit): "Are all of the businesses, including Karma Cars, generating social media content automatically?" / "Connect all brands to Instagram and TikTok and WhatsApp and Facebook directly" / "Every page is auto generating social content in video, photo, and carousel formats with captions and auto replies and music and everything right?"
- Added Rule (Dec 4 audit): Social content and direct social connections for every brand. Each brand connects to its Instagram, TikTok, WhatsApp and Facebook and auto-generates video, photo and carousel posts with captions, music and auto replies (follow the CarmaCars REQ-615 strategy rules).
- Asked (added, recorded Dec 4 from the chat audit): Dec 2
- Owner (Dec 4 audit): "Make sure that ChatGPT business profile is checked on a regular basis for each business and set up for each business."
- Added Rule (Dec 4 audit): ChatGPT business profile per business, checked regularly. Each business has a ChatGPT business profile that is set up and checked on a regular basis.
- Done when: the role, the tracker, the profile and the calendar exist and are in use.
- Added Done when (Dec 4 audit): each brand has the four connections live and a scheduled job proving posts in three formats.
- Added Done when (Dec 4 audit): each business has a profile and a weekly check log.

### REQ-010 Investor portal and self-healing site
- Status: in progress
- Proof: investor portal: round 3 (Nov 25, kit investor/); self-healing: migration 0088_r5_self_heal.sql, /admin/self-healing, kit tickWithHeal in src/server/jobs/tick.ts (Dec 4)
- Test: db/tests/99_r5_self_heal.sql (a failed tick job is queued to run again by the fix library), db/tests/99_investor_portal.sql
- Asked: Nov 24, Nov 25
- Owner: every business's investor portal holds its business plan, financial forecast, investor pitch deck, feature decks and a what's new feed (Nov 24) / the site heals itself from a database of fixes, not Claude on a schedule (Nov 25)
- Rule: Ajar has an investor portal with its plan, forecast, deck, feature decks and updates feed, and the CarmaCars self-heal (fix database matched to site health, errors and Search Console) is ported.
- Done when: the investor portal shows each document and the self-heal applies a known fix in a test.

### REQ-011 The shared Almash phone line
- Status: in progress
- Proof: the hub owns Quo (almashdev/almash)
- Test: GAP
- Asked: Nov 20, Oct 21
- Owner: all Almash businesses except TokenRocket share one line; the greeting is just the staff member's name; no call recording notice
- Rule: Calls and texts go through the one shared Almash Quo line owned by the hub. Callers are routed by which business's customer database they are in; staff greet with their own name only; no recording notice; this app never holds a Quo key and sends texts through the hub.
- Asked (added, recorded Dec 4 from the chat audit): Nov 13 and Nov 15
- Owner (Dec 4 audit): "all of my other businesses share one phone number though." / "It's a smart idea to route customers by which database they exist in." / "I don't want a separate personal number for each rep. I never wanted that." / "Don't put this call may be recorded on those calls, because those calls will be through quo" / "[the Quo number] is the correct phone number for quo and for all Almash businesses (except TokenRocket)"
- Added Rule (Dec 4 audit): One shared phone number; no per-rep number; no recording notice. All Almash businesses except TokenRocket share the one Quo line; calls and texts are routed by which business's records hold the caller; no personal number per rep; no "call may be recorded" notice.
- Done when: a call and a text from a test customer of this business reach its pop-up and inbox through the hub.
- Added Done when (Dec 4 audit): the shared number is set in each repo except TokenRocket; a known customer's call routes to the right business.

### REQ-012 Card processor: Stripe and Helcim are out
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24, Nov 29
- Owner: all payments go through one processor, nothing on Stripe (Nov 24, after Stripe closed the CarmaCars account); Helcim declined (Nov 25)
- Rule: Ajar takes cards through the processor chosen for the Almash businesses (still to be chosen; CarmaCars chose Airwallex). Until then the payment adapter stays behind a switch with a test mode; no new Stripe account.
- Asked (added, recorded Dec 4 from the chat audit): Dec 4 10:10
- Owner (Dec 4 audit): "Almash will use its own airwallex account"
- Added Rule (Dec 4 audit): Almash uses its own Airwallex account. The Almash businesses take card payments through their own Airwallex account, separate from the CarmaCars account (TokenRocket stays on crypto wallets).
- Done when: payments run through the chosen provider in production, with webhooks, refunds and tests.
- Added Done when (Dec 4 audit): each Almash build that takes cards is set up with the Almash Airwallex account and no CarmaCars keys.

### REQ-013 The master spec and this file hold everything; nothing lives only in chat
- Status: in progress
- Proof: docs/owner/master-spec.md, this file
- Test: GAP
- Asked: Nov 27, Dec 2
- Owner: "Nothing lives only in chat." / "Every instruction from this chat written into each repo's docs/owner/requirements.md ... committed and pushed." (Dec 2)
- Rule: Every new owner instruction for this business is added here (his words, date, Done when) before work starts, and docs/owner/master-spec.md is kept current.
- Asked (added, recorded Dec 4 from the chat audit): Dec 2
- Owner (Dec 4 audit): "I need an extremely, like, super thorough document, like a master spec doc about each business to be sent to it for reference as to memory."
- Added Rule (Dec 4 audit): A master spec per business. Each business has an extremely thorough master spec document, kept as its reference memory.
- Done when: every owner instruction about this business has a REQ here.
- Added Done when (Dec 4 audit): each business has a master spec in the shared Claude Code project.

### REQ-014 Ajar is a P2P marketplace for every product, only the platform
- Status: in progress
- Proof: R1 to R3 and the R48 port built locally (docs/KNOWLEDGE_BASE.md)
- Test: GAP
- Asked: Nov 20
- Owner: "Ajar = P2P rental marketplace for EVERY product (not just cars)" / Ajar is only the platform: it never manages anyone's rentals
- Rule: Ajar gets the generic rental set with category-specific charges, taxonomy normalisation and photo standardisation for every category. It never manages rentals itself.
- Done when: every category can be listed and rented end to end; no flow has Ajar managing a rental.

### REQ-015 Yo!Rent feature parity, subdomain stores, sponsored listings, fees on both ends
- Status: in progress
- Proof: docs/handoff/YORENT_PARITY.md
- Test: GAP
- Asked: Nov 20
- Owner: has paid for Yo!Rent's P2P marketplace solution, and wants Ajar to have every feature Yo!Rent advertises publicly / rental business owners get a free subdomain store with a paid upgrade to their own full domain; paid sponsored listings and collecting fees on both ends
- Rule: Every feature Yo!Rent advertises publicly exists in Ajar (features only, never its code, text or design); free subdomain stores with a paid own-domain upgrade; paid sponsored listings; a renter fee and a lister fee.
- Asked (added, recorded Dec 4 from the chat audit): Nov 13 and Nov 15
- Owner (Dec 4 audit): "I was going to buy yorent’s p2p marketplace solution, just copy it completely ... u can copy the features they advertise publicly" / "Ajar should also have the subdomain and upgrade to full domain options for rental business owners. And I hope u implemented all yorent features like the ability to pay for a sponsored listing and to collect fees on both ends. ... we’re not managing anybody’s rentals. We’re simply just the platform." / "I told you to copy all of the uRent features, not just some. And don’t save them for later releases. Just do them now."
- Added Rule (Dec 4 audit): Copy every uRent (Yo!Rent) feature now; platform only. Ajar has every publicly advertised uRent feature in the current release: free subdomain per rental business with a paid upgrade to a full domain, sponsored listings, fees on both sides. The terms say Ajar is only the platform.
- Done when: every YORENT_PARITY.md row is built or struck with a reason.
- Added Done when (Dec 4 audit): the parity list has no unticked row.

### REQ-016 The name and logo
- Status: in progress
- Proof: CLAUDE.md "The name"
- Test: GAP
- Asked: Nov 2026
- Owner: renamed the brand from EJAR to Ajar; wants the meaning of the name explained on the site / logo direction: letter "E" (now "A", REQ-025) inside a jar shape, English letters styled toward Arabic calligraphy
- Rule: The About page and the brand kit explain the name (Arabic root for rent, and a door left ajar). The logo follows the jar and calligraphy direction.
- Asked (added, recorded Dec 4 from the chat audit): Nov 13
- Owner (Dec 4 audit): "Change ejar to ajar and explain the meaning of the name somewhere"
- Added Rule (Dec 4 audit): Rename EJAR to Ajar. The brand is Ajar everywhere and the meaning of the name is explained on the site.
- Done when: the About page carries the explanation and the logo is in the brand kit.
- Added Done when (Dec 4 audit): the site says Ajar and explains the name.

### REQ-017 Trust and safety first
- Status: done in code (Sardine is an owner decision)
- Proof: db/migrations/0066_risk_panel_rates.sql, db/migrations/0136_risk_referrals_holidays.sql
- Test: db/tests/99_z136_risk_referrals.sql ("and its payout is blocked")
- Asked: earlier 2026
- Owner: fraud prevention is a roadmap priority; Sardine flagged as the most suitable early-stage trust and safety tool
- Rule: Fraud checks (ID, risk panel, card holds, claims) come before growth features; evaluate Sardine for risk scoring.
- Done when: the risk panel flags a test fraud pattern and blocks the payout.

### REQ-018 Guide, academy and investor deck per business
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 14 (recorded Dec 4 from the chat audit)
- Owner: "Make an academy and guide and investor deck for each of those businesses"
- Rule: Every business has its own guide, academy and investor deck, kept accurate per release.
- Done when: each repo has all three and a check that every guide button exists.

### REQ-019 Mobile text fits; What's new and Report a bug on every build
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 14 (recorded Dec 4 from the chat audit)
- Owner: "on mobile, there’s a bunch of things that don’t show up properly, like the what’s new and report a bug thing. The text is just going off on the sides. Make sure to implement all of these for all the Elmash builds."
- Rule: Each build has the What's new and Report a bug features, with no text off the screen on phones.
- Done when: an e2e test at 360 px shows both with no overflow on each build.

### REQ-020 Accounting on the sites, no Xero
- Status: done in this build
- Proof: /staff/accounting, db/migrations/0058_ledger.sql
- Test: tests/lint/owner-rules.test.mjs, db/tests ledger suites
- Asked: Nov 16 (recorded Dec 4 from the chat audit)
- Owner: "Fuck xero, do the accounting locally on the sites."
- Rule: No Xero or QuickBooks link; each site keeps its own books.
- Done when: no Xero code in any repo; each site has a books page.

### REQ-021 AI agents per VA role, supervised
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 30 (recorded Dec 4 from the chat audit)
- Owner: "they should exist for every business. But for the Almash businesses, they can probably be shared, or they could be supervised by a Almash master agent maybe, or something."
- Rule: After the builds, VA-role agents exist for the Almash businesses, shared or under an Almash master agent, supervised by an Admin or a full-time VA.
- Done when: the setup is chosen with the owner and a test escalation is handled.

### REQ-022 Shared Almash admin and staff portal
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 12 (recorded Dec 4 from the chat audit)
- Owner: "there was a shared admin portal and staff portal for Almash to use across all of my businesses. And it actually worked. So each of the businesses will have its own admin and staff access, but Almash will have one for all of them combined all together."
- Rule: Each business has its own Admin and staff access; Almash has one combined portal over all of them. PiggyBank stays separate; Zillions, CleanGuys, AdRunners, TokenRocket, Ajar and Boook sit together under Almash.
- Done when: an Almash admin sees every grouped business from one portal; PiggyBank is separate.

### REQ-023 Rewards, photo editor and other CarmaCars changes go to every site
- Status: not started
- Proof: not started
- Test: to be added with the work
- Asked: Nov 15 (recorded Dec 4 from the chat audit)
- Owner: "make sure these changes go across all of the websites too and all of those sites are ready to deploy" / "And did you build this photo editing stuff for all of the websites as well?"
- Rule: Rewards (tiers, birthday and holiday discounts) and the photo editor are ported to every site that sells to the public or shows products; every site stays deploy-ready.
- Done when: each repo has them and passes its checks.

### REQ-024 Map every notification and email, then add the missing ones (platform REQ-030, REQ-035)
- Status: in progress
- Proof: docs/notifications/registry.md (every email, who gets it, channel, wired or not, gaps against the CarmaCars standard)
- Test: GAP (a check that fails a build when a catalogued event has no registry entry comes with the build step)
- Asked: Dec 5 09:30 Toronto
- Owner: "Make sure all notifications and emails are mapped out for Almash businesses"
- Rule: every event in this business has a registry entry (recipient, channel, template, wired in code). Each Verified gap is built with this business's branding and sender; Candidate gaps are checked against the code first. Email goes through Amazon SES only.
- Done when: the registry has no Candidate left, every Verified gap is built with a test, and a check fails a build that adds an event with no registry entry.

### Better home hero, games and animations (platform REQ-069)
- Status: in progress
- Proof: src/app/(site)/page.tsx and ajar.css (hero: the door opens, rentals drift out), src/features/games/GameStage.tsx (sound, mute, confetti), packages/kit/src/fx
- Test: this repo's suite (unit, e2e, Lighthouse where it runs) and the phone and desktop screenshots in the project thread
- Asked: Dec 5 14:27
- Owner: "The hero's on each Almash brand can be more interesting and better laid out and the games can be better built and so can the animations"
- Rule: the home hero has this brand's own look and works on phone and desktop; games are original, smooth, with sound and a mute switch; animations use transform and opacity, never shift the layout and stop with prefers-reduced-motion and the Pause animations control (design kit and style guide). The prize is still drawn by the database.
- Done when: the hero, games and animations are on the default branch, checked on phone and desktop, with the suite green.

### Programmatic SEO pages: every category, item and place (platform REQ id pending, asked Dec 5)
- Status: in progress
- Proof: db/migrations/0091_seo_catalogue.sql, src/features/seo (grammar, estimates, gate), routes /catalogue, /rent-a, /earn, /rent-vs-buy, /where, scripts/seo (open-data importers), docs/seo/ajar-seo-pages.md
- Test: db/tests/99_seo_catalogue.sql, src/features/seo/*.test.ts
- Asked: Dec 5 20:37 Toronto
- Owner: "I need you to think as creatively as possible for implementing the rest of the sites. And for a jar, you can use every single neighborhood in all of Canada and make pages for the rest of the world for each of their states, not just their countries, just their states, and make it so that it's very clearly stated that those locations are coming soon. And you can rent anything on a jar. So we need hub pages for every category and stuff. Then underneath them, we need like the pages for all of the different things that can be listed within those categories. So for example, like you can have a book for rent, then you need a page for every single book ever. And then every single type of pressure washer, etc., etc. There's going to be a lot of data that's necessary to like download and sort through and organize. And within those pages, you also want to have stats about that item and the estimated rental price, estimated purchase price, information about our business, how you can rent it from us, how the rental process works. You can also list it for rent if you own one. We need a calculator for owners for listing their items, just like we have for Karma Cars. And yeah, like there's all types of categories you can do there. I don't know what multipliers you can have though, because all I can really think of is the item and for rent and the neighborhood, but I'm sure there's more multipliers that you can think of, but I don't know. You tell me."
- Rule: Every category has a hub. Under each hub, one page per catalogue item (item type, brand and model, book), built only from open or licensed datasets, never scraped against a site's terms. Every Canadian neighbourhood has a place page; every state or province of every other country has one, clearly marked "coming soon" and noindex. Each item page shows item facts, an estimate of the rental price and of the purchase price (always labelled estimates, with the basis), how renting from Ajar works, "list yours for rent" and an owner earnings calculator (as on CarmaCars). Multipliers: place, rental length, occasion, audience, rent versus buy, item versus item, season. Thin or duplicate combinations are noindex and stay out of the sitemap; the sitemap scope is a setting.
- Done when: the hubs, item pages, place pages, multiplier pages, calculator and sitemaps are on main with tests green; the open-data importers have loaded the real datasets on the server; the sitemap lists only pages that pass the gate.

### REQ-025 The Ajar logo is a lowercase a in a jar, and the site has one colour scheme
- Status: in progress
- Proof: public/brand/*.svg (the A in the jar), src/app/ajar.css "the colour scheme (REQ-025)", apps/ajar/scripts/gen-assets.mjs
- Test: tests/lint (design rules), the suite, and the before and after screenshots in the project thread
- Asked: Dec 5 15:52 Toronto
- Owner: "the logo for a jar is an E inside of a jar, when in reality it should be an A instead of a jar. And that website seems like doesn't really have a color scheme going on there."
- Rule: the mark is the letter A inside the jar (the E came from the old name EJAR, REQ-016), in the favicon, app icons, splash, store graphics, emails and share images. The site and every portal use one scheme through tokens: ink green primary, jade for links and buttons, amber for the one main call to action and highlights, sky and clay as support, warm neutrals, and ok, warn, bad and info states. Every text pairing passes AA.
- Done when: no E mark remains anywhere, the scheme is on the public pages and every portal, screenshots on phone and desktop are in the project files, and the suite is green.
- Owner (Dec 5 15:59 Toronto, follow-up): "Make it a lower case a"
- Added Rule: the letter in the jar is a lowercase a (single storey: a round bowl and a stem), in every icon, favicon, splash, store graphic and the hero mark.
- Owner (Dec 5 16:00 Toronto, follow-up): "That's an ugly font"
- Added Rule: the lowercase a is a clean geometric letter (round bowl, straight stem, round ends, in the style of a modern sans such as Poppins or Futura), well balanced in the jar. Three variants were drawn; the single-storey geometric one is used (almash-visuals/ajar-logo-colour/mark-a-variants.png).
- Owner (Dec 5 16:01 Toronto, follow-up; the "ajar" wordmark text went to the same geometric style): "That's an ugly font"
- Added Rule: the "ajar" wordmark is drawn as shapes in the same geometric style as the mark (public/brand/ajar-type.svg and ajar-wordmark.svg), used in the site and staff header, emails and the store graphic. Headings stay in the site font.
- Added Rule (Dec 5, from the same follow-up; headings): page headings use Outfit, a modern geometric sans that pairs with the logo, self-hosted at /fonts/outfit-latin.woff2 (SIL OFL, licence in public/fonts). Body text stays the system sans. Emails and share images use a geometric system stack.

### REQ-026 Ajar has the biggest SEO grid because anything can be rented: a catalogue of every rentable thing, used as multipliers
- Status: in progress (catalogue loading; new multipliers wait for the owner's approval)
- Proof: data/seo/shopify-rentable.tsv.gz and data/seo/shopify-map.tsv (open Shopify Product Taxonomy, MIT licence), scripts/seo/build-shopify.mjs, scripts/seo/import.mjs command `shopify`
- Test: scripts/seo/parse.test.mjs (the data file), db and unit tests of the existing grid
- Asked: Dec 6 00:53 Toronto
- Owner: "A jar needs to have the most amount of SEO pages out of all of the businesses because it offers the ability to rent things and literally rent anything. So we basically need a compilation of every single thing that could be rented, which is an insanely massive list. And not only just have a page for that item, it needs to have multiple. Those items are just multipliers in the whole grid."
- Owner (Dec 6 00:57 Toronto, follow-up): "Before you build all of the SEO pages, give me a layout of the different multipliers for each of them, like each of the businesses, and I will approve or deny the multipliers so that this doesn't go out of hand, because I think going into the tens of trillions would be problematic. Trillions is kind of questionable, but billions and hundreds of billions should be fine."
- Rule: the item catalogue is built only from open or licensed sources (never scraped). A new multiplier family is built only after the owner approves it in the multiplier layout (docs: the proposal doc in the project thread). Target is billions to hundreds of billions of addressable pages, never trillions. Indexed pages stay gated by facts and real listings in range. Places stay as REQ-024 (Canada down to neighbourhoods, other countries states and provinces only, coming soon).
- Done when: the catalogue is loaded on the server, the owner has approved or refused each multiplier, the approved ones are on main with tests green, and the measured page count (kit page counter) is reported.
- Owner (Dec 6 01:42 Toronto, follow-up): "book should be at less than 490 billion pages. That's a bit much. And a jar needs more pages than that. Restart approved."
- Owner (Dec 6 01:54 Toronto, follow-up): "Approved" (the plan: item vs item in a place, the /lend supply family for people who post items, and the Ajar data blocks in docs seo-data-per-brand section E and U1 to U13; platform REQ-082).
- Added Rule: Ajar stays above every other brand and under a trillion. The ceiling is two settings: `seo_vs_pool` (items per category that can be compared, 1,200) and `seo_lend_pool` (items per category with /lend pages, 500). Ajar shows both sides (renters and listers) openly and links them. Place rule unchanged.
- Added Done when: item pages, item vs item (alone and in a place), /lend pages and the data blocks are on main with tests green, the Wikidata types are loaded on the server (`wikidata-types`), and the measured count from the kit page counter (scripts/seo/page-counts.mjs) is above the largest other brand.

### REQ-027 No brand has more than about 50 billion SEO pages (platform REQ-084)
- Status: done in code (migration 0100), deploy follows
- Proof: db/migrations/0100_ajar_vs_pool_500.sql, docs/changes/0100_ajar_vs_pool_500.md
- Test: db/tests/99_seo_catalogue.sql (pool 500; a pool of one leaves no pair)
- Asked: Dec 6 07:48 Toronto
- Owner: "We need to reduce the SEO pages significantly. I think anything over the 50 billion range is too much. So let's cut it back."
- Rule: the item vs item pool is 500 items a category (was 2,200), so comparisons are at most 17 x 500 x 499 / 2 x 11,770 places, about 25 billion. Ajar stays larger than Boook (17B), as the owner asked. Items, terms, earn and supply grids are unchanged.
- Done when: the measured count (scripts/seo/page-counts.mjs on the server) is under 50B, and it is deployed.

### REQ-027 No business has more than 5 billion SEO pages (platform REQ-084)
- Status: done in code (migrations 0100, 0102), deploy follows
- Proof: db/migrations/0100_ajar_one_billion.sql, docs/changes/0100_ajar_one_billion.md
- Test: db/tests/99_seo_catalogue.sql (Canada-only places, no foreign place, an item outside the pool has no place page)
- Asked: Dec 6 07:48 Toronto (50 billion), 07:54 (1 billion), 07:55 (strategically), 08:14 (5 billion, supersedes 1 billion)
- Owner: "We need to reduce the SEO pages significantly. I think anything over the 50 billion range is too much. So let's cut it back." Then: "there's no point in having more than 1 billion pages per business". Then: "when you're doing these cuts, do it strategically." Then (08:14): "I think 1 billion pages is too little. Let's keep it at 5 billion pages. And make sure that you're not just wasting all the data that we have collected by having all of these pages. Just merge data, and all of this should actually just result in more thorough SEO pages rather than deleting all of that data and having a ton of thin pages. Compiling all this stuff should result in mega thorough, mega long pages."
- Rule (0102, 5B): the world's states and provinces return as coming soon places (no foreign cities or neighbourhoods), 7,473 places; the pool is 300 items a category (vs and lend). Ceiling 17 x 300 x 299 / 2 x 7,473 = 4.8B plus about 0.2B; Ajar stays above Boook (3.7B ceiling). Earlier rule (0100): places are Canada only (13 provinces, 2,133 cities, 1,475 neighbourhoods with a census population); foreign states and provinces drop. Item vs item and every place page exist for the 150 best-ranked items of a category; the tail keeps its plain page. At most 0.69B comparison pages plus about 0.15B others (17 categories); Ajar stays above Boook (0.57B), as the owner asked.
- Done when: scripts/seo/page-counts.mjs on the server shows under 5B and above Boook, and it is deployed.

### REQ-028 One notification pill replaces every toast (platform REQ-095, CarmaCars REQ-842)
- Status: done in code
- Proof: package.json pins @almash/kit kit-v0.18.0; the root layout imports @almash/kit/ui/pill.css; the old .as-toast styles are removed. App alerts show in the pill.
- Test: GAP (layout and motion only; the kit's pill.test.ts covers the logic, checked by screenshots at 375 and 1440)
- Asked: Dec 7 02:55 Toronto, an Instagram reel link from the owner (a Dynamic Island style toast demo)
- Owner: (link only, no words)
- Rule: one pill at the top of the screen, never a stack; built once in the kit, the brand only imports its CSS.
- Done when: confirmations and app alerts show in the pill at 375 and 1440 on the live site and in the app.

### REQ-029 Every removed page redirects once to its closest live page (platform REQ-101, CarmaCars REQ-858)
- Status: in progress
- Proof: src/lib/retired.ts (served set = db 0102 app.seo_geo_places), redirect before render in /where, /rent-a, /lend and /earn; kit 0.32.0 removed-pages; hidden catalogue items answer one permanent redirect to their category (db/migrations/0130_catalogue_rentable.sql, redirectIfHidden in src/server/seo.ts, tests/browser/catalogue.spec.ts)
- Test: src/lib/retired.test.ts (foreign city and unpopulated Canadian neighbourhood go to their region, served places stay, no chain)
- Asked: Dec 11 2026 (owner via the coordinator: "Make sure that's done every single time from now on")
- Owner: "Make sure that's done every single time from now on"
- Rule: a place the 5B cap cut (foreign cities and neighbourhoods, Canadian neighbourhoods with no census population, REQ-027) answers a permanent redirect (Next.js sends 308) to the same page on its nearest served place (region, then country); 410 only when nothing relevant exists; redirected addresses are never in a sitemap (the sitemap lists served places only); no chains. Any later cut ships with its redirect.
- Done when: merged, deployed, and a retired place URL on live answers a permanent redirect to its region.

### REQ-030 GTA region rules, rental businesses as free accounts, a leads dashboard and the lead chase (platform REQ-105, CarmaCars REQ-1194)
- Status: in progress
- Proof: db/migrations/0114_sourced_businesses_lead_chase.sql (app.region_route, app.source_business, app.source_item, app.source_claim_mail held, app.item_ask, app.item_ask_chase); src/integrations/osm (Overpass); tick jobs lead_chase and sourcing; /account/leads, /claim/[token], /ask/[item], /staff/sourcing; RegionNotice on /rent, category, category and place, and listing pages; About page line
- Test: db/tests/99_zz_sourcing_chase.sql (Ottawa end to end from data/sourcing/ottawa-osm-fixture.json; GTA skip from toronto-osm-fixture.json); src/integrations/osm/query.test.ts
- Asked: Dec 15 2026 08:08 UTC (owner, relayed by the coordinator)
- Owner: "a jar.rent should say that all of the property related rentals and all of the boat related rentals for the Greater Toronto area r through book.ca. and car related rentals only for the Greater Toronto Area are done through karmacars.ca. But for all other regions, it should just be as normal for a booking platform / listing platform. a jar.rent really needs to start scraping data of rental related businesses in every single region in Canada, USA, and start inputting their inventory and creating a free account for any of them and all of them with all of their inventory on it, and email them with their account link and tell them that they're getting free leads, and give them a dashboard where they can see their leads and notify them whenever they get a request for their item. However, if a renter is requesting an item which is not getting responded to, then it should automatically request a similar item from a different person after a short period of time. And it should just go on and on up until somebody responds to that."
- Rule: in the GTA, boat and property rentals point to Boook.ca and car rentals to CarmaCars.ca; elsewhere Ajar is a normal listing platform. Rental businesses come from open data (OpenStreetMap first, then Yelp and open data; never photos) as free unclaimed accounts with their inventory. A request with no answer within chase_wait_minutes goes to the closest similar item, again and again, until somebody answers. Owner decision Dec 18 ("Build all, send nothing yet"): no email reaches a sourced business until an Admin turns sourced_claim_email_on on after the legal check (CASL, CAN-SPAM) and a warmed sending subdomain; both settings default off. Owner decision Dec 22 2026 ("1 yes", to "Can I turn it on for Toronto-area businesses, with no emails sent to them yet?"): the import is on for the Greater Toronto Area only (sourcing_gta_only); sourced_claim_email_on and chase_on stay off, and an unclaimed account never holds the business's own email (db/migrations/0122_gta_sourcing_sitemap.sql). Dec 23 2026: Overture Maps is the second open source (db/migrations/0125_sourced_overture.sql, scripts/sourcing), same limits; doubtful entries stay hidden and one shop is listed once.
- Done when: one region works end to end with a test request (the DB test covers Ottawa), then live with the import switched on for one region.

### Fresh pages for Google's January 2027 core update (platform REQ-110, CarmaCars REQ-1229)
- Status: in progress
- Proof: db/migrations/0116_content_freshness.sql (content date trigger on app.content, stale reason, content_dates in api_gsc_begin); kit 0.44.2
- Test: db/tests/99_content_freshness.sql
- Asked: Dec 21 2026 (owner, via the coordinator: "Follow this everywhere", on a post about Google's January 2027 freshness update)
- Owner: "Follow this everywhere". A date is the day the facts changed, never a stamp; find old pages that still win clicks, fix what changed, answer the next question, then the date moves.
- Rule: a written page's updated_at moves only when its title, body or search snippet changes. A page with 3 or more clicks in 28 days and no content change for 180 days goes to the rewrite queue as stale.
- Done when: merged, deployed, and the Search Console rewrite writer is switched on and lists a stale post with the reason "Still clicked, content not changed for 180 days". The staff page and the writer exist since 0130: /staff/page-refresh lists the page with its reason, the AI writer drafts only when a key is set, a person approves (db/tests/99_seo_rentable.sql, src/features/seo/words.test.ts). Open: deploy, and connect Search Console so the list fills by itself.

### A cookie jar guessing game (platform REQ-111, CarmaCars REQ-1250)
- Status: done
- Proof: db/migrations/0117_cookie_jar_game.sql (game_kinds jar), src/features/games/rules.ts and GameGate.tsx; kit 0.45.1 games/Jar. Live since Dec 21 2026: production deploy and live overflow check passed
- Test: db/tests/60_r1_follow_ups.sql, tests/browser/games.spec.ts
- Asked: Dec 16 2026 (owner, relayed Dec 21)
- Owner: "Add in a game about guessing how many cookies are in the cookie jar, and add it to all Almash businesses as well."
- Rule: the jar is one of the prize games; the database still draws the prize; every play wins.
- Done when: deployed and the jar can show on the live site.

### REQ-050 One agent for every staff role (platform REQ-050; builds on REQ-021)
- Status: in progress
- Proof: db/migrations/0149_role_agents.sql; db/migrations/0166_agent_guards.sql (stricter rules); db/migrations/0174_social_approval.sql (a person approves every social post); docs/agents (rules, briefs and tools for admin, support, trust_safety, finance, marketing); src/app/api/agent/route.ts; src/features/agents/AgentsPage.tsx at /admin/agents and /staff/agents; kit 0.56.0
- Test: db/tests/99_role_agents.sql (the kit check, each wait for one role, one item end to end for each role); src/lib/agent-notices.test.ts; tests/e2e/run.mjs
- Asked: Dec 24 2026 (owner, relayed by the coordinator)
- Owner: "Make sure you build the agents for every single type of staff, for every single build"
- Rule: an agent does the ordinary work of its role through the staff door, previews every change, never moves money, access or settings, and hands the rest to a person with the facts. The Admin agent only prepares. Every agent starts off and is switched on by an Admin after it passed its academy.
- Done when: merged and deployed, the keys are made on the server, each agent passed its academy, and an Admin switched it on.

### REQ-031 Test the whole build, brainstorm what makes it better, and build all of it (platform-wide ask, Dec 24)
- Status: in progress
- Proof: docs/owner/improvements-2026-12-24.md (the test findings and the ideas, each with its state)
- Test: named per line in that file
- Asked: Dec 24 2026 15:13 and 15:14 Toronto
- Owner: "Forget every single rule I've told you about conserving usage. Spawn as many agents as you want and get every single task done that I've ever told you to get done. Finish it all ASAP. I want everything completed and urgently." / "Brainstorm as many things that would make any of the builds better, and do very thorough testing on every single build, and then implement it. And do all of the ideas that I've previously noted, implement them all right now." / "make sure that the apps and websites are all built for every single business."
- Rule: every page, portal and app screen of Ajar is tested as each kind of person on phone and desktop; every fault found is fixed at its cause with a check; every open Ajar request and noted idea is built; improvements are written down, then built. The standing limits stay: no email to imported businesses, no deletion, purchase or money out without the owner's yes.
- Done when: every line of the improvements file is live and checked, or names the owner step it waits for.

### REQ-032 Every nearby rental business and what it rents on Ajar, with a free account; every CarmaCars.ca car on Ajar (platform REQ-118)
- Status: in progress
- Proof: db/migrations/0140_shop_inventory.sql, 0142_pass_on_leads.sql, 0143_supply_feeds.sql; scripts/sourcing (overture, items); src/features/cars, src/features/shops, src/features/supply; /staff/sourcing
- Test: db/tests/99_zz_sourcing_chase.sql, scripts/sourcing/pick.test.ts, scripts/sourcing/items.test.ts, src/features/cars/pick.test.ts, src/features/supply/supply.test.ts
- Asked: Dec 24 2026 20:30, 21:43, 21:44, 21:46, 21:47 and 22:35 UTC (owner)
- Owner: "The stuff for ajar.rent of you scraping every single nearby rental business and onboarding an inventory to our website and then sending over their account invitation to them and letting them know every time they get a booking. But then every time they don't claim a booking, when it comes in, it gets moved on to the next rental company, should be implemented right now" / "a big emphasis on doing the ajar.rent stuff on every single rental company nearby, and implementing all of their inventory onto the website directly, and then sending them an account link to invite them to make an account ... I would like you to actually have extremely high goals ... absurdly big numbers. I want to have a big competitor to Kijiji. I want to be bigger than Facebook Marketplace." / "Ajar.rent can do every category of rentals, including event rentals, tool rentals, everything. Be extremely thorough as to all the stuff you put on Ajar.rent. Also, for Ajar and Book, make sure that the only vehicles you put are the CarmaCars ones." / "Well, make all of the boat, jet ski, vehicles, chauffeurs, small stays, whatever, available on Ajar through Boook, and then make sure all the vehicles available on Boook only through CarmaCars." / "but allow people to post cars onto Boook and Ajar directly, and then the stuff added there goes to CarmaCars or to Boook through there, and do the same thing for jet skis, vehicles, chauffeur, boats, and small stays as well. So don't force people to go through the respective business, just allow it to be connected." / (22:35 UTC) "on ajar.rent, you haven't put all of the CarmaCars inventory there yet. Please do so ASAP. And I'm still waiting on you to upload all of the local rental companies' inventories on there as well. For everything except for rental cars, obviously."
- Rule: rental businesses of every category (never cars) come from open data and from their own websites: facts only (name, town, address, public phone and website, item names, listed prices), never photos or text; robots.txt is obeyed. Each one has a free unclaimed account and a removal link. An unanswered request goes to the next nearest match until someone says yes. The only cars are the CarmaCars.ca ones; stays, boats, jet skis and chauffeurs also come from Boook.ca. Members may post any of these directly. No email or text goes to an imported business until the owner's anti-spam check is done.
- Done when: the live site shows every CarmaCars.ca car, the Ontario businesses and their items, the counts are on /staff/sourcing, and a test request is passed on and answered.

### A greeting on every holiday, with a small discount and points (platform REQ-132)
- Status: in progress
- Proof: db/migrations/0207_holiday_greetings.sql; the job greetings in src/server/jobs/tick.ts; the email holiday_greeting; Promo codes, Holiday greetings (src/app/staff/promos/page.tsx); kit 0.85.0
- Test: db/tests/99_yp_promos_tips.sql (the cap, once a person, one code a rental, points once, who is greeted, nothing without a mailing address); tests/e2e/run.mjs (the whole way from the tick to the outbox)
- Asked: Dec 25 2026 (owner)
- Owner: "Send an email blast on every holiday that says Merry Christmas or Happy New Year, stuff like that, and offers them a small discount, as well as points on their profile." / "Implement that across all businesses and for all holidays."
- Rule: on each holiday every member who agreed to marketing email gets one greeting, never late: a promo code with a cap (5% off, up to $50, 14 days, once a person, one code a rental) and 100 reward points. A day of remembrance has the words only. Nothing goes without our mailing address, to someone who unsubscribed, owes money or has an open claim or dispute. An Admin changes the words, the days and the gift.
- Done when: live, the mailing address is in Settings, and Promo codes, Holiday greetings shows a holiday with the number of people it reached.

### A text STOP also stops marketing email (platform REQ-132)
- Status: in progress (built; open: the release, and the check that the hub's list arrived)
- Proof: db/migrations/0222_text_stop.sql, src/app/internal/v1/[...path]/route.ts (POST /comms/stops), docs/changes/0222_text_stop.md
- Test: db/tests/99_yp_promos_tips.sql, db/tests/99_zzzzzzzzzzzzzzzzzzzzz_invite_turn.sql, tests/e2e/run.mjs
- Asked: Dec 26 2026 (by the project's coordinator)
- Rule: someone who texts STOP on the shared line gets no marketing email of this business either; START ends it; email about a rental or payment still goes.
- Done when: live shows schema 0222 or newer and `app.text_stops_known()` is true.

### New cars and listings arrive by themselves, on Ajar and Boook (Dec 25)
- Status: in progress
- Proof: db/migrations/0149_feed_sync.sql, src/server/cars.ts, src/server/supply.ts, src/server/jobs/tick.ts (cars_feed, boook_feed, cars_send)
- Test: db/tests/99_zzzzzz_feed_sync.sql, src/features/supply/supply.test.ts, tests/e2e/run.mjs
- Asked: Dec 25 2026 (owner)
- Owner: "Make sure all future cars are automatically being added via and api or something and that works for between boook and ajar too"
- Rule: a new, changed or removed car or listing shows here without a person or a visitor. An outage of the other site empties nothing, Admin is told when a list stops, and nothing shows twice. A member's car goes to CarmaCars.ca only after they agree.
- Done when: live, both lines on Site health show a read of the last 10 minutes, and CARS_PARTNER_KEY is set.

### REQ-051 Renters rent through Ajar, never directly from the business
- Status: in progress (live check and long-look leads open)
- Proof: db/migrations/0226_request_through_ajar.sql, src/app/(site)/ask/[item]/page.tsx
- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzz_request_through_us.sql, tests/browser/shops.spec.ts; long looks: GAP
- Asked: Dec 26 2026 11:52 UTC (owner)
- Owner: "a jar.rent seems to be directing every single renter to those businesses' pages, which is the wrong workflow. Instead, customers should be looking at the item for rent and trying to rent it through our own website, just like Karma Cars does. So it should ask you about your details, the dates, and pretty much everything, that all the information that we would require on Karma Cars, except for, the items on there instead. So insurance is unnecessary, for example. And then that information should be sent to that business, that they have a lead, without giving them the customer's information. And obviously leads should be unfinished contacts as well, and people looking at that page for a while and stuff like that. Same rules as Karma Cars, really. We shouldn't be giving them the option to contact the business directly ever."
- Rule: every item of a rental business is requested on Ajar, on the website and in the app, with the renter's details, dates and needs (no insurance or licence questions). No page, screen, email or structured data gives a way to reach the business: no website, phone, email, street address or exact map pin. The business is told it has a lead, never who the renter is. Unfinished requests and long looks at an item are leads. Messages never carry contact details. Names stay (coordinator's choice, Dec 26, changeable): one setting switches them off. Nothing claims a business joined or an item is confirmed before it answers.
- Done when: live, on website and app, no shop or item page offers a way around Ajar, a request reaches Ajar with all details, the business's lead view shows no renter identity, and an unfinished request and a long look each show as a lead.

### REQ-052 A request is a few short steps: dates, details, done
- Status: in progress
- Proof: website live Dec 26 2:12 PM Toronto (schema 0247): old /ask link lands on /request, steps looked at at 375 wide, pictures sent to the owner. Still to do: look at the app screens on a phone.
- Test: tests/browser/shops.spec.ts, tests/browser/flow.spec.ts, src/lib/dates.test.ts (a pickup that has passed)
- Asked: Dec 26 2026 17:06 UTC (owner)
- Owner: "the process for book in a jar still strongly suggests them to contact the business directly and not book through us, which is not the right way to do this. And it makes it seem like we're asking them about the item that's available for rent. Instead, it should just be a request, a simple request for the item on the dates and their information with steps, just like Karma Cars. And then, after that, in the back end, we do everything. You don't have to give customers an information overload. That's just annoying. And it defeats our business model."
- Rule: a renter requests an item in short steps (dates, their details, done), built once in the kit. No page, button, message, email or app screen words it as a question about availability, suggests contacting the business, or explains how it works behind the scenes. One short line after sending.
- Done when: live on website and app, at phone size, with the steps from search and from a search engine landing page; old /ask links redirect.

### REQ-053 Rent by kind: pick "drill" or "party tent", we pick the item (platform REQ-148)
- Status: in progress
- Proof: db/migrations/0257_by_category.sql, db/migrations/0262_pick_whole_items.sql, src/server/pick.ts, src/app/(site)/pick/page.tsx, src/server/mobile-views/public/pick.ts
- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql, tests/browser/shops.spec.ts
- Asked: Dec 31 2026 17:10 UTC (Toronto 12:10 pm), for every business
- Owner: "we need a feature across all Almash builds ... to have a book or purchase by category. So, for example, for Zillions, it would be t-shirt, and you can just pick the cheapest t-shirt. We'll pick it for you."
- Rule: a renter picks a kind of thing and the days, near the town they chose, and lands on the item with the lowest price a day that fits, the whole thing and never a part, a service or a game for it (Jan 1: "Ladder" had picked a ladder frame), with the days filled in. The price shows before they send. The request stays the same short request (REQ-052). If the item has to change, the next one is of the same kind, and a dearer one only after the renter says yes. A kind with nothing near says so, and Support gets one To do. Cars are picked on the cars page.
- Done when: live on the website and in the app, a kind opens our pick with its price and days filled in, a request from it is passed on only to the same kind, and a kind with nothing says so.

### REQ-054 A Today screen and staff lists as good as the reference platform's (platform REQ-159)
- Status: in progress
- Proof: src/app/staff/page.tsx (kit today head, rows for the queues and to-dos), src/app/ajar.css (our colours). Still to do: publish it and look at the live site; put the kit version with the today head on main.
- Test: tests/browser/desks.spec.ts, src/app/portal-css.test.ts
- Asked: Jan 2 2027 (owner)
- Owner: "The Karma Cars app and website just looks way better than the rest. It seems like they haven't gone through the same level of testing." Approved: "Yes, roll it out"
- Rule: shared parts go in the kit, Ajar keeps its own name, colours and voice.
- Done when: every site, portal and app is beside the reference platform on a phone and a computer, and each difference is fixed or has a written reason.
