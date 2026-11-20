# Almash port + go-live brief (from CarmaCars Release 48, Nov 20 2026)

The owner (the owner) wants every Almash business website AND native app live ASAP, with every CarmaCars R48 upgrade ported to it. Do not ask him for permission: build, test, commit and push. Ask only for things only he can do (sign-ins, payments, DNS clicks), and list those in docs/handoff/OWNER_STEPS.md.

Read these files in this folder first:
- definition-of-done.md (every feature: emails + push/in-app + text + a preferences entry for every portal it touches; design kit only; no squished text at 320/375/768/1280/1440; tests; guides, academy and What's new)
- design-rules-reels.md (CSS, mobile and motion rules, enforced by lint)
- security-checklist-reel.md (20 attacks: audit the build against every one before go-live)
- GO_LIVE.example.md (the CleanGuys go-live doc, as the template for this brand's docs/handoff/GO_LIVE.md)

## Rules
- Branch: `almash-rebuild`, remote is this GitHub repo. Commit small, with `[skip ci]` until the final combined run, and end each commit message with the session trailer the harness gives you.
- GitHub is the source of truth for both the code and the database (migrations in the repo, never hand edits).
- Every email is in THIS brand's own branding. Never mention CarmaCars to customers.
- Shared backend and auth come through the Almash hub (hub.almash.ca); the hub gets a read-only API key into each brand.
- Native app: Expo / React Native (not a web wrapper), published under a SEPARATE Almash developer account (not CarmaCars'). The legal entity is probably Almash Corp, which needs its own D-U-N-S, so put that step in OWNER_STEPS.
- Accounting is local: an in-house double-entry ledger posting from every money event (Ajar builds it first; others port from Ajar).
- Shared phone line: (647) 575-3377 via the Almash Quo workspace. TokenRocket does NOT use it.

## Port list: every brand
1. Speed: route-level loading skeletons, the brand loader, cached data, fast queries.
2. Micro-interactions, motion tokens, logo line-draw in the hero, button and hover states.
3. Tips (staff who deliver a service): checkout, receipt and post-service link; 10/15/20% + custom; 50/50 split between the salesperson and the delivering staff.
4. Comms fallbacks: email when a text fails, stale-text drop, push re-subscribe and "alerts stopped" notice.
5. Notification preferences for EVERY user type: type × channel (push/email/text), quiet hours, instant/daily/weekly. Locked: security codes, legal/agreement, charge/fee notices, receipts, booking confirmations.
6. Hiring and onboarding: pre-filled referral application straight to the interview; staff agreement (NDA + non-solicit; non-compete for contractors only) signed BEFORE the academy; academy nudges; locked WhatsApp group links + member-tag step; suspension emails.
7. One-click "We've updated our terms" pop-up for every user type, logged.
8. Data-check pop-ups (wrong-region address, missing/expiring IDs, name mismatch, missing agreement fields), blocking vs warning, fixable inline.
9. Evidence for every fee (automatic where possible, else a staff task) + a dispute kit PDF.
10. Staff rewards (in-person staff only, none for international VAs) and customer/partner rewards with a $25 birthday credit, redeem-by-button merch kits.
11. Social content calendar: monthly auto-generated plan per channel, staff approval queue, nothing posts unapproved.
12. SEO: designed page kit (no walls of text), services cross-promotion, lead source tracking on every lead, duplicate-lead merge, llms.txt, IndexNow.
13. Branded mail: SPF/DKIM/DMARC alignment, a BIMI SVG Tiny PS made from this brand's final logo (in this repo), Apple Business Connect steps.
14. Guides/academy accuracy gate: if a vital layout changes, the guides and training change with it.
15. Native app for customers and staff.
16. Security audit (Opus; Fable is never used) against security-checklist-reel.md.

## Brand-specific sets
- **Ajar** (P2P rental marketplace for EVERY product): generic rental set (deposits with 30-day hold, extensions, debit deposits doubled); charges per category (damage, late, non-return/theft, improper return, cleaning, smoking where relevant; speeding/tires/roadside only for vehicles); check-in/out photo evidence; dispute kit for both sides; AI photo standardisation for every category; taxonomy normalisation ("iPhone 15 Pro" = "iPhone15pro"); drive-off hover only for vehicles; tracker alerts only where a listing has a tracker; host tips; the BuyBack device checklist engine for its electronics category.
- **Boook** (short-term stays + property management, boook.ca): rental set; guest charges adapted to property (smoking, damage, extra cleaning, keys not returned, overstay, unauthorised guests/parties); check-in/out photos + cleaner checklist as evidence; owner payouts at each owner's split with statements; AI listing-photo standardisation; cleaner tips.
- **BuyBack** (buybackprogram.ca, PHONES): already has device tests and a security audit (449ba4d). Remaining: go-live and app.
- **CleanGuys / Zillions** (services): before/after photos, damage claims, no-show fees as evidence; contractor recruiting and marketplace listings.
- **AdRunners, PiggyBank, TokenRocket**: the every-brand list where it applies (PiggyBank/TokenRocket tips only where a staff service exists).
- **Almash hub**: shared auth, hiring, Quo webhook, a business card per brand including CarmaCars via a read-only API key.

## Go-live, per brand
Write docs/handoff/GO_LIVE.md (template: GO_LIVE.example.md): production build passes, the full test suite passes, smoke test on the production build, security audit done, then the owner-only steps (DNS, keys, store accounts) listed one click each. Finish with a short report: head SHA, what passed, what's left, and the owner steps.
