# Owner requirements (Ajar): standing rules

Every item below is a standing rule from the owner for Ajar. It stays in force until the owner removes or changes it. Each item has an ID (REQ-###), a status (done, in progress, not started), the owner's own words (short quote, or recorded wording where the exact words were not kept), the date first asked, the rule, a Proof line, a Test line and a "Done when" line. Rules for every Almash business are also in almashdev/almash docs/owner/requirements.md. Created Dec 4, 2026 from the chat, memory and the queue doc.

How to use this file:
- Read it before any work in this repo.
- Add any new owner instruction here BEFORE work on it starts, with his words, the date and a Done when line. Update status, Proof and Test in the same commit as the work.
- Every helper brief quotes the relevant items verbatim. Commit messages name the REQ ids.
- "done" needs a Proof and a Test; `Test: GAP` records a missing test.

## 1. Ajar

### REQ-001 Port the CarmaCars Nov 28 hotfixes
- Status: in progress
- Proof: branch port-carmacars-nov28 merged into main (Nov 28); docs/almash-port
- Test: GAP
- Asked: Nov 28 14:01
- Owner: "Apply every single one of these changes to the Almash builds as well, and make sure you haven't left any changes hanging."
- Rule: Each applicable CarmaCars Nov 28 hotfix is built here by copying its code, or struck with a one-line reason (platform REQ-033).
- Done when: the Nov 28 checklist has every item built with a Proof and Test, or struck.

### REQ-002 One infrastructure like CarmaCars; OpenClaw removed
- Status: in progress
- Proof: docs/hosting
- Test: GAP
- Asked: Nov 28 19:33, 19:39
- Owner: "I won't be using vercel. I'm switching to the same infra as carmacars. Cloudflare and ovh and amazon ses and resend and quo and whatever else I'm forgetting. No supabase or vercel" / "Openclaw is no longer being used."
- Rule: This app runs on the Almash OVH server behind Cloudflare, with SES for email and Resend for marketing only; no Vercel, no Supabase cloud, nothing for OpenClaw.
- Done when: the app answers from the Almash server through Cloudflare and no Vercel, Supabase cloud or OpenClaw config remains.

### REQ-003 Every CarmaCars upgrade and fix is ported here by copying the code
- Status: in progress
- Proof: docs/almash-port (ledger); the Nov 28 port is the item above
- Test: GAP
- Asked: Nov 20 10:52, Nov 26, Nov 28 18:52
- Owner: "all of this gets done across ALL businesses" / "For the Almash builds, just copy the relevant code. Don't build from scratch."
- Rule: Every CarmaCars upgrade and fix (releases and hotfixes) is ported to Ajar by copying the CarmaCars code and its tests, changing only names, branding, words and data. Only the parts that fit Ajar (see the brand port map, platform repo almashdev/almash REQ-002). No CarmaCars name, data or car wording reaches a user here. The porting work is done, not only written up.
- Done when: the latest CarmaCars release and every hotfix since have a ledger line in docs/almash-port, each built here with its tests or struck with a one-line reason.

### REQ-004 SEO pages built from the CarmaCars SEO spec as the template
- Status: not started
- Proof: docs/handoff/SEO_PAGES.md (plan before Nov 30; to be redone against the template)
- Test: GAP
- Asked: Nov 30 (after the usage reset); earlier: "billions" of pages for every Almash site
- Owner: (recorded wording, Nov 30) give every Almash business its own SEO page multipliers and per-page information, as thorough as the CarmaCars spec, using it as the base template; figure out the relevant multipliers and info for each business
- Rule: Ajar gets programmatic SEO pages with its own multipliers (item category and item x place (GTA first) x rental length, plus how-to and rent-vs-buy pages) and per-page data sections as deep as the CarmaCars vehicle page spec: every service and synonym, every place in the enabled regions, real cited data only, charts and icons, a human-written paragraph on why each section matters, every offering of the business on every page, the design kit look. Bloat pages outside the market are not built. The exact number of pages to submit is reported before submission. SEO, AEO and GEO (FAQ blocks, llms.txt, schema) on every page.
- Done when: docs/handoff/SEO_PAGES.md lists the multipliers and sections mapped to the CarmaCars template, the pages are live and indexable with real data, the sitemaps are submitted in Search Console, and the exact page count was reported to the owner.

### REQ-005 An app launched on the App Store and Google Play, ranking high
- Status: not started
- Proof: apps/ (store shell, if present); docs/apps
- Test: GAP
- Asked: Nov 13, Nov 28 21:33, Dec 4
- Owner: "Don't forget that we want to launch apps for everything." (Nov 28) / "make sure we rank high on the app store when we launch." / "Yeah, you're supposed to launch that ... And you're supposed to be launching it for each Almash business." (Dec 4)
- Rule: Ajar ships a real iOS and Android app (copied from the CarmaCars store app, not written from scratch, not a bare web wrapper), published under Almash Corp as seller (owner Nov 29: "for Almash builds it's Almash"), with a full store listing (keywords, screenshots, review plan) built to rank high at launch. Push, deep links, camera and account deletion included.
- Done when: the Ajar app is live on the App Store and Google Play with a full listing and opens every portal of the business.

### REQ-006 Live, with every part of the setup working
- Status: in progress
- Proof: docs/handoff/GO_LIVE.md, docs/handoff/OWNER_STEPS.md
- Test: GAP
- Asked: Nov 24, Nov 28 19:39, Nov 30, Dec 1
- Owner: "Get everything live and get me to the final clicks for everything" (Nov 28) / "Work as fast as possible ... all Almash builds live and functional" (Nov 24)
- Rule: Ajar is live with the full Almash setup checklist (queue doc section 8): domain on Cloudflare (WAF, caching, crawler settings); the Almash server with CI, deploy and backups; subdomains; own database from migrations in GitHub; the server's own AI for chat and auto-replies (Gemini only for image generation); Google Workspace mailbox and aliases; Amazon SES with DKIM, SPF and DMARC (Resend for marketing only); the shared Almash Quo line through the hub; the payment provider; Google Search Console and Bing; analytics with bot filtering and the visitor map. Every owner step is taken to his last click in the Almash Chrome profile.
- Done when: the site answers from the Almash server through Cloudflare, every checklist item is checked live, full tests pass, and the laptop list shows only the final clicks.

### REQ-007 Own branding everywhere; the owner's name never public
- Status: in progress
- Proof: email theme in emails/ (if present); public repo hygiene in CLAUDE.md
- Test: GAP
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
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 18, Nov 20, Nov 29, Nov 30, Dec 2
- Owner: "This will have to get done across all businesses." (backlinks, Nov 30) / Growth operator: "Roll it out to every Almash business" (Nov 30) / "an auto-generated CONTENT CALENDAR per business, approved by staff before anything goes live" (Nov 20)
- Rule: Ajar gets a Growth operator portal (marketing, ads, SEO, backlinks, promos, campaigns, reviews), a repeatable backlink and listings tracker, a claimed ChatGPT business profile checked weekly, a monthly social content calendar per channel that staff approve before anything posts, and promos scheduled ahead of every holiday and event.
- Done when: the role, the tracker, the profile and the calendar exist and are in use.

### REQ-010 Investor portal and self-healing site
- Status: not started
- Proof: none yet
- Test: GAP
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
- Done when: a call and a text from a test customer of this business reach its pop-up and inbox through the hub.

### REQ-012 Card processor: Stripe and Helcim are out
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: Nov 24, Nov 29
- Owner: all payments go through one processor, nothing on Stripe (Nov 24, after Stripe closed the CarmaCars account); Helcim declined (Nov 25)
- Rule: Ajar takes cards through the processor chosen for the Almash businesses (still to be chosen; CarmaCars chose Airwallex). Until then the payment adapter stays behind a switch with a test mode; no new Stripe account.
- Done when: payments run through the chosen provider in production, with webhooks, refunds and tests.

### REQ-013 The master spec and this file hold everything; nothing lives only in chat
- Status: in progress
- Proof: docs/owner/master-spec.md, this file
- Test: GAP
- Asked: Nov 27, Dec 2
- Owner: "Nothing lives only in chat." / "Every instruction from this chat written into each repo's docs/owner/requirements.md ... committed and pushed." (Dec 2)
- Rule: Every new owner instruction for this business is added here (his words, date, Done when) before work starts, and docs/owner/master-spec.md is kept current.
- Done when: every owner instruction about this business has a REQ here.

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
- Done when: every YORENT_PARITY.md row is built or struck with a reason.

### REQ-016 The name and logo
- Status: in progress
- Proof: CLAUDE.md "The name"
- Test: GAP
- Asked: Nov 2026
- Owner: renamed the brand from EJAR to Ajar; wants the meaning of the name explained on the site / logo direction: letter "E" inside a jar shape, English letters styled toward Arabic calligraphy
- Rule: The About page and the brand kit explain the name (Arabic root for rent, and a door left ajar). The logo follows the jar and calligraphy direction.
- Done when: the About page carries the explanation and the logo is in the brand kit.

### REQ-017 Trust and safety first
- Status: not started
- Proof: none yet
- Test: GAP
- Asked: earlier 2026
- Owner: fraud prevention is a roadmap priority; Sardine flagged as the most suitable early-stage trust and safety tool
- Rule: Fraud checks (ID, risk panel, card holds, claims) come before growth features; evaluate Sardine for risk scoring.
- Done when: the risk panel flags a test fraud pattern and blocks the payout.
