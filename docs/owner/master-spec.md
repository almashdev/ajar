# Ajar master spec

What Ajar is, what it sells, pricing and fees, roles and portals, workflows, integrations and accounts, the owner's rules, what is done, what is open and known bugs. Written Dec 4, 2026 for the move to the Claude Code project (one project for all businesses, one repo each).

How to use it: this file summarises. The rules with the owner's words, dates and Done when lines are in `docs/owner/requirements.md` (REQ ids below). Build detail: `CLAUDE.md`, `docs/handoff/` (BUILD_PLAN, OPEN_QUESTIONS, SEO_PAGES, GO_LIVE, OWNER_STEPS), the knowledge base and `docs/releases/`. Rules for every Almash business: almashdev/almash `docs/owner/requirements.md` and its master spec. Never write account, card or ID numbers, keys or personal details here.

## 1. What it is

A peer-to-peer marketplace to rent anything (not just cars). Listers list items, renters request to rent, both are protected by verified people, card holds, condition photos, claims and two-way reviews. Ajar is only the platform: it never manages anyone's rentals. The brand was renamed from EJAR to Ajar; the name comes from the Arabic for rent and the English "ajar" (a door slightly open), explained on the site. Domain: ajar.rent.

## 2. Offerings

- Rent anything: tools, cameras and electronics, party and events, outdoor and camping, sports, music gear and more
- Free subdomain store for rental businesses, paid upgrade to their own domain
- Paid sponsored listings
- Every feature Yo!Rent advertises publicly (docs/handoff/YORENT_PARITY.md)

## 3. Pricing and fees

Every price and fee is a setting an Admin can change, never a constant in code. Values marked OPEN_QUESTIONS are working defaults the owner has not confirmed.

- Renter service fee 10% and lister commission 10% of the rental subtotal, both settings (OPEN_QUESTIONS 2): fees on both ends
- Deposit hold per category
- Lister payouts after the return window closes with no open claim (OPEN_QUESTIONS 3)

## 4. Roles and portals

| Role | Does |
|---|---|
| Admin | Everything |
| Support | Members, requests |
| Trust and safety | ID checks, risk panel, claims |
| Finance | Payouts, refunds |
| Marketing | Growth |
| Lister | Listings, requests, payouts, store |
| Renter | Requests, payments, reviews |

Staff sign in through the Almash hub (single sign-on). Every Admin upgrade also goes to each relevant staff portal. Hiring pages feed the central Almash careers page.

## 5. Workflows

- Request > lister accepts > sign and pay with deposit hold > handover with condition photos > return > review > payout
- ID check: listers before the first payout; renters before a rental with a deposit hold or when flagged

## 6. Integrations and accounts

| Service | Use |
|---|---|
| Almash OVH server | App container behind Caddy, Postgres from migrations, storage, scheduler |
| Cloudflare | DNS, proxy, WAF, Turnstile |
| GitHub | Source of truth for code and database; CI |
| Amazon SES | All transactional and staff email; Resend for marketing only |
| Phone | the shared Almash Quo line through the hub |
| Payments | Processor still to be chosen; Stripe and Helcim are out |
| Google | Workspace mailbox and aliases, Search Console |
| Server AI | Live chat and auto-replies; Gemini only for image generation |
| App stores | Almash Corp Apple and Google developer accounts |
| Almash hub | Single sign-on, shared phone line, lead inbox, internal API `/internal/v1` |

## 7. The owner's rules (summary; full wording in the REQs)

- REQ-001 Port the CarmaCars Nov 28 hotfixes (in progress)
- REQ-002 One infrastructure like CarmaCars; OpenClaw removed (in progress)
- REQ-003 Every CarmaCars upgrade and fix is ported here by copying the code (in progress)
- REQ-004 SEO pages built from the CarmaCars SEO spec as the template (not started)
- REQ-005 An app launched on the App Store and Google Play, ranking high (not started)
- REQ-006 Live, with every part of the setup working (in progress)
- REQ-007 Own branding everywhere; the owner's name never public (in progress)
- REQ-008 Shared staff tools from CarmaCars: central inbox, hottest leads first, PDF signing, tips, call helper (not started)
- REQ-009 Growth: Growth operator role, backlinks, ChatGPT profile, social content calendar, holiday promos (not started)
- REQ-010 Investor portal and self-healing site (not started)
- REQ-011 The shared Almash phone line (in progress)
- REQ-012 Card processor: Stripe and Helcim are out (not started)
- REQ-013 The master spec and this file hold everything; nothing lives only in chat (in progress)
- REQ-014 Ajar is a P2P marketplace for every product, only the platform (in progress)
- REQ-015 Yo!Rent feature parity, subdomain stores, sponsored listings, fees on both ends (in progress)
- REQ-016 The name and logo (in progress)
- REQ-017 Trust and safety first (not started)

Also from the shared working rules (CLAUDE.md): output is final; answer, next steps, validation, edge cases; one combined CI run per release; fixes to a live site ship as hotfixes; push finished work without asking; plain short English, no em dashes; never guess a value.

## 8. What is done

R1, R1A (apps), R2, R3 parity (14 parts) and the R48 port are built and checked locally, schema 0076 (docs/KNOWLEDGE_BASE.md). Security audit in docs/handoff/SECURITY_AUDIT.md. Not deployed.

Done REQs: none fully done with a test yet.

## 9. What is open, in order

1. Go live on the server with every setup item working (the "Live" REQ above); owner clicks taken to the last step.
2. Port the CarmaCars releases and hotfixes since Nov 28 by copying the code.
3. SEO pages rebuilt against the CarmaCars template, with the exact page count first.
4. The app on the App Store and Google Play.
5. Shared staff tools, growth and investor items.
6. Open questions and their defaults: `docs/handoff/OPEN_QUESTIONS.md`.

## 10. Known bugs and gaps

- docs/owner/requirements.md did not exist before Dec 4 (created with this spec).
- Kit findings to fix in the platform repo: docs/handoff/SHARED_TODO_AJAR.md.
- Nothing is deployed on the Almash server yet, so no live check has been run.
